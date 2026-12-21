import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyComponentNetworkMode,
  buildComponentFromTemplate,
  getSuggestedEnvCallName,
  searchCatalogAndTemplates,
  syncModuleOutputsFromResources,
  syncModuleVariablesFromResources,
} from './component-templates';
import {
  buildProjectExportTree,
  generateEnvironmentFiles,
  generateModuleFiles,
  validateModuleDefinition,
} from './module-hcl';
import { validateModuleResource } from './module-resource-schema';
import { SEED_TERRAFORM_MODULES } from './module-seed';
import { DEMO_ENVIRONMENTS, DEMO_PROJECTS } from './seed-data';
import type { Environment, TerraformModule } from './types';

function makeEc2Module(mode: 'existing_vpc' | 'default_vpc' = 'existing_vpc'): TerraformModule {
  const built = buildComponentFromTemplate('ec2-app', { networkMode: mode });
  return {
    id: 'mod-comp-ec2-app',
    slug: built.slug,
    name: built.name,
    category: built.category,
    provider: 'aws',
    description: built.description,
    currentVersion: '1.0.0',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isComponentModule: true,
    componentTemplateId: built.templateId,
    networkMode: built.networkMode,
    resources: built.resources,
    variables: built.variables,
    outputs: built.outputs,
    auxiliaryFiles: built.auxiliaryFiles,
    versions: [],
  };
}

describe('Resource-Driven Component Templates (EC2 App)', () => {
  it('distinguishes component templates, individual resources, and legacy saved modules on search', () => {
    const res = searchCatalogAndTemplates('ec2', SEED_TERRAFORM_MODULES);
    assert.ok(res.templates.some((t) => t.id === 'ec2-app'));
    assert.ok(res.resources.some((r) => r.resourceType === 'aws_instance'));
    assert.ok(res.resources.some((r) => r.resourceType === 'aws_key_pair'));
    assert.ok(res.savedModules.some((m) => m.slug === 'ec2'));
    assert.equal(SEED_TERRAFORM_MODULES.length, 7);
  });

  it('generates a single cohesive modules/ec2-app/ folder with split .tf files and install-nginx.sh', () => {
    const ec2Mod = makeEc2Module('existing_vpc');
    const files = generateModuleFiles(ec2Mod);
    const paths = files.map((f) => f.path);

    assert.deepEqual(paths, [
      'modules/ec2-app/main.tf',
      'modules/ec2-app/key_pair.tf',
      'modules/ec2-app/security_group.tf',
      'modules/ec2-app/ec2.tf',
      'modules/ec2-app/variables.tf',
      'modules/ec2-app/outputs.tf',
      'modules/ec2-app/versions.tf',
      'modules/ec2-app/install-nginx.sh',
      'modules/ec2-app/README.md',
    ]);

    const keyPairTf = files.find((f) => f.path.endsWith('key_pair.tf'))?.content ?? '';
    assert.match(keyPairTf, /resource "aws_key_pair" "my_key"/);
    assert.match(keyPairTf, /public_key = var\.public_key/);
    assert.doesNotMatch(keyPairTf, /PRIVATE KEY/i);

    const sgTf = files.find((f) => f.path.endsWith('security_group.tf'))?.content ?? '';
    assert.match(sgTf, /resource "aws_security_group" "my_sg"/);
    assert.match(sgTf, /resource "aws_vpc_security_group_ingress_rule" "ssh"/);
    assert.match(sgTf, /cidr_ipv4 = var\.ssh_allowed_cidrs/);
    assert.match(sgTf, /resource "aws_vpc_security_group_ingress_rule" "http"/);
    assert.match(sgTf, /resource "aws_vpc_security_group_egress_rule" "all"/);

    const ec2Tf = files.find((f) => f.path.endsWith('ec2.tf'))?.content ?? '';
    assert.match(ec2Tf, /resource "aws_instance" "my_instance"/);
    assert.match(ec2Tf, /ami\s*=\s*var\.ec2_ami_id/);
    assert.doesNotMatch(ec2Tf, /ami-[0-9a-f]{8,}/i);
    assert.match(ec2Tf, /count\s*=\s*var\.instance_count/);
    assert.match(ec2Tf, /file\("\$\{path\.module\}\/install-nginx\.sh"\)/);
    assert.match(ec2Tf, /root_block_device \{/);
    assert.match(ec2Tf, /encrypted\s*=\s*true/);
    assert.match(ec2Tf, /Name = "\$\{var\.environment\}-app"/);

    const varsTf = files.find((f) => f.path.endsWith('variables.tf'))?.content ?? '';
    assert.match(varsTf, /variable "public_key"/);
    assert.match(varsTf, /variable "ec2_ami_id"/);
    assert.match(varsTf, /variable "ssh_allowed_cidrs"/);
    assert.doesNotMatch(varsTf, /default\s*=\s*"0\.0\.0\.0\/0"\s*\n\}\s*\n*variable "http/);
    // Ensure ssh_allowed_cidrs does NOT default to 0.0.0.0/0
    const sshVarBlock = varsTf.match(/variable "ssh_allowed_cidrs" \{[\s\S]*?\}/)?.[0] ?? '';
    assert.doesNotMatch(sshVarBlock, /default\s*=/);

    const outsTf = files.find((f) => f.path.endsWith('outputs.tf'))?.content ?? '';
    assert.match(outsTf, /output "instance_ids"/);
    assert.match(outsTf, /output "private_ips"/);
    assert.match(outsTf, /output "security_group_id"/);
    assert.match(outsTf, /output "key_pair_name"/);
  });

  it('switches cleanly between existing_vpc and default_vpc modes', () => {
    const ec2Mod = makeEc2Module('existing_vpc');
    assert.ok(ec2Mod.variables.some((v) => v.name === 'vpc_id'));
    assert.ok(ec2Mod.variables.some((v) => v.name === 'subnet_id'));

    const switched = applyComponentNetworkMode(ec2Mod, 'default_vpc');
    const defaultMod: TerraformModule = { ...ec2Mod, ...switched };
    assert.equal(defaultMod.networkMode, 'default_vpc');
    assert.ok(!defaultMod.variables.some((v) => v.name === 'vpc_id'));
    assert.ok(!defaultMod.variables.some((v) => v.name === 'subnet_id'));

    const files = generateModuleFiles(defaultMod);
    const mainTf = files.find((f) => f.path.endsWith('main.tf'))?.content ?? '';
    const sgTf = files.find((f) => f.path.endsWith('security_group.tf'))?.content ?? '';
    const ec2Tf = files.find((f) => f.path.endsWith('ec2.tf'))?.content ?? '';

    assert.match(mainTf, /data "aws_vpc" "default"/);
    assert.match(mainTf, /data "aws_subnets" "default"/);
    assert.match(sgTf, /vpc_id = data\.aws_vpc\.default\.id/);
    assert.match(ec2Tf, /subnet_id\s*=\s*data\.aws_subnets\.default\.ids\[0\]/);
  });

  it('rejects private SSH keys and warns loudly on SSH 0.0.0.0/0', () => {
    const ec2Mod = makeEc2Module('existing_vpc');
    const keyRes = ec2Mod.resources.find((r) => r.resourceType === 'aws_key_pair');
    const sshRes = ec2Mod.resources.find((r) => r.logicalName === 'ssh');
    assert.ok(keyRes && sshRes);

    const badKey = {
      ...keyRes,
      config: { ...keyRes.config, public_key: '-----BEGIN OPENSSH PRIVATE KEY-----\nabc' },
    };
    const keyVal = validateModuleResource(badKey, ec2Mod);
    assert.equal(keyVal.valid, false);
    assert.match(keyVal.fieldErrors.public_key ?? '', /Private SSH key/i);

    const openSsh = {
      ...sshRes,
      config: { ...sshRes.config, cidr_ipv4: '0.0.0.0/0' },
    };
    const sshVal = validateModuleResource(openSsh, ec2Mod);
    assert.ok(sshVal.fieldWarnings.cidr_ipv4);
    assert.match(sshVal.fieldWarnings.cidr_ipv4, /0\.0\.0\.0\/0/);

    const modIssues = validateModuleDefinition(ec2Mod);
    assert.equal(modIssues.filter((i) => i.severity === 'error').length, 0);
  });

  it('reuses one modules/ec2-app/ folder across DEV, STAGING, and PRODUCTION with isolated state', () => {
    const project = DEMO_PROJECTS[0];
    const ec2Mod = makeEc2Module('existing_vpc');
    const allModules = [ec2Mod, ...SEED_TERRAFORM_MODULES];

    const devEnvBase = DEMO_ENVIRONMENTS.find((e) => e.tier === 'dev')!;
    const stagingEnvBase = DEMO_ENVIRONMENTS.find((e) => e.tier === 'staging')!;
    const prodEnvBase = DEMO_ENVIRONMENTS.find((e) => e.tier === 'production')!;

    assert.equal(getSuggestedEnvCallName(devEnvBase, ec2Mod), 'dev_infra_app');
    assert.equal(getSuggestedEnvCallName(stagingEnvBase, ec2Mod), 'staging_infra_app');
    assert.equal(getSuggestedEnvCallName(prodEnvBase, ec2Mod), 'prod_infra_app');

    const withApp = (env: Environment, callName: string, instanceType: string, count: number): Environment => ({
      ...structuredClone(env),
      moduleInstances: [
        ...env.moduleInstances,
        {
          id: `mi-${callName}`,
          moduleId: ec2Mod.id,
          moduleSlug: ec2Mod.slug,
          moduleVersion: ec2Mod.currentVersion,
          callName,
          displayName: callName,
          inputValues: {
            environment: env.slug,
            ec2_instance_type: instanceType,
            instance_count: count,
          },
          inputConnections: {},
        },
      ],
    });

    const devEnv = withApp(devEnvBase, 'dev_infra_app', 't3.micro', 1);
    const stagingEnv = withApp(stagingEnvBase, 'staging_infra_app', 't3.small', 2);
    const prodEnv = withApp(prodEnvBase, 'prod_infra_app', 't3.medium', 3);

    const devFiles = generateEnvironmentFiles(project, devEnv, allModules);
    const prodFiles = generateEnvironmentFiles(project, prodEnv, allModules);

    const devMain = devFiles.find((f) => f.path.endsWith('/main.tf'))?.content ?? '';
    const devProviders = devFiles.find((f) => f.path.endsWith('/providers.tf'))?.content ?? '';
    const prodMain = prodFiles.find((f) => f.path.endsWith('/main.tf'))?.content ?? '';

    assert.match(devMain, /module "dev_infra_app"/);
    assert.match(devMain, /source = "\.\.\/\.\.\/modules\/ec2-app"/);
    assert.match(devMain, /ec2_instance_type = "t3\.micro"/);
    assert.match(devProviders, /provider "aws"/);

    assert.match(prodMain, /module "prod_infra_app"/);
    assert.match(prodMain, /ec2_instance_type = "t3\.medium"/);
    assert.match(prodMain, /instance_count = 3/);

    const tree = buildProjectExportTree(project, [devEnv, stagingEnv, prodEnv], allModules, 'main');
    const paths = tree.map((f) => f.path);
    assert.ok(paths.includes('terraform-project/modules/ec2-app/ec2.tf'));
    assert.ok(paths.includes('terraform-project/modules/ec2-app/install-nginx.sh'));
    assert.ok(paths.includes('terraform-project/environments/dev/providers.tf'));

    // Verify generating ONLY the ec2-app component never creates separate key-pair or security-group folders
    const ec2OnlyTree = buildProjectExportTree(project, [devEnv], [ec2Mod], 'main');
    const ec2OnlyPaths = ec2OnlyTree.map((f) => f.path);
    assert.ok(!ec2OnlyPaths.some((p) => p.includes('modules/key-pair/')));
    assert.ok(!ec2OnlyPaths.some((p) => p.includes('modules/security-group/')));
  });

  it('auto-syncs missing var.* definitions and key resource outputs', () => {
    const ec2Mod = makeEc2Module('existing_vpc');
    const stripped: TerraformModule = {
      ...ec2Mod,
      variables: [],
      outputs: [],
    };
    const syncedVars = syncModuleVariablesFromResources(stripped);
    const syncedOuts = syncModuleOutputsFromResources(stripped);

    assert.ok(syncedVars.some((v) => v.name === 'ec2_ami_id'));
    assert.ok(syncedVars.some((v) => v.name === 'public_key'));
    assert.ok(syncedVars.some((v) => v.name === 'ssh_allowed_cidrs'));
    assert.ok(syncedOuts.some((o) => o.name === 'security_group_id'));
    assert.ok(syncedOuts.some((o) => o.name === 'key_pair_name'));
  });
});
