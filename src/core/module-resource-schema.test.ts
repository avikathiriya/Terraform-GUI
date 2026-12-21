import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultModuleResourceConfig,
  getCompatibleModuleReferences,
  getModuleResourceFields,
  normalizeModuleResourceConfig,
  propagateModuleResourceRename,
  renderModuleResourceHcl,
  validateModuleResource,
} from './module-resource-schema';
import { generateModuleFiles } from './module-hcl';
import type { ModuleResourceSpec, TerraformModule } from './types';

function makeVpcModule(resources: ModuleResourceSpec[]): TerraformModule {
  return {
    id: 'mod-test-vpc',
    slug: 'test-vpc-module',
    name: 'test-vpc-module',
    category: 'vpc',
    provider: 'aws',
    description: 'Test VPC module',
    currentVersion: '1.0.0',
    archived: false,
    createdAt: '2026-12-18T00:00:00Z',
    updatedAt: '2026-12-18T00:00:00Z',
    variables: [
      {
        name: 'vpc_cidr',
        type: 'string',
        description: 'VPC CIDR',
        required: true,
      },
      {
        name: 'private_subnet_cidr',
        type: 'string',
        description: 'Private subnet CIDR',
        required: false,
        defaultValue: '10.30.1.0/24',
      },
      {
        name: 'tags',
        type: 'map(string)',
        description: 'Tags',
        required: false,
      },
    ],
    outputs: [
      {
        name: 'vpc_id',
        type: 'string',
        description: 'VPC ID',
        valueExpr: 'aws_vpc.main.id',
      },
    ],
    resources,
    versions: [],
  };
}

describe('module-resource-schema', () => {
  it('creates Terraform-native defaults for aws_subnet and normalizes legacy canvas keys', () => {
    const def = createDefaultModuleResourceConfig('aws_subnet', 'private');
    assert.equal(def.cidr_block, '10.0.10.0/24');
    assert.equal(def.map_public_ip_on_launch, false);
    assert.deepEqual(def.tags, { Name: 'private' });

    const migrated = normalizeModuleResourceConfig(
      'aws_subnet',
      {
        name: 'private-sub',
        vpc_ref: 'main',
        cidr_block: '10.30.1.0/24',
      },
      'private'
    );
    assert.equal(migrated.vpc_id, 'aws_vpc.main.id');
    assert.equal('vpc_ref' in migrated, false);
    assert.equal('name' in migrated, false);
    assert.deepEqual(migrated.tags, { Name: 'private-sub' });
  });

  it('returns compatible Terraform references for aws_subnet from current module', () => {
    const vpcRes: ModuleResourceSpec = {
      id: 'r-vpc',
      resourceType: 'aws_vpc',
      logicalName: 'main',
      displayName: 'Core VPC',
      config: { cidr_block: '10.30.0.0/16' },
    };
    const subnetRes: ModuleResourceSpec = {
      id: 'r-sub',
      resourceType: 'aws_subnet',
      logicalName: 'private',
      displayName: 'AWS Subnet',
      config: createDefaultModuleResourceConfig('aws_subnet', 'private'),
    };
    const mod = makeVpcModule([vpcRes, subnetRes]);
    const refs = getCompatibleModuleReferences(mod, 'r-sub', ['aws_vpc'], 'id');

    assert.ok(refs.some((c) => c.expression === 'aws_vpc.main.id'));
    assert.ok(refs.some((c) => c.expression === 'var.vpc_cidr'));
    assert.ok(!refs.some((c) => c.expression.includes('aws_subnet.private')));
  });

  it('exposes required sections for all 11 supported AWS resource types', () => {
    const supported = [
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
    for (const type of supported) {
      const fields = getModuleResourceFields(type);
      assert.ok(fields.length >= 2, `Expected fields for ${type}`);
      assert.ok(
        fields.some((f) => f.section === 'Tags'),
        `Expected Tags section for ${type}`
      );
    }
  });

  it('validates subnet CIDR, VPC ref, AZ mutual exclusion, and VPC CIDR containment', () => {
    const vpcRes: ModuleResourceSpec = {
      id: 'r-vpc',
      resourceType: 'aws_vpc',
      logicalName: 'main',
      displayName: 'Core VPC',
      config: { cidr_block: '10.30.0.0/16' },
    };

    const validSubnet: ModuleResourceSpec = {
      id: 'r-sub',
      resourceType: 'aws_subnet',
      logicalName: 'private',
      displayName: 'AWS Subnet',
      config: {
        vpc_id: 'aws_vpc.main.id',
        cidr_block: '10.30.1.0/24',
        availability_zone: 'us-east-1a',
        availability_zone_id: '',
        map_public_ip_on_launch: false,
        tags: { Name: 'private' },
      },
    };
    const mod = makeVpcModule([vpcRes, validSubnet]);
    const okRes = validateModuleResource(validSubnet, mod);
    assert.equal(okRes.valid, true);
    assert.equal(okRes.summaryWarnings.length, 0);

    const invalidCidrSubnet: ModuleResourceSpec = {
      ...validSubnet,
      config: { ...validSubnet.config, cidr_block: '999.0.0.1/24', vpc_id: 'aws_vpc.missing.id' },
    };
    const badRes = validateModuleResource(invalidCidrSubnet, mod);
    assert.equal(badRes.valid, false);
    assert.ok(badRes.fieldErrors.cidr_block);
    assert.ok(badRes.fieldErrors.vpc_id);

    const bothAzSubnet: ModuleResourceSpec = {
      ...validSubnet,
      config: {
        ...validSubnet.config,
        availability_zone: 'us-east-1a',
        availability_zone_id: 'use1-az1',
      },
    };
    const azRes = validateModuleResource(bothAzSubnet, mod);
    assert.equal(azRes.valid, false);
    assert.ok(azRes.fieldErrors.availability_zone_id);

    const outsideVpcSubnet: ModuleResourceSpec = {
      ...validSubnet,
      config: { ...validSubnet.config, cidr_block: '192.168.10.0/24' },
    };
    const warnRes = validateModuleResource(outsideVpcSubnet, mod);
    assert.equal(warnRes.valid, true);
    assert.ok(warnRes.fieldWarnings.cidr_block);
  });

  it('renders clean main.tf HCL with Terraform references and omits empty optional attrs', () => {
    const vpcRes: ModuleResourceSpec = {
      id: 'r-vpc',
      resourceType: 'aws_vpc',
      logicalName: 'main',
      displayName: 'Core VPC',
      config: {
        cidr_block: '${var.vpc_cidr}',
        enable_dns_support: true,
        enable_dns_hostnames: true,
        tags: { Name: 'main' },
      },
    };
    const subnetRes: ModuleResourceSpec = {
      id: 'r-sub',
      resourceType: 'aws_subnet',
      logicalName: 'private',
      displayName: 'AWS Subnet',
      config: {
        vpc_id: 'aws_vpc.main.id',
        cidr_block: '10.30.1.0/24',
        availability_zone: 'us-east-1a',
        availability_zone_id: '',
        map_public_ip_on_launch: false,
        tags: { Name: 'private' },
      },
    };

    const hcl = renderModuleResourceHcl(subnetRes);
    assert.ok(hcl.includes('resource "aws_subnet" "private"'));
    assert.ok(hcl.includes('vpc_id = aws_vpc.main.id'));
    assert.ok(hcl.includes('cidr_block = "10.30.1.0/24"'));
    assert.ok(!hcl.includes('availability_zone_id'));

    const files = generateModuleFiles(makeVpcModule([vpcRes, subnetRes]));
    const mainTf = files.find((f) => f.path.endsWith('/main.tf'));
    assert.ok(mainTf);
    assert.ok(mainTf.content.includes('cidr_block = var.vpc_cidr'));
    assert.ok(mainTf.content.includes('vpc_id = aws_vpc.main.id'));
    assert.ok(mainTf.content.includes('cidr_block = "10.30.1.0/24"'));
  });

  it('propagates logicalName renames across sibling resources and outputs', () => {
    const vpcRes: ModuleResourceSpec = {
      id: 'r-vpc',
      resourceType: 'aws_vpc',
      logicalName: 'core',
      displayName: 'Core VPC',
      config: { cidr_block: '10.30.0.0/16' },
    };
    const subnetRes: ModuleResourceSpec = {
      id: 'r-sub',
      resourceType: 'aws_subnet',
      logicalName: 'private',
      displayName: 'AWS Subnet',
      config: {
        vpc_id: 'aws_vpc.main.id',
        cidr_block: '10.30.1.0/24',
      },
    };
    const mod = makeVpcModule([vpcRes, subnetRes]);
    const propagated = propagateModuleResourceRename(mod, 'r-vpc', 'main', 'core');
    assert.equal(propagated.resources[1].config.vpc_id, 'aws_vpc.core.id');
    assert.equal(propagated.outputs[0].valueExpr, 'aws_vpc.core.id');
  });
});
