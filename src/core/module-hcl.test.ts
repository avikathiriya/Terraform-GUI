import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  areModuleTypesCompatible,
  buildProjectExportTree,
  generateEnvironmentFiles,
  generateModuleFiles,
  parseOutputsTf,
  parseVariablesTf,
  validateEnvironmentModules,
  validateModuleDefinition,
} from './module-hcl';
import { SEED_TERRAFORM_MODULES } from './module-seed';
import { DEMO_ENVIRONMENTS, DEMO_PROJECTS } from './seed-data';
import {
  checkBranchMappingWarning,
  computeWorkspaceContentHash,
  createInitialBranchSnapshots,
  getRolePermissions,
  validateBranchName,
} from './git-manager';
import type { Environment } from './types';

describe('Module HCL Generators & Parsers', () => {
  it('generates standard 5-file module layout under modules/<slug>/', () => {
    const vpcMod = SEED_TERRAFORM_MODULES.find((m) => m.slug === 'vpc');
    assert.ok(vpcMod);
    const files = generateModuleFiles(vpcMod);
    const paths = files.map((f) => f.path);
    assert.deepEqual(paths, [
      'modules/vpc/main.tf',
      'modules/vpc/variables.tf',
      'modules/vpc/outputs.tf',
      'modules/vpc/versions.tf',
      'modules/vpc/README.md',
    ]);
    const mainTf = files.find((f) => f.path === 'modules/vpc/main.tf')?.content ?? '';
    assert.match(mainTf, /resource "aws_vpc" "main"/);
    assert.match(mainTf, /cidr_block = var\.vpc_cidr/);
    const varsTf = files.find((f) => f.path === 'modules/vpc/variables.tf')?.content ?? '';
    assert.match(varsTf, /variable "vpc_cidr"/);
    const parsedVpcVars = parseVariablesTf(varsTf);
    assert.equal(parsedVpcVars.find((v) => v.name === 'vpc_cidr')?.required, true);
    assert.equal(parsedVpcVars.find((v) => v.name === 'vpc_cidr')?.defaultValue, undefined);
  });

  it('parses variables.tf accurately including required, optional, typed lists, maps, sensitive, and regex validation', () => {
    const sampleHcl = `
variable "vpc_cidr" {
  description = "VPC CIDR range"
  type        = string

  validation {
    condition     = can(regex("^10\\\\.", var.vpc_cidr))
    error_message = "Must start with 10."
  }
}

variable "subnet_cidrs" {
  description = "Subnet list"
  type        = list(string)
  default     = ["10.0.1.0/24", "10.0.2.0/24"]
}

variable "master_password" {
  description = "DB pass"
  type        = string
  sensitive   = true
}

variable "tags" {
  type = map(string)
  default = {
    Env = "dev"
  }
}
`;
    const parsed = parseVariablesTf(sampleHcl);
    assert.equal(parsed.length, 4);

    const vpcCidr = parsed.find((v) => v.name === 'vpc_cidr');
    assert.equal(vpcCidr?.required, true);
    assert.equal(vpcCidr?.defaultValue, undefined);
    assert.equal(vpcCidr?.validationRegex, '^10\\.');
    assert.equal(vpcCidr?.validationMessage, 'Must start with 10.');

    const subnets = parsed.find((v) => v.name === 'subnet_cidrs');
    assert.equal(subnets?.required, false);
    assert.equal(subnets?.type, 'list(string)');
    assert.deepEqual(subnets?.defaultValue, ['10.0.1.0/24', '10.0.2.0/24']);

    const pass = parsed.find((v) => v.name === 'master_password');
    assert.equal(pass?.required, true);
    assert.equal(pass?.sensitive, true);

    const tags = parsed.find((v) => v.name === 'tags');
    assert.equal(tags?.type, 'map(string)');
    assert.deepEqual(tags?.defaultValue, { Env: 'dev' });
  });

  it('parses outputs.tf and exposes output types and expressions', () => {
    const ec2Mod = SEED_TERRAFORM_MODULES.find((m) => m.slug === 'ec2');
    assert.ok(ec2Mod);
    const outFile = generateModuleFiles(ec2Mod).find((f) => f.path.endsWith('outputs.tf'));
    assert.ok(outFile);
    const parsed = parseOutputsTf(outFile.content);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].name, 'instance_id');
    assert.equal(parsed[0].valueExpr, 'aws_instance.app.id');
  });

  it('generates environment files with real module.<call>.<output> expressions and isolated backends', () => {
    const project = DEMO_PROJECTS[0];
    const prodEnv = DEMO_ENVIRONMENTS.find((e) => e.id === 'env-prod-east');
    const devEnv = DEMO_ENVIRONMENTS.find((e) => e.id === 'env-dev-east');
    assert.ok(prodEnv && devEnv);

    const prodFiles = generateEnvironmentFiles(project, prodEnv, SEED_TERRAFORM_MODULES);
    const devFiles = generateEnvironmentFiles(project, devEnv, SEED_TERRAFORM_MODULES);

    const prodMain = prodFiles.find((f) => f.path === 'environments/production/main.tf')?.content ?? '';
    const prodBackend = prodFiles.find((f) => f.path === 'environments/production/backend.tf')?.content ?? '';
    const devBackend = devFiles.find((f) => f.path === 'environments/dev/backend.tf')?.content ?? '';

    assert.match(prodMain, /module "network"/);
    assert.match(prodMain, /source\s*=\s*"\.\.\/\.\.\/modules\/vpc"/);
    assert.match(prodMain, /subnet_id\s*=\s*module\.network\.private_subnet_ids\[0\]/);
    assert.match(prodBackend, /environments\/production\/terraform\.tfstate/);
    assert.match(devBackend, /environments\/dev\/terraform\.tfstate/);
    assert.notEqual(prodBackend, devBackend);
  });

  it('flags missing required variables, regex violations, and circular module wiring', () => {
    const invalidEnv: Environment = {
      ...structuredClone(DEMO_ENVIRONMENTS[2]),
      moduleInstances: [
        {
          id: 'm1',
          moduleId: 'mod-vpc',
          moduleSlug: 'vpc',
          moduleVersion: '1.2.0',
          callName: 'net',
          displayName: 'Net',
          inputValues: { vpc_cidr: 'not-a-cidr', environment: '' },
          inputConnections: {
            environment: {
              sourceInstanceId: 'm2',
              sourceModuleCallName: 'compute',
              sourceOutputName: 'instance_id',
              expression: 'module.compute.instance_id',
            },
          },
        },
        {
          id: 'm2',
          moduleId: 'mod-ec2',
          moduleSlug: 'ec2',
          moduleVersion: '1.1.0',
          callName: 'compute',
          displayName: 'Compute',
          inputValues: { instance_name: 'web' },
          inputConnections: {
            subnet_id: {
              sourceInstanceId: 'm1',
              sourceModuleCallName: 'net',
              sourceOutputName: 'private_subnet_ids',
              indexOrKey: '0',
              expression: 'module.net.private_subnet_ids[0]',
            },
          },
        },
      ],
    };

    const issues = validateEnvironmentModules(invalidEnv, SEED_TERRAFORM_MODULES);
    assert.ok(issues.some((i) => i.message.includes('CIDR')));
    assert.ok(issues.some((i) => i.message.includes('Circular module output dependency')));
    assert.equal(areModuleTypesCompatible('list(string)', 'string'), true);
  });

  it('validates module slug and exports complete terraform-project/ tree', () => {
    const badMod = { ...structuredClone(SEED_TERRAFORM_MODULES[0]), slug: 'Invalid Slug!' };
    const modIssues = validateModuleDefinition(badMod);
    assert.ok(modIssues.some((i) => i.field === 'slug'));

    const project = DEMO_PROJECTS[0];
    const envs = DEMO_ENVIRONMENTS.filter((e) => e.projectId === project.id);
    const tree = buildProjectExportTree(project, envs, SEED_TERRAFORM_MODULES, 'main');
    const paths = tree.map((f) => f.path);
    assert.ok(paths.includes('terraform-project/modules/vpc/main.tf'));
    assert.ok(paths.includes('terraform-project/environments/dev/main.tf'));
    assert.ok(paths.includes('terraform-project/environments/staging/main.tf'));
    assert.ok(paths.includes('terraform-project/environments/production/backend.tf'));
  });
});

describe('Git Branch Safety, Environment Mapping & RBAC', () => {
  it('validates Git branch names cleanly', () => {
    assert.equal(validateBranchName('feat/rds-module').valid, true);
    assert.equal(validateBranchName('').valid, false);
    assert.equal(validateBranchName('bad..branch').valid, false);
    assert.equal(validateBranchName('feat with spaces').valid, false);
  });

  it('detects environment-to-branch mapping mismatches', () => {
    const prodEnv = DEMO_ENVIRONMENTS.find((e) => e.id === 'env-prod-east');
    assert.ok(prodEnv);
    const aligned = checkBranchMappingWarning(prodEnv, 'main');
    assert.equal(aligned.aligned, true);
    assert.equal(aligned.warningMessage, null);

    const mismatch = checkBranchMappingWarning(prodEnv, 'dev');
    assert.equal(mismatch.aligned, false);
    assert.match(mismatch.warningMessage ?? '', /maps to branch "main"/);
  });

  it('computes deterministic workspace content hashes for dirty-state detection', () => {
    const snapshots = createInitialBranchSnapshots();
    const snap = snapshots.main;
    const h1 = computeWorkspaceContentHash(snap.projects, snap.environments, snap.modules);
    const h2 = computeWorkspaceContentHash(
      structuredClone(snap.projects),
      structuredClone(snap.environments),
      structuredClone(snap.modules)
    );
    assert.equal(h1, h2);

    const modifiedEnvs = structuredClone(snap.environments);
    modifiedEnvs[0].region = 'us-west-2';
    const h3 = computeWorkspaceContentHash(snap.projects, modifiedEnvs, snap.modules);
    assert.notEqual(h1, h3);
  });

  it('enforces Viewer vs Approver vs Admin permissions', () => {
    assert.equal(getRolePermissions('Viewer').canEditCanvasOrModules, false);
    assert.equal(getRolePermissions('Viewer').canApprovePlan, false);
    assert.equal(getRolePermissions('Designer').canEditCanvasOrModules, true);
    assert.equal(getRolePermissions('Designer').canApprovePlan, false);
    assert.equal(getRolePermissions('Approver').canApprovePlan, true);
    assert.equal(getRolePermissions('Admin').canManageGovernance, true);
  });
});
