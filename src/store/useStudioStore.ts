import { create } from 'zustand';
import { getResourceDefinition, sanitizeTerraformId } from '../core/aws-catalog';
import { computeAutoLayout } from '../core/auto-layout';
import {
  computeWorkspaceContentHash,
  createInitialBranchSnapshots,
  createInitialDemoBranches,
  validateBranchName,
} from '../core/git-manager';
import {
  propagateLogicalNameChange,
  resolveEdgeConnectionWiring,
  validateInfrastructureGraph,
} from '../core/graph-validation';
import { SEED_TERRAFORM_MODULES } from '../core/module-seed';
import {
  applyComponentNetworkMode,
  type BuiltComponentModule,
} from '../core/component-templates';
import {
  normalizeModuleResourceConfig,
  propagateModuleResourceRename,
} from '../core/module-resource-schema';
import {
  evaluateAuthResponseStatus,
  type SessionStatusState,
} from '../core/network-resilience';
import { DEMO_ENVIRONMENTS, DEMO_PROJECTS } from '../core/seed-data';
import type {
  ApprovalPolicy,
  BranchWorkspaceSnapshot,
  CanvasEdge,
  CanvasNode,
  CloudProvider,
  EdgeSemantics,
  EnvTier,
  Environment,
  ExecutionAuditEntry,
  GitBranchInfo,
  GitProviderMode,
  GitRepositoryInfo,
  ModuleCategory,
  ModuleNetworkMode,
  ModuleOutputConnection,
  ModuleOutputDef,
  ModuleResourceSpec,
  ModuleVariableDef,
  NavSection,
  Project,
  ResourceNodeData,
  TerraformModule,
  WorkspaceRole,
} from '../core/types';

const STORAGE_KEY = 'tfvs_studio_state_v1';
const LAYOUT_PREFS_KEY = 'tfvs_layout_prefs_v1';

export type SidebarMode = 'expanded' | 'compact' | 'collapsed';
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';

export interface PanelSizes {
  paletteWidth: number;
  inspectorWidth: number;
  hclHeight: number;
}

interface LayoutPreferences {
  sidebarMode: SidebarMode;
  paletteOpen: boolean;
  inspectorOpen: boolean;
  hclDrawerOpen: boolean;
  panelSizes: PanelSizes;
}

const DEFAULT_LAYOUT_PREFS: LayoutPreferences = {
  sidebarMode: 'expanded',
  paletteOpen: true,
  inspectorOpen: true,
  hclDrawerOpen: true,
  panelSizes: {
    paletteWidth: 236,
    inspectorWidth: 316,
    hclHeight: 216,
  },
};

interface HistorySnapshot {
  envId: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  category: 'canvas' | 'project' | 'code' | 'validation' | 'module' | 'git';
}

export interface GitAuthUser {
  login: string;
  name?: string | null;
  avatarUrl?: string | null;
}

export interface GitAuthState {
  configured: boolean;
  connected: boolean;
  provider: 'github';
  user: GitAuthUser | null;
}

interface PersistedSlice {
  projects: Project[];
  environments: Environment[];
  modules: TerraformModule[];
  activeProjectId: string;
  activeEnvironmentId: string;
  activeProviderFilter: CloudProvider | 'all';
  theme: 'light' | 'dark';
  activities: ActivityEntry[];
  workspaceRole: WorkspaceRole;
  gitMode: GitProviderMode;
  currentBranch: string;
  branches: GitBranchInfo[];
  branchSnapshots: Record<string, BranchWorkspaceSnapshot>;
  lastCommittedHashByBranch: Record<string, string>;
  connectedRepo: GitRepositoryInfo | null;
}

interface StudioState extends PersistedSlice {
  activeSection: NavSection;
  lastOverviewSection: NavSection;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  activeEdgeSemantics: EdgeSemantics;
  searchQuery: string;
  clipboardNodes: CanvasNode[];
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];

  // Independent UI & panel layout state
  sidebarMode: SidebarMode;
  paletteOpen: boolean;
  inspectorOpen: boolean;
  hclDrawerOpen: boolean;
  designerFullscreen: boolean;
  preFullscreenPanels: {
    paletteOpen: boolean;
    inspectorOpen: boolean;
    hclDrawerOpen: boolean;
  } | null;
  panelSizes: PanelSizes;

  // Save & session stability state
  saveStatus: SaveStatus;
  saveError: string | null;
  lastSavedAt: string | null;
  sessionStatus: SessionStatusState;

  // Git & Branch Switch state
  gitAuth: GitAuthState;
  repositories: GitRepositoryInfo[];
  gitLoading: boolean;
  gitError: string | null;
  pendingBranchSwitch: { targetBranch: string; reason: string } | null;

  setActiveSection: (section: NavSection) => void;
  switchWorkspace: (target: 'overview' | 'designer') => void;
  setActiveProject: (projectId: string) => void;
  setActiveEnvironment: (envId: string) => void;
  setActiveProviderFilter: (provider: CloudProvider | 'all') => void;
  setTheme: (theme: 'light' | 'dark') => void;
  toggleTheme: () => void;
  setSearchQuery: (q: string) => void;
  setSelectedNodeId: (id: string | null) => void;
  setSelectedEdgeId: (id: string | null) => void;
  setActiveEdgeSemantics: (semantics: EdgeSemantics) => void;
  setWorkspaceRole: (role: WorkspaceRole) => void;

  setSidebarMode: (mode: SidebarMode) => void;
  toggleSidebar: () => void;
  toggleCompactSidebar: () => void;
  setPaletteOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setHclDrawerOpen: (open: boolean) => void;
  toggleDesignerFullscreen: () => void;
  setPanelSize: (panel: keyof PanelSizes, size: number) => void;
  handleApiResponseStatus: (httpStatus: number) => void;
  dismissSessionBanner: () => void;

  createProject: (input: {
    name: string;
    description: string;
    primaryProvider: CloudProvider;
    initialEnvName: string;
    region: string;
  }) => string;
  createEnvironment: (input: {
    projectId: string;
    name: string;
    region: string;
    terraformVersion: string;
    stateBackendType: 'local_preview' | 's3';
    tier?: EnvTier;
    mappedBranch?: string;
  }) => string;
  updateEnvironmentSettings: (
    envId: string,
    patch: Partial<
      Pick<
        Environment,
        | 'name'
        | 'region'
        | 'secondaryRegion'
        | 'terraformVersion'
        | 'stateBackendType'
        | 'stateBucketHint'
        | 'stateKeyPrefix'
        | 'mappedBranch'
        | 'tier'
      >
    >
  ) => void;
  updateEnvApprovalPolicy: (envId: string, patch: Partial<ApprovalPolicy>) => void;
  recordEnvGovernanceAction: (
    envId: string,
    action: ExecutionAuditEntry['action'],
    summary: string
  ) => void;

  setEnvironmentGraph: (
    envId: string,
    nodes: CanvasNode[],
    edges: CanvasEdge[],
    recordHistory?: boolean
  ) => void;
  addResourceNode: (
    resourceType: string,
    position?: { x: number; y: number }
  ) => string | null;
  addGroupNode: (title?: string) => string;
  addAnnotationNode: (text?: string) => string;
  updateNodeData: (
    nodeId: string,
    patch: Partial<ResourceNodeData> | { title?: string; subtitle?: string; text?: string }
  ) => void;
  updateResourceConfig: (
    nodeId: string,
    config: Record<string, unknown>,
    logicalName?: string,
    displayName?: string
  ) => void;
  deleteSelected: (nodeIds: string[], edgeIds: string[]) => void;
  copyNodes: (nodeIds: string[]) => void;
  pasteNodes: () => void;
  autoLayoutActiveEnv: () => void;
  toggleEdgeSemantics: (edgeId: string) => void;
  connectNodes: (input: {
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }) => { ok: boolean; error?: string };

  undo: () => void;
  redo: () => void;

  setManualHclOverride: (
    filePath: string,
    content: string,
    baselineGenerated?: string
  ) => void;
  clearManualHclOverride: (filePath: string) => void;

  // Module Studio Actions (Mode A)
  createModule: (input: {
    name: string;
    slug?: string;
    category: ModuleCategory;
    description: string;
    provider?: CloudProvider;
  }) => string;
  updateModule: (
    moduleId: string,
    patch: Partial<Pick<TerraformModule, 'name' | 'slug' | 'category' | 'description'>>
  ) => void;
  duplicateModule: (moduleId: string) => string | null;
  archiveModule: (moduleId: string, archived: boolean) => void;
  deleteModule: (moduleId: string) => void;
  addModuleVariable: (moduleId: string, variable: ModuleVariableDef) => void;
  updateModuleVariable: (moduleId: string, index: number, variable: ModuleVariableDef) => void;
  removeModuleVariable: (moduleId: string, index: number) => void;
  addModuleOutput: (moduleId: string, output: ModuleOutputDef) => void;
  updateModuleOutput: (moduleId: string, index: number, output: ModuleOutputDef) => void;
  removeModuleOutput: (moduleId: string, index: number) => void;
  addModuleResource: (moduleId: string, resource: Omit<ModuleResourceSpec, 'id'>) => string;
  updateModuleResource: (
    moduleId: string,
    resourceId: string,
    patch: Partial<ModuleResourceSpec>
  ) => void;
  removeModuleResource: (moduleId: string, resourceId: string) => void;
  publishModuleVersion: (moduleId: string, version: string, changelog: string) => void;
  createOrSelectComponentModule: (built: BuiltComponentModule) => string;
  applyComponentTemplateToModule: (
    moduleId: string,
    built: BuiltComponentModule,
    mode?: 'replace' | 'merge'
  ) => void;
  setModuleNetworkMode: (moduleId: string, mode: ModuleNetworkMode) => void;
  updateModuleAuxiliaryFile: (moduleId: string, fileName: string, content: string) => void;
  setModuleManualHclOverride: (
    moduleId: string,
    filePath: string,
    content: string,
    baselineGenerated?: string
  ) => void;
  clearModuleManualHclOverride: (moduleId: string, filePath: string) => void;
  convertResourceFieldToVariable: (
    moduleId: string,
    resourceId: string,
    fieldName: string,
    varDef: ModuleVariableDef
  ) => void;

  // Environment Composer Actions (Mode B)
  addModuleInstanceToEnv: (
    envId: string,
    moduleId: string,
    callName: string,
    displayName?: string
  ) => { ok: boolean; id?: string; error?: string };
  updateModuleInstanceInput: (
    envId: string,
    instanceId: string,
    varName: string,
    value: unknown
  ) => void;
  updateModuleInstanceVersion: (
    envId: string,
    instanceId: string,
    version: string
  ) => void;
  connectModuleOutputToInput: (
    envId: string,
    targetInstanceId: string,
    targetVarName: string,
    connection: ModuleOutputConnection
  ) => void;
  disconnectModuleInput: (
    envId: string,
    targetInstanceId: string,
    targetVarName: string
  ) => void;
  removeModuleInstanceFromEnv: (envId: string, instanceId: string) => void;

  // Git & Branch Safety Actions
  hasUncommittedChanges: () => boolean;
  checkGitAuthStatus: () => Promise<void>;
  disconnectGitHub: () => Promise<void>;
  fetchGithubRepos: () => Promise<void>;
  selectGithubRepo: (repo: GitRepositoryInfo) => Promise<void>;
  refreshBranches: () => Promise<void>;
  createBranch: (
    branchName: string,
    fromBranch?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  requestBranchSwitch: (targetBranch: string) => { switched: boolean; needsConfirm: boolean };
  confirmBranchSwitchSave: (commitMessage: string) => void;
  confirmBranchSwitchDiscard: () => void;
  cancelBranchSwitch: () => void;
  commitChangesToBranch: (commitMessage: string) => void;

  saveWorkspaceSnapshot: () => string;
  reloadSavedWorkspace: () => { ok: boolean; message: string };
  importProjectBundle: (jsonText: string) => { ok: boolean; message: string };
  resetDemoWorkspace: () => void;
}

function clampNumber(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function normalizeEnvironment(env: Partial<Environment> & { id: string; projectId: string; name: string; slug: string }): Environment {
  const slugLower = env.slug.toLowerCase();
  const inferredTier: EnvTier =
    env.tier ??
    (slugLower.includes('prod')
      ? 'production'
      : slugLower.includes('stag')
        ? 'staging'
        : slugLower.includes('dev') || slugLower.includes('sandbox')
          ? 'dev'
          : 'custom');
  const inferredBranch =
    env.mappedBranch ??
    (inferredTier === 'production' ? 'main' : inferredTier === 'staging' ? 'staging' : 'dev');

  return {
    provider: 'aws',
    region: 'us-east-1',
    terraformVersion: '1.9.8',
    stateBackendType: inferredTier === 'dev' ? 'local_preview' : 's3',
    nodes: [],
    edges: [],
    manualHclOverrides: {},
    lastSavedAt: new Date().toISOString(),
    isDemo: false,
    ...env,
    tier: inferredTier,
    mappedBranch: inferredBranch,
    stateKeyPrefix: env.stateKeyPrefix ?? `environments/${env.slug}/terraform.tfstate`,
    moduleInstances: env.moduleInstances ?? [],
    tfvarsValues: env.tfvarsValues ?? { environment: env.slug },
    approvalPolicy: env.approvalPolicy ?? {
      requireConfirmation: inferredTier === 'production',
      requirePlanApproval: inferredTier === 'production' || inferredTier === 'staging',
      requireTwoPersonApproval: inferredTier === 'production',
      protectedBranchesOnly: inferredTier === 'production',
      allowApplyInDemo: false,
    },
    executionHistory: env.executionHistory ?? [],
  };
}

function loadLayoutPreferences(): LayoutPreferences {
  if (typeof window === 'undefined') return DEFAULT_LAYOUT_PREFS;
  try {
    const raw = window.localStorage.getItem(LAYOUT_PREFS_KEY);
    if (!raw) return DEFAULT_LAYOUT_PREFS;
    const parsed = JSON.parse(raw) as Partial<LayoutPreferences>;
    const sidebarMode: SidebarMode =
      parsed.sidebarMode === 'compact' ||
      parsed.sidebarMode === 'collapsed' ||
      parsed.sidebarMode === 'expanded'
        ? parsed.sidebarMode
        : 'expanded';
    return {
      sidebarMode,
      paletteOpen:
        typeof parsed.paletteOpen === 'boolean'
          ? parsed.paletteOpen
          : DEFAULT_LAYOUT_PREFS.paletteOpen,
      inspectorOpen:
        typeof parsed.inspectorOpen === 'boolean'
          ? parsed.inspectorOpen
          : DEFAULT_LAYOUT_PREFS.inspectorOpen,
      hclDrawerOpen:
        typeof parsed.hclDrawerOpen === 'boolean'
          ? parsed.hclDrawerOpen
          : DEFAULT_LAYOUT_PREFS.hclDrawerOpen,
      panelSizes: {
        paletteWidth: clampNumber(
          parsed.panelSizes?.paletteWidth ?? DEFAULT_LAYOUT_PREFS.panelSizes.paletteWidth,
          196,
          360
        ),
        inspectorWidth: clampNumber(
          parsed.panelSizes?.inspectorWidth ?? DEFAULT_LAYOUT_PREFS.panelSizes.inspectorWidth,
          260,
          440
        ),
        hclHeight: clampNumber(
          parsed.panelSizes?.hclHeight ?? DEFAULT_LAYOUT_PREFS.panelSizes.hclHeight,
          140,
          420
        ),
      },
    };
  } catch {
    return DEFAULT_LAYOUT_PREFS;
  }
}

function persistLayoutPreferences(prefs: LayoutPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAYOUT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore layout preference storage errors
  }
}

function buildDefaultPersistedState(): PersistedSlice {
  const snapshots = createInitialBranchSnapshots();
  const committedHashes: Record<string, string> = {};
  for (const [branch, snap] of Object.entries(snapshots)) {
    committedHashes[branch] = computeWorkspaceContentHash(
      snap.projects,
      snap.environments,
      snap.modules
    );
  }
  const initialMain = snapshots.main;

  return {
    projects: initialMain.projects,
    environments: initialMain.environments,
    modules: initialMain.modules,
    activeProjectId: initialMain.projects[0].id,
    activeEnvironmentId:
      initialMain.environments.find((e) => e.tier === 'dev')?.id ?? initialMain.environments[0].id,
    activeProviderFilter: 'aws',
    theme: 'dark',
    workspaceRole: 'Admin',
    gitMode: 'local_demo',
    currentBranch: 'main',
    branches: createInitialDemoBranches(),
    branchSnapshots: snapshots,
    lastCommittedHashByBranch: committedHashes,
    connectedRepo: null,
    activities: [
      {
        id: 'act-seed-1',
        timestamp: new Date().toISOString(),
        actor: 'Demo Workspace',
        action: 'Loaded 3-tier AWS Architecture & Module Studio',
        target: 'Core Commerce Platform',
        category: 'project',
      },
    ],
  };
}

function loadPersistedState(): PersistedSlice {
  const fallback = buildDefaultPersistedState();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedSlice>;
    if (!parsed.projects?.length || !parsed.environments?.length) {
      return fallback;
    }
    const normalizedEnvs = parsed.environments.map((e) => normalizeEnvironment(e));
    // Ensure seeded dev env exists if upgrading from legacy 2-env demo state
    const hasWebPlatform = parsed.projects.some((p) => p.id === 'proj-web-platform');
    const hasDevEnv = normalizedEnvs.some(
      (e) => e.projectId === 'proj-web-platform' && e.tier === 'dev'
    );
    if (hasWebPlatform && !hasDevEnv) {
      const seedDev = DEMO_ENVIRONMENTS.find((e) => e.id === 'env-dev-east');
      if (seedDev) normalizedEnvs.push(structuredClone(seedDev));
    }

    const modules =
      parsed.modules && parsed.modules.length > 0
        ? parsed.modules
        : structuredClone(SEED_TERRAFORM_MODULES);

    return {
      ...fallback,
      ...parsed,
      environments: normalizedEnvs,
      modules,
      branches: parsed.branches?.length ? parsed.branches : fallback.branches,
      branchSnapshots: parsed.branchSnapshots ?? fallback.branchSnapshots,
      lastCommittedHashByBranch:
        parsed.lastCommittedHashByBranch ?? fallback.lastCommittedHashByBranch,
      currentBranch: parsed.currentBranch || 'main',
      workspaceRole: parsed.workspaceRole || 'Admin',
      gitMode: parsed.gitMode || 'local_demo',
    };
  } catch {
    return fallback;
  }
}

function persistState(state: StudioState): { ok: boolean; error?: string } {
  if (typeof window === 'undefined') return { ok: true };
  try {
    const slice: PersistedSlice = {
      projects: state.projects,
      environments: state.environments,
      modules: state.modules,
      activeProjectId: state.activeProjectId,
      activeEnvironmentId: state.activeEnvironmentId,
      activeProviderFilter: state.activeProviderFilter,
      theme: state.theme,
      activities: state.activities.slice(0, 30),
      workspaceRole: state.workspaceRole,
      gitMode: state.gitMode,
      currentBranch: state.currentBranch,
      branches: state.branches,
      branchSnapshots: state.branchSnapshots,
      lastCommittedHashByBranch: state.lastCommittedHashByBranch,
      connectedRepo: state.connectedRepo,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slice));
    return { ok: true };
  } catch (err) {
    const msg =
      err instanceof Error && err.message
        ? err.message
        : 'Storage write failed (quota exceeded or restricted).';
    return {
      ok: false,
      error: `Autosave failed: ${msg}. Changes remain in memory; export your project JSON to preserve work.`,
    };
  }
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function syncDependencyCounts(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode[] {
  const depCounts = new Map<string, number>();
  for (const e of edges) {
    if (e.data?.semantics === 'terraform_depends_on') {
      depCounts.set(e.target, (depCounts.get(e.target) ?? 0) + 1);
    }
  }

  const allIssues = validateInfrastructureGraph(nodes, edges);
  const errorsByNode = new Map<string, string[]>();
  for (const issue of allIssues) {
    if (issue.severity === 'error') {
      const list = errorsByNode.get(issue.nodeId) ?? [];
      list.push(issue.message);
      errorsByNode.set(issue.nodeId, list);
    }
  }

  let anyChanged = false;
  const nextNodes = nodes.map((n) => {
    if (n.data.kind !== 'resource') return n;
    const nextDepCount = depCounts.get(n.id) ?? 0;
    const nextErrors = errorsByNode.get(n.id) ?? [];
    if (
      n.data.dependencyCount === nextDepCount &&
      arraysEqual(n.data.validationErrors ?? [], nextErrors)
    ) {
      return n;
    }
    anyChanged = true;
    return {
      ...n,
      data: {
        ...n.data,
        dependencyCount: nextDepCount,
        validationErrors: nextErrors,
      },
    };
  });
  return anyChanged ? nextNodes : nodes;
}

const initial = loadPersistedState();
const initialLayout = loadLayoutPreferences();

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

export const useStudioStore = create<StudioState>((set, get) => {
  const flushSaveNow = (): { ok: boolean; error?: string; savedAt: string } => {
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    const now = new Date().toISOString();
    const res = persistState(get());
    if (res.ok) {
      set({ saveStatus: 'saved', saveError: null, lastSavedAt: now });
      return { ok: true, savedAt: now };
    }
    set({ saveStatus: 'error', saveError: res.error ?? 'Save failed' });
    return { ok: false, error: res.error, savedAt: '' };
  };

  const scheduleDebouncedSave = () => {
    if (typeof window === 'undefined') {
      persistState(get());
      return;
    }
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
    }
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      flushSaveNow();
    }, 450);
  };

  const syncLayoutPrefs = () => {
    const s = get();
    persistLayoutPreferences({
      sidebarMode: s.sidebarMode,
      paletteOpen: s.paletteOpen,
      inspectorOpen: s.inspectorOpen,
      hclDrawerOpen: s.hclDrawerOpen,
      panelSizes: s.panelSizes,
    });
  };

  const appendActivity = (
    activities: ActivityEntry[],
    activity?: Omit<ActivityEntry, 'id' | 'timestamp'>
  ) =>
    activity
      ? [
          {
            ...activity,
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: new Date().toISOString(),
          },
          ...activities,
        ].slice(0, 30)
      : activities;

  const commitEnv = (
    envId: string,
    updater: (env: Environment) => Environment,
    recordHistory = false,
    activity?: Omit<ActivityEntry, 'id' | 'timestamp'>
  ) => {
    set((state) => {
      const currentEnv = state.environments.find((e) => e.id === envId);
      if (!currentEnv) return state;

      const nextUndo = recordHistory
        ? [
            ...state.undoStack.slice(-39),
            {
              envId,
              nodes: currentEnv.nodes,
              edges: currentEnv.edges,
            },
          ]
        : state.undoStack;

      const updatedEnv = updater(currentEnv);
      updatedEnv.nodes = syncDependencyCounts(updatedEnv.nodes, updatedEnv.edges);
      updatedEnv.lastSavedAt = new Date().toISOString();

      const nextEnvs = state.environments.map((e) => (e.id === envId ? updatedEnv : e));

      return {
        ...state,
        environments: nextEnvs,
        undoStack: nextUndo,
        redoStack: recordHistory ? [] : state.redoStack,
        activities: appendActivity(state.activities, activity),
        saveStatus: 'unsaved',
        saveError: null,
      };
    });
    scheduleDebouncedSave();
  };

  const applyBranchSnapshot = (targetBranch: string) => {
    set((state) => {
      const existingSnap = state.branchSnapshots[targetBranch];
      const nextProjects = existingSnap
        ? structuredClone(existingSnap.projects)
        : state.projects;
      const nextEnvironments = existingSnap
        ? structuredClone(existingSnap.environments)
        : state.environments;
      const nextModules = existingSnap
        ? structuredClone(existingSnap.modules)
        : state.modules;

      // Preserve active environment if its slug or id exists on target branch
      const curEnv = state.environments.find((e) => e.id === state.activeEnvironmentId);
      const preservedEnv =
        nextEnvironments.find((e) => e.id === state.activeEnvironmentId) ??
        (curEnv ? nextEnvironments.find((e) => e.slug === curEnv.slug) : undefined) ??
        nextEnvironments.find((e) => e.mappedBranch === targetBranch) ??
        nextEnvironments[0];

      const preservedProject =
        nextProjects.find((p) => p.id === (preservedEnv?.projectId ?? state.activeProjectId)) ??
        nextProjects[0];

      const snapHash = computeWorkspaceContentHash(
        nextProjects,
        nextEnvironments,
        nextModules
      );

      const nextSnapshots = existingSnap
        ? state.branchSnapshots
        : {
            ...state.branchSnapshots,
            [targetBranch]: {
              branchName: targetBranch,
              commitSha:
                state.branches.find((b) => b.name === targetBranch)?.sha ??
                Math.random().toString(16).slice(2, 14),
              commitMessage: `Checked out branch ${targetBranch}`,
              committedAt: new Date().toISOString(),
              authorName: 'Workspace Architect',
              projects: structuredClone(nextProjects),
              environments: structuredClone(nextEnvironments),
              modules: structuredClone(nextModules),
            },
          };

      return {
        ...state,
        currentBranch: targetBranch,
        projects: nextProjects,
        environments: nextEnvironments,
        modules: nextModules,
        activeProjectId: preservedProject?.id ?? state.activeProjectId,
        activeEnvironmentId: preservedEnv?.id ?? state.activeEnvironmentId,
        branchSnapshots: nextSnapshots,
        lastCommittedHashByBranch: {
          ...state.lastCommittedHashByBranch,
          [targetBranch]: snapHash,
        },
        selectedNodeId: null,
        selectedEdgeId: null,
        undoStack: [],
        redoStack: [],
        pendingBranchSwitch: null,
        activities: appendActivity(state.activities, {
          actor: state.gitAuth.user?.login ?? 'Workspace',
          action: 'Switched Git branch (no Terraform applied)',
          target: targetBranch,
          category: 'git',
        }),
      };
    });
    flushSaveNow();
  };

  return {
    ...initial,
    activeSection: 'overview',
    lastOverviewSection: 'overview',
    selectedNodeId: null,
    selectedEdgeId: null,
    activeEdgeSemantics: 'architectural',
    searchQuery: '',
    clipboardNodes: [],
    undoStack: [],
    redoStack: [],

    sidebarMode: initialLayout.sidebarMode,
    paletteOpen: initialLayout.paletteOpen,
    inspectorOpen: initialLayout.inspectorOpen,
    hclDrawerOpen: initialLayout.hclDrawerOpen,
    designerFullscreen: false,
    preFullscreenPanels: null,
    panelSizes: initialLayout.panelSizes,

    saveStatus: 'saved',
    saveError: null,
    lastSavedAt:
      initial.environments.find((e) => e.id === initial.activeEnvironmentId)
        ?.lastSavedAt ?? null,
    sessionStatus: { status: 'local', message: null },

    gitAuth: { configured: false, connected: false, provider: 'github', user: null },
    repositories: [],
    gitLoading: false,
    gitError: null,
    pendingBranchSwitch: null,

    setActiveSection: (section) =>
      set((state) => ({
        activeSection: section,
        lastOverviewSection:
          section === 'designer' ? state.lastOverviewSection : section,
      })),

    switchWorkspace: (target) =>
      set((state) => {
        if (target === 'designer') {
          return { activeSection: 'designer' };
        }
        const nextSection =
          state.activeSection === 'designer'
            ? state.lastOverviewSection || 'overview'
            : 'overview';
        return {
          activeSection: nextSection,
          lastOverviewSection: nextSection,
          designerFullscreen: false,
        };
      }),

    setActiveProject: (projectId) => {
      set((state) => {
        const matchingEnvs = state.environments.filter((e) => e.projectId === projectId);
        const nextEnvId = matchingEnvs[0]?.id ?? state.activeEnvironmentId;
        return {
          ...state,
          activeProjectId: projectId,
          activeEnvironmentId: nextEnvId,
          selectedNodeId: null,
          selectedEdgeId: null,
          undoStack: [],
          redoStack: [],
          saveStatus: 'unsaved',
        };
      });
      flushSaveNow();
    },

    setActiveEnvironment: (envId) => {
      set((state) => {
        const env = state.environments.find((e) => e.id === envId);
        return {
          ...state,
          activeProjectId: env ? env.projectId : state.activeProjectId,
          activeEnvironmentId: envId,
          selectedNodeId: null,
          selectedEdgeId: null,
          undoStack: [],
          redoStack: [],
          saveStatus: 'unsaved',
        };
      });
      flushSaveNow();
    },

    setActiveProviderFilter: (provider) => {
      set((state) => ({ ...state, activeProviderFilter: provider }));
      flushSaveNow();
    },

    setTheme: (theme) => {
      set((state) => ({ ...state, theme }));
      flushSaveNow();
    },

    toggleTheme: () => {
      const next = get().theme === 'dark' ? 'light' : 'dark';
      get().setTheme(next);
    },

    setSearchQuery: (searchQuery) => set({ searchQuery }),
    setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId, selectedEdgeId: null }),
    setSelectedEdgeId: (selectedEdgeId) => set({ selectedEdgeId, selectedNodeId: null }),
    setActiveEdgeSemantics: (activeEdgeSemantics) => set({ activeEdgeSemantics }),
    setWorkspaceRole: (workspaceRole) => {
      set((state) => ({
        workspaceRole,
        activities: appendActivity(state.activities, {
          actor: 'RBAC',
          action: `Switched active workspace role to ${workspaceRole}`,
          target: 'Workspace Access',
          category: 'project',
        }),
      }));
      flushSaveNow();
    },

    setSidebarMode: (sidebarMode) => {
      set({ sidebarMode });
      syncLayoutPrefs();
    },

    toggleSidebar: () => {
      set((state) => ({
        sidebarMode: state.sidebarMode === 'collapsed' ? 'expanded' : 'collapsed',
      }));
      syncLayoutPrefs();
    },

    toggleCompactSidebar: () => {
      set((state) => ({
        sidebarMode: state.sidebarMode === 'compact' ? 'expanded' : 'compact',
      }));
      syncLayoutPrefs();
    },

    setPaletteOpen: (paletteOpen) => {
      set({ paletteOpen, designerFullscreen: false });
      syncLayoutPrefs();
    },

    setInspectorOpen: (inspectorOpen) => {
      set({ inspectorOpen, designerFullscreen: false });
      syncLayoutPrefs();
    },

    setHclDrawerOpen: (hclDrawerOpen) => {
      set({ hclDrawerOpen, designerFullscreen: false });
      syncLayoutPrefs();
    },

    toggleDesignerFullscreen: () => {
      set((state) => {
        if (!state.designerFullscreen) {
          return {
            designerFullscreen: true,
            preFullscreenPanels: {
              paletteOpen: state.paletteOpen,
              inspectorOpen: state.inspectorOpen,
              hclDrawerOpen: state.hclDrawerOpen,
            },
            paletteOpen: false,
            inspectorOpen: false,
            hclDrawerOpen: false,
          };
        }
        const prev = state.preFullscreenPanels ?? {
          paletteOpen: true,
          inspectorOpen: true,
          hclDrawerOpen: true,
        };
        return {
          designerFullscreen: false,
          preFullscreenPanels: null,
          paletteOpen: prev.paletteOpen,
          inspectorOpen: prev.inspectorOpen,
          hclDrawerOpen: prev.hclDrawerOpen,
        };
      });
      syncLayoutPrefs();
    },

    setPanelSize: (panel, size) => {
      set((state) => {
        const bounds: Record<keyof PanelSizes, [number, number]> = {
          paletteWidth: [196, 360],
          inspectorWidth: [260, 440],
          hclHeight: [140, 420],
        };
        const [min, max] = bounds[panel];
        return {
          panelSizes: {
            ...state.panelSizes,
            [panel]: clampNumber(size, min, max),
          },
        };
      });
      syncLayoutPrefs();
    },

    handleApiResponseStatus: (httpStatus) => {
      set({ sessionStatus: evaluateAuthResponseStatus(httpStatus) });
    },

    dismissSessionBanner: () => {
      set({ sessionStatus: { status: 'local', message: null } });
    },

    createProject: ({ name, description, primaryProvider, initialEnvName, region }) => {
      const projId = `proj-${Date.now()}`;
      const slug = sanitizeTerraformId(name, 'project').replace(/_/g, '-');
      const envId = `env-${Date.now()}`;
      const envSlug = sanitizeTerraformId(initialEnvName, 'dev').replace(/_/g, '-');

      const newProject: Project = {
        id: projId,
        name: name.trim(),
        slug,
        description: description.trim() || 'Custom cloud infrastructure workspace',
        primaryProvider,
        owner: 'Workspace Architect',
        createdAt: new Date().toISOString(),
        isDemo: false,
      };

      const newEnv = normalizeEnvironment({
        id: envId,
        projectId: projId,
        name: `${initialEnvName.trim()} (${region})`,
        slug: envSlug,
        provider: primaryProvider,
        region,
        terraformVersion: '1.9.8',
        stateBackendType: 'local_preview',
      });

      set((state) => {
        const nextState: StudioState = {
          ...state,
          projects: [newProject, ...state.projects],
          environments: [newEnv, ...state.environments],
          activeProjectId: projId,
          activeEnvironmentId: envId,
          selectedNodeId: null,
          undoStack: [],
          redoStack: [],
          activities: appendActivity(state.activities, {
            actor: 'Architect',
            action: 'Created project & initial environment',
            target: `${newProject.name} · ${envSlug}`,
            category: 'project',
          }),
        };
        persistState(nextState);
        return nextState;
      });
      return projId;
    },

    createEnvironment: ({
      projectId,
      name,
      region,
      terraformVersion,
      stateBackendType,
      tier,
      mappedBranch,
    }) => {
      const envId = `env-${Date.now()}`;
      const slug = sanitizeTerraformId(name, 'env').replace(/_/g, '-');
      const proj = get().projects.find((p) => p.id === projectId);

      const newEnv = normalizeEnvironment({
        id: envId,
        projectId,
        name: `${name.trim()} (${region})`,
        slug,
        tier,
        mappedBranch,
        provider: proj?.primaryProvider ?? 'aws',
        region,
        terraformVersion,
        stateBackendType,
      });

      set((state) => {
        const nextState: StudioState = {
          ...state,
          environments: [...state.environments, newEnv],
          activeProjectId: projectId,
          activeEnvironmentId: envId,
          selectedNodeId: null,
          undoStack: [],
          redoStack: [],
          activities: appendActivity(state.activities, {
            actor: 'Architect',
            action: 'Provisioned isolated environment workspace',
            target: `${proj?.name ?? 'Project'} · ${newEnv.name}`,
            category: 'project',
          }),
        };
        persistState(nextState);
        return nextState;
      });
      return envId;
    },

    updateEnvironmentSettings: (envId, patch) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          ...patch,
        }),
        false,
        {
          actor: 'Architect',
          action: 'Updated environment configuration',
          target: patch.name || patch.mappedBranch || envId,
          category: 'project',
        }
      );
    },

    updateEnvApprovalPolicy: (envId, patch) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          approvalPolicy: {
            ...env.approvalPolicy,
            ...patch,
          },
        }),
        false,
        {
          actor: get().workspaceRole,
          action: 'Updated environment approval & production safety policy',
          target: envId,
          category: 'project',
        }
      );
    },

    recordEnvGovernanceAction: (envId, action, summary) => {
      const { workspaceRole, currentBranch } = get();
      commitEnv(
        envId,
        (env) => {
          const entry: ExecutionAuditEntry = {
            id: `exec-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: workspaceRole,
            role: workspaceRole,
            action,
            environmentId: env.id,
            environmentTier: env.tier,
            branch: currentBranch,
            summary,
            approvedBy: action === 'approval_granted' ? [workspaceRole] : undefined,
          };
          return {
            ...env,
            executionHistory: [entry, ...(env.executionHistory ?? [])].slice(0, 25),
          };
        },
        false,
        {
          actor: workspaceRole,
          action: summary,
          target: envId,
          category: 'project',
        }
      );
    },

    setEnvironmentGraph: (envId, nodes, edges, recordHistory = false) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          nodes,
          edges,
        }),
        recordHistory
      );
    },

    addResourceNode: (resourceType, position) => {
      const def = getResourceDefinition(resourceType);
      const env = get().environments.find((e) => e.id === get().activeEnvironmentId);
      if (!def || !env) return null;

      const existingCount = env.nodes.filter(
        (n) => n.data.kind === 'resource' && n.data.resourceType === resourceType
      ).length;
      const suffix = existingCount + 1;
      const baseSlug = def.shortLabel.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const logicalName = `${baseSlug}_${suffix}`;
      const config = def.defaultConfig();
      if ('name' in config) config.name = `${baseSlug.replace(/_/g, '-')}-${suffix}`;
      if ('identifier' in config) config.identifier = `${baseSlug.replace(/_/g, '-')}-${suffix}`;
      if ('bucket_name' in config) {
        config.bucket_name = `${baseSlug.replace(/_/g, '-')}-bucket-${suffix}`;
      }

      const id = `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const pos = position ?? {
        x: 120 + (existingCount % 4) * 260,
        y: 110 + Math.floor(existingCount / 4) * 170,
      };

      const newNode: CanvasNode = {
        id,
        type: 'resourceNode',
        position: pos,
        data: {
          kind: 'resource',
          provider: def.provider,
          resourceType: def.type,
          logicalName,
          displayName: `${def.label} ${suffix}`,
          config,
          validationErrors: [],
          dependencyCount: 0,
        },
      };

      commitEnv(
        env.id,
        (e) => ({ ...e, nodes: [...e.nodes, newNode] }),
        true,
        {
          actor: 'Designer',
          action: `Added ${def.type}`,
          target: `${logicalName} (${env.slug})`,
          category: 'canvas',
        }
      );

      set({ selectedNodeId: id });
      return id;
    },

    addGroupNode: (title = 'Network / Tier Boundary') => {
      const envId = get().activeEnvironmentId;
      const id = `group-${Date.now()}`;
      const node: CanvasNode = {
        id,
        type: 'groupNode',
        position: { x: 60, y: 60 },
        style: { width: 460, height: 320 },
        data: {
          kind: 'group',
          title,
          subtitle: 'Logical architecture group',
          tone: 'slate',
        },
      };
      commitEnv(envId, (e) => ({ ...e, nodes: [node, ...e.nodes] }), true);
      set({ selectedNodeId: id });
      return id;
    },

    addAnnotationNode: (text = 'Document architecture assumptions or security notes here.') => {
      const envId = get().activeEnvironmentId;
      const id = `anno-${Date.now()}`;
      const node: CanvasNode = {
        id,
        type: 'annotationNode',
        position: { x: 120, y: 420 },
        data: {
          kind: 'annotation',
          text,
          updatedAt: 'Note',
        },
      };
      commitEnv(envId, (e) => ({ ...e, nodes: [...e.nodes, node] }), true);
      set({ selectedNodeId: id });
      return id;
    },

    updateNodeData: (nodeId, patch) => {
      const envId = get().activeEnvironmentId;
      commitEnv(
        envId,
        (env) => ({
          ...env,
          nodes: env.nodes.map((n) =>
            n.id === nodeId ? { ...n, data: { ...n.data, ...patch } as CanvasNode['data'] } : n
          ),
        }),
        true
      );
    },

    updateResourceConfig: (nodeId, config, logicalName, displayName) => {
      const envId = get().activeEnvironmentId;
      commitEnv(
        envId,
        (env) => {
          const target = env.nodes.find((n) => n.id === nodeId);
          const oldLogical =
            target?.data.kind === 'resource' ? target.data.logicalName : '';
          const nextLogical =
            logicalName && oldLogical
              ? sanitizeTerraformId(logicalName, oldLogical)
              : oldLogical;

          let nextNodes = env.nodes.map((n) => {
            if (n.id !== nodeId || n.data.kind !== 'resource') return n;
            return {
              ...n,
              data: {
                ...n.data,
                logicalName: nextLogical || n.data.logicalName,
                displayName: displayName ?? n.data.displayName,
                config,
              },
            };
          });

          if (oldLogical && nextLogical && oldLogical !== nextLogical) {
            nextNodes = propagateLogicalNameChange(
              nextNodes,
              nodeId,
              oldLogical,
              nextLogical
            );
          }

          return {
            ...env,
            nodes: nextNodes,
          };
        },
        true,
        {
          actor: 'Inspector',
          action: 'Updated resource properties',
          target: logicalName || nodeId,
          category: 'canvas',
        }
      );
    },

    deleteSelected: (nodeIds, edgeIds) => {
      if (nodeIds.length === 0 && edgeIds.length === 0) return;
      const envId = get().activeEnvironmentId;
      const nodeSet = new Set(nodeIds);
      const edgeSet = new Set(edgeIds);

      commitEnv(
        envId,
        (env) => ({
          ...env,
          nodes: env.nodes.filter((n) => !nodeSet.has(n.id)),
          edges: env.edges.filter(
            (e) => !edgeSet.has(e.id) && !nodeSet.has(e.source) && !nodeSet.has(e.target)
          ),
        }),
        true,
        {
          actor: 'Designer',
          action: `Removed ${nodeIds.length} node(s) and ${edgeIds.length} edge(s)`,
          target: envId,
          category: 'canvas',
        }
      );
      set({ selectedNodeId: null, selectedEdgeId: null });
    },

    copyNodes: (nodeIds) => {
      const env = get().environments.find((e) => e.id === get().activeEnvironmentId);
      if (!env) return;
      const idSet = new Set(nodeIds);
      const copied = env.nodes.filter((n) => idSet.has(n.id));
      set({ clipboardNodes: copied });
    },

    pasteNodes: () => {
      const { clipboardNodes, activeEnvironmentId } = get();
      if (clipboardNodes.length === 0) return;
      const newIds: string[] = [];
      commitEnv(
        activeEnvironmentId,
        (env) => {
          const clones: CanvasNode[] = clipboardNodes.map((n, idx) => {
            const newId = `node-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
            newIds.push(newId);
            if (n.data.kind === 'resource') {
              const nextLogical = `${n.data.logicalName}_copy`;
              return {
                ...n,
                id: newId,
                position: { x: n.position.x + 48, y: n.position.y + 48 },
                data: {
                  ...n.data,
                  logicalName: nextLogical,
                  displayName: `${n.data.displayName} (Copy)`,
                },
              };
            }
            return {
              ...n,
              id: newId,
              position: { x: n.position.x + 48, y: n.position.y + 48 },
            };
          });
          return { ...env, nodes: [...env.nodes, ...clones] };
        },
        true
      );
      if (newIds[0]) set({ selectedNodeId: newIds[0] });
    },

    autoLayoutActiveEnv: () => {
      const envId = get().activeEnvironmentId;
      commitEnv(
        envId,
        (env) => ({
          ...env,
          nodes: computeAutoLayout(env.nodes),
        }),
        true,
        {
          actor: 'Designer',
          action: 'Applied topological auto-layout',
          target: envId,
          category: 'canvas',
        }
      );
    },

    toggleEdgeSemantics: (edgeId) => {
      const envId = get().activeEnvironmentId;
      commitEnv(
        envId,
        (env) => ({
          ...env,
          edges: env.edges.map((e) => {
            if (e.id !== edgeId) return e;
            const nextSem: EdgeSemantics =
              e.data.semantics === 'terraform_depends_on'
                ? 'architectural'
                : 'terraform_depends_on';
            return {
              ...e,
              data: {
                semantics: nextSem,
                label: nextSem === 'terraform_depends_on' ? 'depends_on' : 'Visual link',
              },
            };
          }),
        }),
        true
      );
    },

    connectNodes: ({ source, target, sourceHandle, targetHandle }) => {
      const { activeEnvironmentId, activeEdgeSemantics, environments } = get();
      const env = environments.find((e) => e.id === activeEnvironmentId);
      if (!env) return { ok: false, error: 'No active environment.' };

      const srcNode = env.nodes.find((n) => n.id === source);
      const tgtNode = env.nodes.find((n) => n.id === target);
      const wiring = resolveEdgeConnectionWiring(srcNode, tgtNode, activeEdgeSemantics);
      if (!wiring.allowed) {
        return { ok: false, error: wiring.reason ?? 'Invalid connection.' };
      }

      const duplicateEdge = env.edges.some(
        (e) =>
          e.source === source &&
          e.target === target &&
          e.data.semantics === activeEdgeSemantics
      );
      if (duplicateEdge) {
        return { ok: false, error: 'These two nodes already share this connection type.' };
      }

      const newEdge: CanvasEdge = {
        id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source,
        target,
        sourceHandle,
        targetHandle,
        data: {
          semantics: activeEdgeSemantics,
          label: wiring.edgeLabel,
        },
      };

      commitEnv(
        activeEnvironmentId,
        (currentEnv) => {
          const updatedNodes =
            wiring.targetNodeId && wiring.patchConfig
              ? currentEnv.nodes.map((n) => {
                  if (n.id !== wiring.targetNodeId || n.data.kind !== 'resource') {
                    return n;
                  }
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      config: {
                        ...n.data.config,
                        ...wiring.patchConfig,
                      },
                    },
                  };
                })
              : currentEnv.nodes;

          return {
            ...currentEnv,
            nodes: updatedNodes,
            edges: [...currentEnv.edges, newEdge],
          };
        },
        true,
        {
          actor: 'Designer',
          action:
            wiring.targetNodeId && wiring.patchConfig
              ? `Connected & bound ${wiring.edgeLabel}`
              : `Added ${activeEdgeSemantics === 'terraform_depends_on' ? 'depends_on' : 'visual'} edge`,
          target: `${srcNode?.data.kind === 'resource' ? srcNode.data.logicalName : source} -> ${tgtNode?.data.kind === 'resource' ? tgtNode.data.logicalName : target}`,
          category: 'canvas',
        }
      );

      return { ok: true };
    },

    undo: () => {
      const { undoStack, activeEnvironmentId } = get();
      if (undoStack.length === 0) return;
      const last = undoStack[undoStack.length - 1];
      if (last.envId !== activeEnvironmentId) return;

      set((state) => {
        const currentEnv = state.environments.find((e) => e.id === activeEnvironmentId);
        if (!currentEnv) return state;
        const nextRedo = [
          ...state.redoStack,
          { envId: activeEnvironmentId, nodes: currentEnv.nodes, edges: currentEnv.edges },
        ];
        const nextEnvs = state.environments.map((e) =>
          e.id === activeEnvironmentId
            ? {
                ...e,
                nodes: syncDependencyCounts(last.nodes, last.edges),
                edges: last.edges,
                lastSavedAt: new Date().toISOString(),
              }
            : e
        );
        return {
          ...state,
          environments: nextEnvs,
          undoStack: state.undoStack.slice(0, -1),
          redoStack: nextRedo,
          saveStatus: 'unsaved',
          saveError: null,
        };
      });
      scheduleDebouncedSave();
    },

    redo: () => {
      const { redoStack, activeEnvironmentId } = get();
      if (redoStack.length === 0) return;
      const nextSnap = redoStack[redoStack.length - 1];
      if (nextSnap.envId !== activeEnvironmentId) return;

      set((state) => {
        const currentEnv = state.environments.find((e) => e.id === activeEnvironmentId);
        if (!currentEnv) return state;
        const nextUndo = [
          ...state.undoStack,
          { envId: activeEnvironmentId, nodes: currentEnv.nodes, edges: currentEnv.edges },
        ];
        const nextEnvs = state.environments.map((e) =>
          e.id === activeEnvironmentId
            ? {
                ...e,
                nodes: syncDependencyCounts(nextSnap.nodes, nextSnap.edges),
                edges: nextSnap.edges,
                lastSavedAt: new Date().toISOString(),
              }
            : e
        );
        return {
          ...state,
          environments: nextEnvs,
          undoStack: nextUndo,
          redoStack: state.redoStack.slice(0, -1),
          saveStatus: 'unsaved',
          saveError: null,
        };
      });
      scheduleDebouncedSave();
    },

    setManualHclOverride: (filePath, content, baselineGenerated) => {
      const envId = get().activeEnvironmentId;
      commitEnv(
        envId,
        (env) => {
          const existingBase = env.manualHclBaseGenerated?.[filePath];
          const nextBases = { ...(env.manualHclBaseGenerated ?? {}) };
          if (typeof existingBase !== 'string' && typeof baselineGenerated === 'string') {
            nextBases[filePath] = baselineGenerated;
          }
          return {
            ...env,
            manualHclOverrides: {
              ...env.manualHclOverrides,
              [filePath]: content,
            },
            manualHclBaseGenerated: nextBases,
          };
        },
        false,
        {
          actor: 'HCL Editor',
          action: 'Saved manual HCL edit override',
          target: filePath,
          category: 'code',
        }
      );
    },

    clearManualHclOverride: (filePath) => {
      const envId = get().activeEnvironmentId;
      commitEnv(
        envId,
        (env) => {
          const next = { ...env.manualHclOverrides };
          delete next[filePath];
          const nextBases = { ...(env.manualHclBaseGenerated ?? {}) };
          delete nextBases[filePath];
          return {
            ...env,
            manualHclOverrides: next,
            manualHclBaseGenerated: nextBases,
          };
        },
        false,
        {
          actor: 'HCL Editor',
          action: 'Reconciled manual override back to canvas HCL',
          target: filePath,
          category: 'code',
        }
      );
    },

    // ============================================================
    // Module Studio Actions (Mode A)
    // ============================================================

    createModule: ({ name, slug, category, description, provider = 'aws' }) => {
      const id = `mod-${Date.now()}`;
      const cleanSlug =
        (slug || name)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-|-$/g, '') || 'custom-module';
      const now = new Date().toISOString();

      const starterResource: ModuleResourceSpec | null =
        category === 'vpc'
          ? {
              id: `mr-${Date.now()}`,
              resourceType: 'aws_vpc',
              logicalName: 'main',
              displayName: 'Module VPC',
              config: { cidr_block: '${var.vpc_cidr}', enable_dns_support: true },
            }
          : category === 'ec2'
            ? {
                id: `mr-${Date.now()}`,
                resourceType: 'aws_instance',
                logicalName: 'app',
                displayName: 'Module EC2',
                config: {
                  ami: 'ami-0c55b159cbfafe1f0',
                  instance_type: '${var.instance_type}',
                  subnet_id: '${var.subnet_id}',
                },
              }
            : category === 's3'
              ? {
                  id: `mr-${Date.now()}`,
                  resourceType: 'aws_s3_bucket',
                  logicalName: 'this',
                  displayName: 'Module S3 Bucket',
                  config: { bucket: '${var.bucket_name}' },
                }
              : null;

      const starterVars: ModuleVariableDef[] =
        category === 'vpc'
          ? [
              {
                name: 'vpc_cidr',
                type: 'string',
                description: 'IPv4 CIDR block',
                required: true,
              },
            ]
          : category === 'ec2'
            ? [
                {
                  name: 'instance_type',
                  type: 'string',
                  description: 'EC2 instance class',
                  required: false,
                  defaultValue: 't3.micro',
                },
                {
                  name: 'subnet_id',
                  type: 'string',
                  description: 'Target subnet ID',
                  required: true,
                },
              ]
            : [];

      const starterOutputs: ModuleOutputDef[] =
        category === 'vpc'
          ? [
              {
                name: 'vpc_id',
                type: 'string',
                description: 'Created VPC ID',
                valueExpr: 'aws_vpc.main.id',
              },
            ]
          : category === 'ec2'
            ? [
                {
                  name: 'instance_id',
                  type: 'string',
                  description: 'EC2 instance ID',
                  valueExpr: 'aws_instance.app.id',
                },
              ]
            : [];

      const newMod: TerraformModule = {
        id,
        slug: cleanSlug,
        name: name.trim() || 'Custom Infrastructure Module',
        category,
        provider,
        description: description.trim() || 'Reusable Terraform module.',
        currentVersion: '1.0.0',
        archived: false,
        createdAt: now,
        updatedAt: now,
        resources: starterResource ? [starterResource] : [],
        variables: starterVars,
        outputs: starterOutputs,
        versions: [
          {
            version: '1.0.0',
            createdAt: now,
            changelog: 'Initial module blueprint',
            resources: starterResource ? [starterResource] : [],
            variables: structuredClone(starterVars),
            outputs: structuredClone(starterOutputs),
          },
        ],
      };

      set((state) => ({
        modules: [newMod, ...state.modules],
        saveStatus: 'unsaved',
        activities: appendActivity(state.activities, {
          actor: state.workspaceRole,
          action: 'Created reusable Terraform module',
          target: `modules/${cleanSlug} (v1.0.0)`,
          category: 'module',
        }),
      }));
      scheduleDebouncedSave();
      return id;
    },

    updateModule: (moduleId, patch) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? { ...m, ...patch, updatedAt: new Date().toISOString() }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    duplicateModule: (moduleId) => {
      const src = get().modules.find((m) => m.id === moduleId);
      if (!src) return null;
      const newId = `mod-${Date.now()}`;
      const now = new Date().toISOString();
      const copy: TerraformModule = {
        ...structuredClone(src),
        id: newId,
        slug: `${src.slug}-copy`,
        name: `${src.name} (Copy)`,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
      set((state) => ({
        modules: [copy, ...state.modules],
        saveStatus: 'unsaved',
        activities: appendActivity(state.activities, {
          actor: state.workspaceRole,
          action: 'Duplicated Terraform module',
          target: copy.slug,
          category: 'module',
        }),
      }));
      scheduleDebouncedSave();
      return newId;
    },

    archiveModule: (moduleId, archived) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId ? { ...m, archived, updatedAt: new Date().toISOString() } : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    deleteModule: (moduleId) => {
      set((state) => ({
        modules: state.modules.filter((m) => m.id !== moduleId),
        saveStatus: 'unsaved',
        activities: appendActivity(state.activities, {
          actor: state.workspaceRole,
          action: 'Deleted Terraform module',
          target: moduleId,
          category: 'module',
        }),
      }));
      scheduleDebouncedSave();
    },

    addModuleVariable: (moduleId, variable) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                variables: [...m.variables, variable],
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    updateModuleVariable: (moduleId, index, variable) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                variables: m.variables.map((v, idx) => (idx === index ? variable : v)),
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    removeModuleVariable: (moduleId, index) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                variables: m.variables.filter((_, idx) => idx !== index),
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    addModuleOutput: (moduleId, output) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                outputs: [...m.outputs, output],
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    updateModuleOutput: (moduleId, index, output) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                outputs: m.outputs.map((o, idx) => (idx === index ? output : o)),
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    removeModuleOutput: (moduleId, index) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                outputs: m.outputs.filter((_, idx) => idx !== index),
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    addModuleResource: (moduleId, resource) => {
      const newId = `mr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const normalizedConfig = normalizeModuleResourceConfig(
        resource.resourceType,
        resource.config,
        resource.logicalName
      );
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                resources: [
                  ...m.resources,
                  { ...resource, config: normalizedConfig, id: newId },
                ],
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
      return newId;
    },

    updateModuleResource: (moduleId, resourceId, patch) => {
      set((state) => ({
        modules: state.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const existing = m.resources.find((r) => r.id === resourceId);
          if (!existing) return m;

          const nextLogical =
            patch.logicalName !== undefined
              ? sanitizeTerraformId(patch.logicalName, existing.logicalName)
              : existing.logicalName;

          const nextResource: ModuleResourceSpec = {
            ...existing,
            ...patch,
            logicalName: nextLogical,
            config:
              patch.config !== undefined
                ? normalizeModuleResourceConfig(
                    existing.resourceType,
                    patch.config,
                    nextLogical
                  )
                : existing.config,
          };

          let updatedMod: TerraformModule = {
            ...m,
            resources: m.resources.map((r) =>
              r.id === resourceId ? nextResource : r
            ),
            updatedAt: new Date().toISOString(),
          };

          if (nextLogical !== existing.logicalName) {
            const propagated = propagateModuleResourceRename(
              updatedMod,
              resourceId,
              existing.logicalName,
              nextLogical
            );
            updatedMod = {
              ...updatedMod,
              resources: propagated.resources,
              outputs: propagated.outputs,
            };
          }

          return updatedMod;
        }),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    removeModuleResource: (moduleId, resourceId) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                resources: m.resources.filter((r) => r.id !== resourceId),
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    publishModuleVersion: (moduleId, version, changelog) => {
      const trimmed = version.trim();
      if (!trimmed) return;
      const now = new Date().toISOString();
      set((state) => ({
        modules: state.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const snap = {
            version: trimmed,
            createdAt: now,
            changelog: changelog.trim() || `Published v${trimmed}`,
            variables: structuredClone(m.variables),
            outputs: structuredClone(m.outputs),
            resources: structuredClone(m.resources),
          };
          return {
            ...m,
            currentVersion: trimmed,
            updatedAt: now,
            versions: [snap, ...m.versions.filter((v) => v.version !== trimmed)],
          };
        }),
        saveStatus: 'unsaved',
        activities: appendActivity(state.activities, {
          actor: state.workspaceRole,
          action: `Published module release v${trimmed}`,
          target: moduleId,
          category: 'module',
        }),
      }));
      scheduleDebouncedSave();
    },

    createOrSelectComponentModule: (built) => {
      const existing = get().modules.find(
        (m) => !m.archived && m.slug === built.slug && m.isComponentModule
      );
      if (existing) {
        return existing.id;
      }
      const id = `mod-comp-${built.slug}-${Date.now()}`;
      const now = new Date().toISOString();
      const newMod: TerraformModule = {
        id,
        slug: built.slug,
        name: built.name,
        category: built.category,
        provider: 'aws',
        description: built.description,
        currentVersion: '1.0.0',
        archived: false,
        createdAt: now,
        updatedAt: now,
        isComponentModule: true,
        componentTemplateId: built.templateId,
        networkMode: built.networkMode,
        resources: structuredClone(built.resources),
        variables: structuredClone(built.variables),
        outputs: structuredClone(built.outputs),
        auxiliaryFiles: structuredClone(built.auxiliaryFiles),
        manualHclOverrides: {},
        manualHclBaseGenerated: {},
        versions: [
          {
            version: '1.0.0',
            createdAt: now,
            changelog: `Created ${built.name} component module`,
            resources: structuredClone(built.resources),
            variables: structuredClone(built.variables),
            outputs: structuredClone(built.outputs),
          },
        ],
      };

      set((state) => ({
        modules: [newMod, ...state.modules],
        saveStatus: 'unsaved',
        activities: appendActivity(state.activities, {
          actor: state.workspaceRole,
          action: `Added component module (${built.resources.length} resources)`,
          target: `modules/${built.slug}`,
          category: 'module',
        }),
      }));
      scheduleDebouncedSave();
      return id;
    },

    applyComponentTemplateToModule: (moduleId, built, mode = 'replace') => {
      set((state) => ({
        modules: state.modules.map((m) => {
          if (m.id !== moduleId) return m;
          if (mode === 'replace') {
            return {
              ...m,
              isComponentModule: true,
              componentTemplateId: built.templateId,
              networkMode: built.networkMode,
              resources: structuredClone(built.resources),
              variables: structuredClone(built.variables),
              outputs: structuredClone(built.outputs),
              auxiliaryFiles: structuredClone(built.auxiliaryFiles),
              updatedAt: new Date().toISOString(),
            };
          }
          // Merge mode: preserve existing resources and add missing ones
          const existingKeys = new Set(
            m.resources.map((r) => `${r.resourceType}.${r.logicalName}`)
          );
          const mergedResources = [...m.resources];
          for (const res of built.resources) {
            const key = `${res.resourceType}.${res.logicalName}`;
            if (!existingKeys.has(key)) {
              mergedResources.push(structuredClone(res));
              existingKeys.add(key);
            }
          }
          const existingVars = new Set(m.variables.map((v) => v.name));
          const mergedVars = [...m.variables];
          for (const v of built.variables) {
            if (!existingVars.has(v.name)) mergedVars.push(structuredClone(v));
          }
          const existingOuts = new Set(m.outputs.map((o) => o.name));
          const mergedOuts = [...m.outputs];
          for (const o of built.outputs) {
            if (!existingOuts.has(o.name)) mergedOuts.push(structuredClone(o));
          }
          return {
            ...m,
            isComponentModule: true,
            componentTemplateId: built.templateId,
            networkMode: built.networkMode,
            resources: mergedResources,
            variables: mergedVars,
            outputs: mergedOuts,
            auxiliaryFiles: {
              ...(m.auxiliaryFiles ?? {}),
              ...structuredClone(built.auxiliaryFiles),
            },
            updatedAt: new Date().toISOString(),
          };
        }),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    setModuleNetworkMode: (moduleId, mode) => {
      set((state) => ({
        modules: state.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const patched = applyComponentNetworkMode(m, mode);
          return {
            ...m,
            ...patched,
            updatedAt: new Date().toISOString(),
          };
        }),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    updateModuleAuxiliaryFile: (moduleId, fileName, content) => {
      set((state) => ({
        modules: state.modules.map((m) =>
          m.id === moduleId
            ? {
                ...m,
                auxiliaryFiles: {
                  ...(m.auxiliaryFiles ?? {}),
                  [fileName]: content,
                },
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    setModuleManualHclOverride: (moduleId, filePath, content, baselineGenerated) => {
      set((state) => ({
        modules: state.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const nextBase = { ...(m.manualHclBaseGenerated ?? {}) };
          if (baselineGenerated !== undefined && nextBase[filePath] === undefined) {
            nextBase[filePath] = baselineGenerated;
          }
          return {
            ...m,
            manualHclOverrides: {
              ...(m.manualHclOverrides ?? {}),
              [filePath]: content,
            },
            manualHclBaseGenerated: nextBase,
            updatedAt: new Date().toISOString(),
          };
        }),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    clearModuleManualHclOverride: (moduleId, filePath) => {
      set((state) => ({
        modules: state.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const nextOverrides = { ...(m.manualHclOverrides ?? {}) };
          const nextBase = { ...(m.manualHclBaseGenerated ?? {}) };
          delete nextOverrides[filePath];
          delete nextBase[filePath];
          return {
            ...m,
            manualHclOverrides: nextOverrides,
            manualHclBaseGenerated: nextBase,
            updatedAt: new Date().toISOString(),
          };
        }),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    convertResourceFieldToVariable: (moduleId, resourceId, fieldName, varDef) => {
      set((state) => ({
        modules: state.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const cleanName = sanitizeTerraformId(varDef.name, 'input');
          const hasVar = m.variables.some((v) => v.name === cleanName);
          const nextVars = hasVar
            ? m.variables
            : [...m.variables, { ...varDef, name: cleanName }];
          const nextResources = m.resources.map((r) =>
            r.id === resourceId
              ? {
                  ...r,
                  config: {
                    ...r.config,
                    [fieldName]: `var.${cleanName}`,
                  },
                }
              : r
          );
          return {
            ...m,
            variables: nextVars,
            resources: nextResources,
            updatedAt: new Date().toISOString(),
          };
        }),
        saveStatus: 'unsaved',
      }));
      scheduleDebouncedSave();
    },

    // ============================================================
    // Environment Composer Actions (Mode B)
    // ============================================================

    addModuleInstanceToEnv: (envId, moduleId, callName, displayName) => {
      const mod = get().modules.find((m) => m.id === moduleId);
      const env = get().environments.find((e) => e.id === envId);
      if (!mod || !env) {
        return { ok: false, error: 'Target module or environment not found.' };
      }
      const cleanCall = sanitizeTerraformId(callName, mod.slug);
      if (env.moduleInstances.some((i) => i.callName === cleanCall)) {
        return {
          ok: false,
          error: `Module call "${cleanCall}" already exists in ${env.slug}. Choose a unique name.`,
        };
      }

      const defaults: Record<string, unknown> = {};
      for (const v of mod.variables) {
        if (v.name === 'environment') {
          defaults.environment = env.slug;
        } else if (!v.required && v.defaultValue !== undefined) {
          defaults[v.name] = structuredClone(v.defaultValue);
        }
      }

      const instId = `mi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      commitEnv(
        envId,
        (current) => ({
          ...current,
          moduleInstances: [
            ...current.moduleInstances,
            {
              id: instId,
              moduleId: mod.id,
              moduleSlug: mod.slug,
              moduleVersion: mod.currentVersion,
              callName: cleanCall,
              displayName: displayName?.trim() || `${mod.name} (${cleanCall})`,
              inputValues: defaults,
              inputConnections: {},
            },
          ],
        }),
        false,
        {
          actor: get().workspaceRole,
          action: `Added module.${cleanCall} (modules/${mod.slug})`,
          target: `${env.name}`,
          category: 'module',
        }
      );

      return { ok: true, id: instId };
    },

    updateModuleInstanceInput: (envId, instanceId, varName, value) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          moduleInstances: env.moduleInstances.map((inst) => {
            if (inst.id !== instanceId) return inst;
            const nextConnections = { ...inst.inputConnections };
            delete nextConnections[varName];
            return {
              ...inst,
              inputValues: {
                ...inst.inputValues,
                [varName]: value,
              },
              inputConnections: nextConnections,
            };
          }),
        }),
        false
      );
    },

    updateModuleInstanceVersion: (envId, instanceId, version) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          moduleInstances: env.moduleInstances.map((inst) =>
            inst.id === instanceId ? { ...inst, moduleVersion: version } : inst
          ),
        }),
        false
      );
    },

    connectModuleOutputToInput: (envId, targetInstanceId, targetVarName, connection) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          moduleInstances: env.moduleInstances.map((inst) => {
            if (inst.id !== targetInstanceId) return inst;
            return {
              ...inst,
              inputConnections: {
                ...inst.inputConnections,
                [targetVarName]: connection,
              },
            };
          }),
        }),
        false,
        {
          actor: get().workspaceRole,
          action: `Wired ${connection.expression} -> ${targetVarName}`,
          target: envId,
          category: 'module',
        }
      );
    },

    disconnectModuleInput: (envId, targetInstanceId, targetVarName) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          moduleInstances: env.moduleInstances.map((inst) => {
            if (inst.id !== targetInstanceId) return inst;
            const next = { ...inst.inputConnections };
            delete next[targetVarName];
            return { ...inst, inputConnections: next };
          }),
        }),
        false
      );
    },

    removeModuleInstanceFromEnv: (envId, instanceId) => {
      commitEnv(
        envId,
        (env) => ({
          ...env,
          moduleInstances: env.moduleInstances
            .filter((i) => i.id !== instanceId)
            .map((inst) => {
              const cleanedConns: Record<string, ModuleOutputConnection> = {};
              for (const [k, conn] of Object.entries(inst.inputConnections ?? {})) {
                if (conn.sourceInstanceId !== instanceId) {
                  cleanedConns[k] = conn;
                }
              }
              return { ...inst, inputConnections: cleanedConns };
            }),
        }),
        false,
        {
          actor: get().workspaceRole,
          action: 'Removed module instance from environment',
          target: envId,
          category: 'module',
        }
      );
    },

    // ============================================================
    // Git & Safe Branch Switching + Real GitHub OAuth
    // ============================================================

    hasUncommittedChanges: () => {
      const s = get();
      const baseHash = s.lastCommittedHashByBranch[s.currentBranch];
      if (!baseHash) return false;
      const curHash = computeWorkspaceContentHash(s.projects, s.environments, s.modules);
      return curHash !== baseHash;
    },

    checkGitAuthStatus: async () => {
      try {
        const res = await fetch('/api/auth/status', { credentials: 'include' });
        if (!res.ok) return;
        const data = (await res.json()) as GitAuthState;
        set((state) => ({
          gitAuth: data,
          gitMode: data.connected ? 'github_connected' : 'local_demo',
          branches: data.connected ? state.branches : createInitialDemoBranches(),
          gitError: null,
        }));
        if (data.connected) {
          await get().fetchGithubRepos();
        }
      } catch {
        // Keep current local_demo mode cleanly when backend auth route unavailable
      }
    },

    disconnectGitHub: async () => {
      try {
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      } catch {
        // Ignore network errors during logout cleanup
      }
      set({
        gitAuth: { configured: get().gitAuth.configured, connected: false, provider: 'github', user: null },
        gitMode: 'local_demo',
        connectedRepo: null,
        repositories: [],
        branches: createInitialDemoBranches(),
        gitError: null,
      });
      flushSaveNow();
    },

    fetchGithubRepos: async () => {
      set({ gitLoading: true, gitError: null });
      try {
        const res = await fetch('/api/git/repos', { credentials: 'include' });
        if (res.status === 401) {
          set({
            gitLoading: false,
            gitMode: 'local_demo',
            gitAuth: { ...get().gitAuth, connected: false, user: null },
            gitError: 'GitHub session expired or not signed in.',
          });
          return;
        }
        const data = (await res.json()) as {
          repositories?: GitRepositoryInfo[];
          error?: string;
        };
        if (!res.ok) {
          set({ gitLoading: false, gitError: data.error || 'Failed to load repositories.' });
          return;
        }
        const repos = data.repositories ?? [];
        const existingRepo = get().connectedRepo;
        const chosen =
          (existingRepo && repos.find((r) => r.fullName === existingRepo.fullName)) ??
          repos[0] ??
          null;
        set({ repositories: repos, connectedRepo: chosen, gitLoading: false });
        if (chosen) {
          await get().refreshBranches();
        }
      } catch {
        set({ gitLoading: false, gitError: 'Network error loading GitHub repositories.' });
      }
    },

    selectGithubRepo: async (repo) => {
      set({ connectedRepo: repo, gitError: null });
      flushSaveNow();
      await get().refreshBranches();
    },

    refreshBranches: async () => {
      const { gitMode, connectedRepo } = get();
      if (gitMode !== 'github_connected' || !connectedRepo) {
        set({ gitError: null });
        return;
      }
      const [owner, repo] = connectedRepo.fullName.split('/');
      if (!owner || !repo) return;

      set({ gitLoading: true, gitError: null });
      try {
        const res = await fetch(
          `/api/git/branches?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
          { credentials: 'include' }
        );
        const data = (await res.json()) as { branches?: GitBranchInfo[]; error?: string };
        if (!res.ok) {
          set({
            gitLoading: false,
            gitError: data.error || `Failed to load branches (HTTP ${res.status}).`,
          });
          return;
        }
        const list = data.branches ?? [];
        set((state) => ({
          branches: list.length > 0 ? list : state.branches,
          gitLoading: false,
          gitError: null,
        }));
      } catch {
        set({ gitLoading: false, gitError: 'Failed to reach GitHub branches API.' });
      }
    },

    createBranch: async (branchName, fromBranch) => {
      const check = validateBranchName(branchName);
      if (!check.valid) {
        return { ok: false, error: check.reason };
      }
      const cleanName = branchName.trim();
      const { branches, currentBranch, gitMode, connectedRepo, projects, environments, modules } =
        get();

      if (branches.some((b) => b.name === cleanName)) {
        return { ok: false, error: `Branch "${cleanName}" already exists.` };
      }

      const baseBranchName = fromBranch || currentBranch;
      const baseBranch = branches.find((b) => b.name === baseBranchName) ?? branches[0];

      if (gitMode === 'github_connected' && connectedRepo) {
        const [owner, repo] = connectedRepo.fullName.split('/');
        set({ gitLoading: true, gitError: null });
        try {
          const res = await fetch('/api/git/branches', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              owner,
              repo,
              branchName: cleanName,
              fromSha: baseBranch?.sha,
            }),
          });
          const data = (await res.json()) as { error?: string; sha?: string };
          if (!res.ok) {
            const msg = data.error || 'Failed to create branch on GitHub.';
            set({ gitLoading: false, gitError: msg });
            return { ok: false, error: msg };
          }
          set({ gitLoading: false });
          await get().refreshBranches();
        } catch {
          const msg = 'Network error creating branch on GitHub.';
          set({ gitLoading: false, gitError: msg });
          return { ok: false, error: msg };
        }
      }

      const newSha = baseBranch?.sha ?? Math.random().toString(16).slice(2, 14);
      const newBranchInfo: GitBranchInfo = {
        name: cleanName,
        sha: newSha,
        shortSha: newSha.slice(0, 7),
        protected: false,
        commitMessage: `chore(branch): branched ${cleanName} from ${baseBranchName}`,
        authorName: get().gitAuth.user?.login ?? 'Workspace Architect',
        authorDate: new Date().toISOString(),
        aheadBy: 0,
        behindBy: 0,
      };

      const snapHash = computeWorkspaceContentHash(projects, environments, modules);
      set((state) => ({
        branches: [newBranchInfo, ...state.branches.filter((b) => b.name !== cleanName)],
        branchSnapshots: {
          ...state.branchSnapshots,
          [cleanName]: {
            branchName: cleanName,
            commitSha: newSha,
            commitMessage: newBranchInfo.commitMessage,
            committedAt: newBranchInfo.authorDate,
            authorName: newBranchInfo.authorName,
            projects: structuredClone(projects),
            environments: structuredClone(environments),
            modules: structuredClone(modules),
          },
        },
        lastCommittedHashByBranch: {
          ...state.lastCommittedHashByBranch,
          [cleanName]: snapHash,
        },
        currentBranch: cleanName,
        activities: appendActivity(state.activities, {
          actor: newBranchInfo.authorName,
          action: `Created & checked out branch ${cleanName}`,
          target: `from ${baseBranchName}`,
          category: 'git',
        }),
      }));
      flushSaveNow();
      return { ok: true };
    },

    requestBranchSwitch: (targetBranch) => {
      if (targetBranch === get().currentBranch) {
        return { switched: true, needsConfirm: false };
      }
      if (get().hasUncommittedChanges()) {
        set({
          pendingBranchSwitch: {
            targetBranch,
            reason:
              'You have uncommitted canvas, environment, or module edits on the current branch.',
          },
        });
        return { switched: false, needsConfirm: true };
      }
      applyBranchSnapshot(targetBranch);
      return { switched: true, needsConfirm: false };
    },

    commitChangesToBranch: (commitMessage) => {
      const { currentBranch, projects, environments, modules, branches, gitAuth } = get();
      const sha = Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-6);
      const now = new Date().toISOString();
      const msg = commitMessage.trim() || `chore(${currentBranch}): update Terraform infrastructure`;
      const hash = computeWorkspaceContentHash(projects, environments, modules);
      const actor = gitAuth.user?.login ?? 'Workspace Architect';

      set((state) => ({
        branches: branches.map((b) =>
          b.name === currentBranch
            ? {
                ...b,
                sha,
                shortSha: sha.slice(0, 7),
                commitMessage: msg,
                authorName: actor,
                authorDate: now,
              }
            : b
        ),
        branchSnapshots: {
          ...state.branchSnapshots,
          [currentBranch]: {
            branchName: currentBranch,
            commitSha: sha,
            commitMessage: msg,
            committedAt: now,
            authorName: actor,
            projects: structuredClone(projects),
            environments: structuredClone(environments),
            modules: structuredClone(modules),
          },
        },
        lastCommittedHashByBranch: {
          ...state.lastCommittedHashByBranch,
          [currentBranch]: hash,
        },
        activities: appendActivity(state.activities, {
          actor,
          action: `Committed snapshot: "${msg}"`,
          target: `${currentBranch} (${sha.slice(0, 7)})`,
          category: 'git',
        }),
      }));
      flushSaveNow();
    },

    confirmBranchSwitchSave: (commitMessage) => {
      const pending = get().pendingBranchSwitch;
      if (!pending) return;
      get().commitChangesToBranch(commitMessage);
      applyBranchSnapshot(pending.targetBranch);
    },

    confirmBranchSwitchDiscard: () => {
      const pending = get().pendingBranchSwitch;
      if (!pending) return;
      applyBranchSnapshot(pending.targetBranch);
    },

    cancelBranchSwitch: () => {
      set({ pendingBranchSwitch: null });
    },

    saveWorkspaceSnapshot: () => {
      const now = new Date().toISOString();
      const envId = get().activeEnvironmentId;
      set((state) => {
        const nextEnvs = state.environments.map((e) =>
          e.id === envId ? { ...e, lastSavedAt: now } : e
        );
        return {
          ...state,
          environments: nextEnvs,
          activities: appendActivity(state.activities, {
            actor: 'Workspace',
            action: 'Saved project & canvas snapshot',
            target:
              nextEnvs.find((e) => e.id === envId)?.name ?? 'Active Environment',
            category: 'project',
          }),
        };
      });
      const res = flushSaveNow();
      return res.ok ? res.savedAt : '';
    },

    reloadSavedWorkspace: () => {
      if (typeof window === 'undefined') {
        return { ok: false, message: 'Browser storage unavailable.' };
      }
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return {
          ok: false,
          message: 'No saved workspace snapshot found in browser storage.',
        };
      }
      try {
        const parsed = JSON.parse(raw) as Partial<PersistedSlice>;
        if (!parsed.projects?.length || !parsed.environments?.length) {
          return { ok: false, message: 'Saved workspace data is empty or invalid.' };
        }
        set((state) => ({
          ...state,
          projects: parsed.projects!,
          environments: parsed.environments!.map((e) => normalizeEnvironment(e)),
          modules: parsed.modules ?? state.modules,
          activeProjectId: parsed.activeProjectId ?? parsed.projects![0].id,
          activeEnvironmentId: parsed.activeEnvironmentId ?? parsed.environments![0].id,
          activeProviderFilter: parsed.activeProviderFilter ?? state.activeProviderFilter,
          theme: parsed.theme ?? state.theme,
          selectedNodeId: null,
          selectedEdgeId: null,
          undoStack: [],
          redoStack: [],
          activities: appendActivity(parsed.activities ?? state.activities, {
            actor: 'Workspace',
            action: 'Reloaded saved workspace from storage',
            target: parsed.activeProjectId ?? 'Workspace',
            category: 'project',
          }),
        }));
        return { ok: true, message: 'Reloaded saved workspace state.' };
      } catch {
        return { ok: false, message: 'Failed to parse saved workspace snapshot.' };
      }
    },

    importProjectBundle: (jsonText) => {
      try {
        const parsed = JSON.parse(jsonText) as {
          project?: Project;
          environments?: Environment[];
        };
        if (
          !parsed.project ||
          !parsed.project.name ||
          !Array.isArray(parsed.environments) ||
          parsed.environments.length === 0
        ) {
          return {
            ok: false,
            message: 'Invalid project file. Expected { project, environments[] }.',
          };
        }

        const newProjId = `proj-${Date.now()}`;
        const importedProject: Project = {
          ...parsed.project,
          id: newProjId,
          isDemo: false,
          createdAt: new Date().toISOString(),
        };
        const importedEnvs: Environment[] = parsed.environments.map((env, idx) =>
          normalizeEnvironment({
            ...env,
            id: `env-${Date.now()}-${idx}`,
            projectId: newProjId,
            isDemo: false,
            nodes: syncDependencyCounts(env.nodes ?? [], env.edges ?? []),
            edges: env.edges ?? [],
            manualHclOverrides: env.manualHclOverrides ?? {},
            lastSavedAt: new Date().toISOString(),
          })
        );

        set((state) => {
          const nextState: StudioState = {
            ...state,
            projects: [importedProject, ...state.projects],
            environments: [...importedEnvs, ...state.environments],
            activeProjectId: newProjId,
            activeEnvironmentId: importedEnvs[0].id,
            selectedNodeId: null,
            selectedEdgeId: null,
            undoStack: [],
            redoStack: [],
            activities: appendActivity(state.activities, {
              actor: 'Workspace',
              action: 'Imported project bundle',
              target: importedProject.name,
              category: 'project',
            }),
          };
          persistState(nextState);
          return nextState;
        });

        return {
          ok: true,
          message: `Imported "${importedProject.name}" (${importedEnvs.length} environment(s)).`,
        };
      } catch {
        return { ok: false, message: 'Could not parse JSON project file.' };
      }
    },

    resetDemoWorkspace: () => {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      const fresh = buildDefaultPersistedState();
      set((state) => ({
        ...state,
        ...fresh,
        selectedNodeId: null,
        selectedEdgeId: null,
        undoStack: [],
        redoStack: [],
        pendingBranchSwitch: null,
      }));
    },
  };
});
