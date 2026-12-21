import { SEED_TERRAFORM_MODULES } from './module-seed';
import { DEMO_ENVIRONMENTS, DEMO_PROJECTS } from './seed-data';
import type {
  BranchWorkspaceSnapshot,
  Environment,
  GitBranchInfo,
  Project,
  TerraformModule,
  WorkspaceRole,
} from './types';

export function validateBranchName(name: string): { valid: boolean; reason?: string } {
  const trimmed = name.trim();
  if (!trimmed) return { valid: false, reason: 'Branch name cannot be empty.' };
  if (trimmed.length > 100) {
    return { valid: false, reason: 'Branch name must be 100 characters or fewer.' };
  }
  if (trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.endsWith('.')) {
    return { valid: false, reason: 'Branch name cannot start or end with "/" or ".".' };
  }
  if (trimmed.includes('..') || trimmed.includes('@{') || /[\s~^:?*\\[\]]/.test(trimmed)) {
    return {
      valid: false,
      reason: 'Use letters, numbers, "_", "-", or "/" without spaces or special Git ref operators.',
    };
  }
  return { valid: true };
}

export function computeWorkspaceContentHash(
  projects: Project[],
  environments: Environment[],
  modules: TerraformModule[]
): string {
  // Deterministic structural fingerprint excluding transient timestamps like lastSavedAt
  const normalizedEnvs = environments.map((e) => ({
    id: e.id,
    projectId: e.projectId,
    name: e.name,
    slug: e.slug,
    tier: e.tier,
    mappedBranch: e.mappedBranch,
    region: e.region,
    stateBackendType: e.stateBackendType,
    stateBucketHint: e.stateBucketHint ?? '',
    nodes: e.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      style: n.style,
      parentId: n.parentId,
      data: n.data,
    })),
    edges: e.edges,
    moduleInstances: e.moduleInstances,
    tfvarsValues: e.tfvarsValues,
    approvalPolicy: e.approvalPolicy,
    manualHclOverrides: e.manualHclOverrides,
  }));
  const normalizedMods = modules.map((m) => ({
    id: m.id,
    slug: m.slug,
    name: m.name,
    category: m.category,
    description: m.description,
    currentVersion: m.currentVersion,
    archived: m.archived,
    variables: m.variables,
    outputs: m.outputs,
    resources: m.resources,
  }));
  return JSON.stringify({ projects, normalizedEnvs, normalizedMods });
}

export interface BranchMappingStatus {
  aligned: boolean;
  expectedBranch: string;
  currentBranch: string;
  warningMessage: string | null;
}

export function checkBranchMappingWarning(
  env: Environment | undefined,
  currentBranch: string
): BranchMappingStatus {
  if (!env) {
    return {
      aligned: true,
      expectedBranch: currentBranch,
      currentBranch,
      warningMessage: null,
    };
  }
  const expected = env.mappedBranch || (env.tier === 'production' ? 'main' : env.tier);
  const aligned = expected === currentBranch;
  if (aligned) {
    return {
      aligned: true,
      expectedBranch: expected,
      currentBranch,
      warningMessage: null,
    };
  }
  return {
    aligned: false,
    expectedBranch: expected,
    currentBranch,
    warningMessage: `${env.name} maps to branch "${expected}", but you are currently viewing branch "${currentBranch}". Verify your target branch before committing or deploying.`,
  };
}

export interface RolePermissions {
  canEditCanvasOrModules: boolean;
  canSwitchBranch: boolean;
  canCreateBranch: boolean;
  canEditProduction: boolean;
  canApprovePlan: boolean;
  canManageGovernance: boolean;
}

export function getRolePermissions(role: WorkspaceRole): RolePermissions {
  switch (role) {
    case 'Viewer':
      return {
        canEditCanvasOrModules: false,
        canSwitchBranch: true,
        canCreateBranch: false,
        canEditProduction: false,
        canApprovePlan: false,
        canManageGovernance: false,
      };
    case 'Designer':
      return {
        canEditCanvasOrModules: true,
        canSwitchBranch: true,
        canCreateBranch: true,
        canEditProduction: true,
        canApprovePlan: false,
        canManageGovernance: false,
      };
    case 'Operator':
      return {
        canEditCanvasOrModules: true,
        canSwitchBranch: true,
        canCreateBranch: true,
        canEditProduction: true,
        canApprovePlan: false,
        canManageGovernance: false,
      };
    case 'Approver':
      return {
        canEditCanvasOrModules: true,
        canSwitchBranch: true,
        canCreateBranch: true,
        canEditProduction: true,
        canApprovePlan: true,
        canManageGovernance: false,
      };
    case 'Admin':
    default:
      return {
        canEditCanvasOrModules: true,
        canSwitchBranch: true,
        canCreateBranch: true,
        canEditProduction: true,
        canApprovePlan: true,
        canManageGovernance: true,
      };
  }
}

export function createInitialDemoBranches(): GitBranchInfo[] {
  return [
    {
      name: 'main',
      sha: '9a41c2b8f01234567890abcdef1234567890abcd',
      shortSha: '9a41c2b',
      protected: true,
      commitMessage: 'chore(prod): lock VPC v1.2.0 and EC2 compute baseline',
      authorName: 'Platform Release Bot',
      authorDate: '2026-12-17T03:45:00Z',
      isDefault: true,
      aheadBy: 0,
      behindBy: 0,
    },
    {
      name: 'staging',
      sha: '5e72d10a1234567890abcdef1234567890abcdef',
      shortSha: '5e72d10',
      protected: false,
      commitMessage: 'feat(staging): validate 10.20.0.0/16 VPC CIDR module wiring',
      authorName: 'Infra Architect',
      authorDate: '2026-12-16T18:20:00Z',
      aheadBy: 2,
      behindBy: 0,
    },
    {
      name: 'dev',
      sha: '1c88b43f9876543210fedcba9876543210fedcba',
      shortSha: '1c88b43',
      protected: false,
      commitMessage: 'wip(dev): compose modular VPC and EC2 sandbox',
      authorName: 'DevOps Sandbox',
      authorDate: '2026-12-16T12:00:00Z',
      aheadBy: 4,
      behindBy: 1,
    },
  ];
}

export function createInitialBranchSnapshots(): Record<string, BranchWorkspaceSnapshot> {
  const mainProjects = structuredClone(DEMO_PROJECTS);
  const mainEnvs = structuredClone(DEMO_ENVIRONMENTS);
  const mainModules = structuredClone(SEED_TERRAFORM_MODULES);

  const stagingProjects = structuredClone(DEMO_PROJECTS);
  const stagingEnvs = structuredClone(DEMO_ENVIRONMENTS);
  const stagingModules = structuredClone(SEED_TERRAFORM_MODULES);
  const stgVpc = stagingEnvs
    .find((e) => e.id === 'env-staging-east')
    ?.moduleInstances.find((m) => m.callName === 'network');
  if (stgVpc) {
    stgVpc.inputValues = {
      ...stgVpc.inputValues,
      vpc_cidr: '10.20.0.0/16',
    };
  }

  const devProjects = structuredClone(DEMO_PROJECTS);
  const devEnvs = structuredClone(DEMO_ENVIRONMENTS);
  const devModules = structuredClone(SEED_TERRAFORM_MODULES);
  const devEnv = devEnvs.find((e) => e.id === 'env-dev-east');
  if (devEnv) {
    devEnv.moduleInstances = [
      ...devEnv.moduleInstances,
      {
        id: 'mi-dev-s3',
        moduleId: 'mod-s3',
        moduleSlug: 's3',
        moduleVersion: '1.0.0',
        callName: 'dev_artifacts',
        displayName: 'Dev Artifacts Bucket',
        inputValues: {
          bucket_name: 'dev-artifacts-scratch',
          versioning_enabled: false,
          sse_algorithm: 'AES256',
        },
        inputConnections: {},
      },
    ];
  }

  return {
    main: {
      branchName: 'main',
      commitSha: '9a41c2b8f01234567890abcdef1234567890abcd',
      commitMessage: 'chore(prod): lock VPC v1.2.0 and EC2 compute baseline',
      committedAt: '2026-12-17T03:45:00Z',
      authorName: 'Platform Release Bot',
      projects: mainProjects,
      environments: mainEnvs,
      modules: mainModules,
    },
    staging: {
      branchName: 'staging',
      commitSha: '5e72d10a1234567890abcdef1234567890abcdef',
      commitMessage: 'feat(staging): validate 10.20.0.0/16 VPC CIDR module wiring',
      committedAt: '2026-12-16T18:20:00Z',
      authorName: 'Infra Architect',
      projects: stagingProjects,
      environments: stagingEnvs,
      modules: stagingModules,
    },
    dev: {
      branchName: 'dev',
      commitSha: '1c88b43f9876543210fedcba9876543210fedcba',
      commitMessage: 'wip(dev): compose modular VPC and EC2 sandbox',
      committedAt: '2026-12-16T12:00:00Z',
      authorName: 'DevOps Sandbox',
      projects: devProjects,
      environments: devEnvs,
      modules: devModules,
    },
  };
}
