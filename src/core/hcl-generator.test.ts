import test from 'node:test';
import assert from 'node:assert/strict';
import { AWS_RESOURCE_CATALOG, getResourceDefinition } from './aws-catalog';
import { generateTerraformProject } from './hcl-generator';
import { computeAutoLayout } from './auto-layout';
import {
  doCidrsOverlap,
  isCidrSubsetOf,
  propagateLogicalNameChange,
  resolveEdgeConnectionWiring,
  validateInfrastructureGraph,
} from './graph-validation';
import { DEMO_ENVIRONMENTS, DEMO_PROJECTS } from './seed-data';
import type { CanvasNode, Environment, Project } from './types';

test('AWS catalog includes all 11 MVP resource definitions', () => {
  const expectedTypes = [
    'aws_vpc',
    'aws_subnet',
    'aws_internet_gateway',
    'aws_nat_gateway',
    'aws_route_table',
    'aws_security_group',
    'aws_instance',
    'aws_s3_bucket',
    'aws_iam_role',
    'aws_lb',
    'aws_db_instance',
  ];
  for (const t of expectedTypes) {
    const def = getResourceDefinition(t);
    assert.ok(def, `Missing resource definition for ${t}`);
    assert.equal(def.provider, 'aws');
  }
  assert.equal(Object.keys(AWS_RESOURCE_CATALOG).length, 11);
});

test('Zod validation rejects invalid VPC CIDR and passes valid VPC config', () => {
  const vpcDef = AWS_RESOURCE_CATALOG.aws_vpc;
  const bad = vpcDef.validateConfig({
    ...vpcDef.defaultConfig(),
    cidr_block: '999.999.0.0/16',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.cidr_block);

  const good = vpcDef.validateConfig(vpcDef.defaultConfig());
  assert.equal(good.valid, true);
});

test('HCL generator creates multi-file structure and separates architectural vs depends_on edges', () => {
  const project = DEMO_PROJECTS[0];
  const env = DEMO_ENVIRONMENTS[0];

  const result = generateTerraformProject(project, env);
  assert.equal(result.resourceCount, 10);
  assert.equal(result.dependencyEdgeCount, 2);
  assert.equal(result.architecturalEdgeCount, 4);

  const filePaths = result.files.map((f) => f.path);
  assert.ok(filePaths.includes('terraform/main.tf'));
  assert.ok(filePaths.includes('terraform/versions.tf'));
  assert.ok(filePaths.includes('terraform/providers.tf'));
  assert.ok(filePaths.includes('terraform/variables.tf'));
  assert.ok(filePaths.includes('terraform/locals.tf'));
  assert.ok(filePaths.includes('terraform/outputs.tf'));
  assert.ok(filePaths.includes('terraform/environments/production.tfvars'));

  const mainTf = result.files.find((f) => f.path === 'terraform/main.tf')!.content;
  assert.ok(mainTf.includes('vpc_id                  = aws_vpc.primary_vpc.id'));
  assert.ok(mainTf.includes('aws_internet_gateway.edge_igw'));
  assert.ok(mainTf.includes('depends_on = ['));
});

test('HCL generator detects dependency cycles and duplicate addresses', () => {
  const project: Project = {
    id: 'p1',
    name: 'Cycle Test',
    slug: 'cycle-test',
    description: 'Test',
    primaryProvider: 'aws',
    owner: 'QA',
    createdAt: '2026-12-17T00:00:00Z',
    isDemo: false,
  };
  const env: Environment = {
    id: 'e1',
    projectId: 'p1',
    name: 'Dev',
    slug: 'dev',
    tier: 'dev',
    mappedBranch: 'dev',
    provider: 'aws',
    region: 'us-east-1',
    terraformVersion: '1.9.8',
    stateBackendType: 'local_preview',
    lastSavedAt: '2026-12-17T00:00:00Z',
    isDemo: false,
    manualHclOverrides: {},
    moduleInstances: [],
    tfvarsValues: {},
    approvalPolicy: {
      requireConfirmation: false,
      requirePlanApproval: false,
      requireTwoPersonApproval: false,
      protectedBranchesOnly: false,
      allowApplyInDemo: false,
    },
    executionHistory: [],
    nodes: [
      {
        id: 'n1',
        type: 'resourceNode',
        position: { x: 0, y: 0 },
        data: {
          kind: 'resource',
          provider: 'aws',
          resourceType: 'aws_vpc',
          logicalName: 'shared_vpc',
          displayName: 'VPC 1',
          validationErrors: [],
          dependencyCount: 1,
          config: AWS_RESOURCE_CATALOG.aws_vpc.defaultConfig(),
        },
      },
      {
        id: 'n2',
        type: 'resourceNode',
        position: { x: 200, y: 0 },
        data: {
          kind: 'resource',
          provider: 'aws',
          resourceType: 'aws_vpc',
          logicalName: 'shared_vpc',
          displayName: 'VPC 2',
          validationErrors: [],
          dependencyCount: 1,
          config: AWS_RESOURCE_CATALOG.aws_vpc.defaultConfig(),
        },
      },
    ],
    edges: [
      { id: 'c1', source: 'n1', target: 'n2', data: { semantics: 'terraform_depends_on' } },
      { id: 'c2', source: 'n2', target: 'n1', data: { semantics: 'terraform_depends_on' } },
    ],
  };

  const result = generateTerraformProject(project, env);
  assert.ok(result.issues.some((i) => i.message.includes('Circular Terraform depends_on cycle')));
  assert.ok(result.issues.some((i) => i.message.includes('Duplicate Terraform resource address')));
});

test('Auto-layout assigns distinct non-overlapping positions to resource nodes', () => {
  const laidOut = computeAutoLayout(DEMO_ENVIRONMENTS[0].nodes);
  const resourcePositions = laidOut
    .filter((n) => n.data.kind === 'resource')
    .map((n) => `${n.position.x},${n.position.y}`);
  const unique = new Set(resourcePositions);
  assert.equal(unique.size, resourcePositions.length);
});

test('IPv4 CIDR helpers enforce subnet containment and detect overlapping subnets', () => {
  assert.equal(isCidrSubsetOf('10.0.1.0/24', '10.0.0.0/16'), true);
  assert.equal(isCidrSubsetOf('192.168.1.0/24', '10.0.0.0/16'), false);
  assert.equal(doCidrsOverlap('10.0.1.0/24', '10.0.1.128/25'), true);
  assert.equal(doCidrsOverlap('10.0.1.0/24', '10.0.2.0/24'), false);
});

test('Edge auto-wiring binds VPC and Subnet bidirectionally and rejects self-loops', () => {
  const vpcNode: CanvasNode = {
    id: 'vpc-node',
    type: 'resourceNode',
    position: { x: 0, y: 0 },
    data: {
      kind: 'resource',
      provider: 'aws',
      resourceType: 'aws_vpc',
      logicalName: 'vpc_1',
      displayName: 'VPC 1',
      validationErrors: [],
      dependencyCount: 0,
      config: { ...AWS_RESOURCE_CATALOG.aws_vpc.defaultConfig(), cidr_block: '10.30.0.0/16' },
    },
  };
  const subnetNode: CanvasNode = {
    id: 'sub-node',
    type: 'resourceNode',
    position: { x: 300, y: 0 },
    data: {
      kind: 'resource',
      provider: 'aws',
      resourceType: 'aws_subnet',
      logicalName: 'subnet_1',
      displayName: 'Subnet 1',
      validationErrors: [],
      dependencyCount: 0,
      config: { ...AWS_RESOURCE_CATALOG.aws_subnet.defaultConfig(), vpc_ref: '', cidr_block: '10.30.1.0/24' },
    },
  };

  const selfLoop = resolveEdgeConnectionWiring(vpcNode, vpcNode, 'architectural');
  assert.equal(selfLoop.allowed, false);

  const forward = resolveEdgeConnectionWiring(vpcNode, subnetNode, 'architectural');
  assert.equal(forward.allowed, true);
  assert.equal(forward.targetNodeId, 'sub-node');
  assert.deepEqual(forward.patchConfig, { vpc_ref: 'vpc_1' });

  const reverse = resolveEdgeConnectionWiring(subnetNode, vpcNode, 'architectural');
  assert.equal(reverse.allowed, true);
  assert.equal(reverse.targetNodeId, 'sub-node');
  assert.deepEqual(reverse.patchConfig, { vpc_ref: 'vpc_1' });
});

test('Graph validation flags out-of-range subnet CIDR, dangling refs, and clears after fix', () => {
  const vpcNode: CanvasNode = {
    id: 'vpc-1',
    type: 'resourceNode',
    position: { x: 0, y: 0 },
    data: {
      kind: 'resource',
      provider: 'aws',
      resourceType: 'aws_vpc',
      logicalName: 'core_vpc',
      displayName: 'Core VPC',
      validationErrors: [],
      dependencyCount: 0,
      config: { ...AWS_RESOURCE_CATALOG.aws_vpc.defaultConfig(), cidr_block: '10.40.0.0/16' },
    },
  };
  const badSubnetData = {
    kind: 'resource' as const,
    provider: 'aws' as const,
    resourceType: 'aws_subnet',
    logicalName: 'app_subnet',
    displayName: 'App Subnet',
    validationErrors: [],
    dependencyCount: 0,
    config: {
      ...AWS_RESOURCE_CATALOG.aws_subnet.defaultConfig(),
      vpc_ref: 'core_vpc',
      cidr_block: '192.168.10.0/24',
    },
  };
  const badSubnet: CanvasNode = {
    id: 'sub-1',
    type: 'resourceNode',
    position: { x: 250, y: 0 },
    data: badSubnetData,
  };

  const issuesOutside = validateInfrastructureGraph([vpcNode, badSubnet], []);
  assert.ok(issuesOutside.some((i) => i.message.includes('falls outside parent VPC')));

  const fixedSubnet: CanvasNode = {
    ...badSubnet,
    data: {
      ...badSubnetData,
      config: { ...badSubnetData.config, cidr_block: '10.40.1.0/24' },
    },
  };
  const issuesClean = validateInfrastructureGraph([vpcNode, fixedSubnet], []);
  assert.equal(issuesClean.length, 0);

  // Rename propagation updates child subnet vpc_ref
  const renamedNodes = propagateLogicalNameChange(
    [vpcNode, fixedSubnet],
    'vpc-1',
    'core_vpc',
    'main_vpc'
  );
  const updatedSub = renamedNodes.find((n) => n.id === 'sub-1');
  assert.equal(
    updatedSub?.data.kind === 'resource' ? updatedSub.data.config.vpc_ref : '',
    'main_vpc'
  );
});

