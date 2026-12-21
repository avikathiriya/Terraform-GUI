import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  ChevronDown,
  Clock,
  FolderGit2,
  GitBranch,
  GitCommit,
  Layers,
  LayoutDashboard,
  Lock,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sun,
  Unlink,
  User,
} from 'lucide-react';
import { checkBranchMappingWarning } from '../../core/git-manager';
import { generateTerraformProject } from '../../core/hcl-generator';
import type { CloudProvider, EnvTier, WorkspaceRole } from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';
import { CloudProviderBadgeIcon } from '../icons/CloudIcons';

const TIER_DOT_CLASS: Record<EnvTier, string> = {
  dev: 'bg-emerald-500',
  staging: 'bg-amber-500',
  production: 'bg-red-500',
  custom: 'bg-indigo-500',
};

const WORKSPACE_ROLES: WorkspaceRole[] = ['Viewer', 'Designer', 'Operator', 'Approver', 'Admin'];

export function TopBar({ onOpenMobileMenu }: { onOpenMobileMenu: () => void }) {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const activeProviderFilter = useStudioStore((s) => s.activeProviderFilter);
  const activeSection = useStudioStore((s) => s.activeSection);
  const sidebarMode = useStudioStore((s) => s.sidebarMode);
  const designerFullscreen = useStudioStore((s) => s.designerFullscreen);
  const theme = useStudioStore((s) => s.theme);
  const searchQuery = useStudioStore((s) => s.searchQuery);
  const saveStatus = useStudioStore((s) => s.saveStatus);
  const saveError = useStudioStore((s) => s.saveError);
  const workspaceRole = useStudioStore((s) => s.workspaceRole);

  const gitMode = useStudioStore((s) => s.gitMode);
  const gitAuth = useStudioStore((s) => s.gitAuth);
  const connectedRepo = useStudioStore((s) => s.connectedRepo);
  const repositories = useStudioStore((s) => s.repositories);
  const branches = useStudioStore((s) => s.branches);
  const currentBranch = useStudioStore((s) => s.currentBranch);
  const gitLoading = useStudioStore((s) => s.gitLoading);
  const gitError = useStudioStore((s) => s.gitError);

  const setActiveProject = useStudioStore((s) => s.setActiveProject);
  const setActiveEnvironment = useStudioStore((s) => s.setActiveEnvironment);
  const setActiveProviderFilter = useStudioStore((s) => s.setActiveProviderFilter);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const setSearchQuery = useStudioStore((s) => s.setSearchQuery);
  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const switchWorkspace = useStudioStore((s) => s.switchWorkspace);
  const toggleSidebar = useStudioStore((s) => s.toggleSidebar);
  const setSelectedNodeId = useStudioStore((s) => s.setSelectedNodeId);
  const setWorkspaceRole = useStudioStore((s) => s.setWorkspaceRole);
  const saveWorkspaceSnapshot = useStudioStore((s) => s.saveWorkspaceSnapshot);
  const resetDemoWorkspace = useStudioStore((s) => s.resetDemoWorkspace);

  const hasUncommittedChanges = useStudioStore((s) => s.hasUncommittedChanges);
  const checkGitAuthStatus = useStudioStore((s) => s.checkGitAuthStatus);
  const disconnectGitHub = useStudioStore((s) => s.disconnectGitHub);
  const selectGithubRepo = useStudioStore((s) => s.selectGithubRepo);
  const refreshBranches = useStudioStore((s) => s.refreshBranches);
  const createBranch = useStudioStore((s) => s.createBranch);
  const requestBranchSwitch = useStudioStore((s) => s.requestBranchSwitch);

  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [branchSearch, setBranchSearch] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [branchActionError, setBranchActionError] = useState<string | null>(null);
  const [oauthFeedback, setOauthFeedback] = useState<string | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const branchMenuRef = useRef<HTMLDivElement>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const projectEnvs = environments.filter((e) => e.projectId === activeProject?.id);
  const activeEnv =
    environments.find((e) => e.id === activeEnvironmentId) ?? projectEnvs[0];

  const generation = useMemo(() => {
    if (!activeProject || !activeEnv) return null;
    return generateTerraformProject(activeProject, activeEnv);
  }, [activeProject, activeEnv]);

  const overrideCount = activeEnv ? Object.keys(activeEnv.manualHclOverrides).length : 0;
  const issueCount = generation?.issues.length ?? 0;
  const isDesignerActive = activeSection === 'designer';
  const sidebarHiddenOnDesktop = sidebarMode === 'collapsed' || designerFullscreen;

  const isDirtyGit = hasUncommittedChanges();
  const mapping = checkBranchMappingWarning(activeEnv, currentBranch);
  const activeBranchInfo = branches.find((b) => b.name === currentBranch) ?? branches[0];

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.commitMessage.toLowerCase().includes(q) ||
        b.shortSha.toLowerCase().includes(q)
    );
  }, [branches, branchSearch]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !activeEnv) return [];
    return activeEnv.nodes
      .filter((n) => n.data.kind === 'resource')
      .filter((n) => {
        if (n.data.kind !== 'resource') return false;
        return (
          n.data.displayName.toLowerCase().includes(q) ||
          n.data.logicalName.toLowerCase().includes(q) ||
          n.data.resourceType.toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [searchQuery, activeEnv]);

  // Check backend OAuth connection on mount
  useEffect(() => {
    void checkGitAuthStatus();
  }, [checkGitAuthStatus]);

  // Close branch menu when clicking outside
  useEffect(() => {
    if (!branchMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (branchMenuRef.current && !branchMenuRef.current.contains(e.target as Node)) {
        setBranchMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [branchMenuOpen]);

  // Listen for OAuth popup completion postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as { type?: string; error?: string } | null;
      if (!payload) return;
      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        setOauthFeedback(null);
        void checkGitAuthStatus();
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        setOauthFeedback(payload.error || 'GitHub authorization did not complete.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [checkGitAuthStatus]);

  const handleConnectGitHub = async () => {
    setOauthFeedback(null);
    if (!gitAuth.configured) {
      setOauthFeedback(
        'GitHub OAuth is not configured on this server (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET missing). Using Local Demo Git mode cleanly.'
      );
      return;
    }
    try {
      const res = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await res.json()) as { url?: string; error?: string; code?: string };
      if (!res.ok || !data.url) {
        setOauthFeedback(
          data.error ||
            'GitHub OAuth is not configured on this server (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET missing).'
        );
        return;
      }
      const popup = window.open(
        data.url,
        'github_oauth_popup',
        'width=540,height=680,menubar=no,toolbar=no'
      );
      if (!popup) {
        setOauthFeedback('Popup blocked by browser. Allow popups to sign in with GitHub.');
        return;
      }
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          void checkGitAuthStatus();
        }
      }, 600);
    } catch {
      setOauthFeedback('Unable to start GitHub OAuth flow.');
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBranchActionError(null);
    const res = await createBranch(newBranchName);
    if (!res.ok) {
      setBranchActionError(res.error || 'Could not create branch.');
      return;
    }
    setNewBranchName('');
    setBranchMenuOpen(false);
  };

  // Keyboard shortcut Ctrl/Cmd + B to toggle desktop sidebar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        const target = e.target as HTMLElement | null;
        if (target?.isContentEditable) return;
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
        setBranchMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebar]);

  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center justify-between gap-2 sm:gap-2.5 border-b border-slate-200 bg-white px-2.5 sm:px-3.5 dark:border-slate-800/90 dark:bg-slate-900">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        {/* Mobile Drawer Trigger */}
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        {/* Desktop Sidebar Toggle */}
        <button
          type="button"
          onClick={toggleSidebar}
          data-testid="sidebar-toggle-button"
          aria-label={sidebarHiddenOnDesktop ? 'Show navigation sidebar' : 'Hide navigation sidebar'}
          aria-controls="primary-sidebar"
          aria-expanded={!sidebarHiddenOnDesktop}
          title={sidebarHiddenOnDesktop ? 'Show sidebar (Ctrl+B)' : 'Hide sidebar (Ctrl+B)'}
          className="hidden lg:flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
        >
          {sidebarHiddenOnDesktop ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        {/* Workspace View Switcher: Overview / Designer / Modules */}
        <div
          role="group"
          aria-label="Workspace View Switcher"
          className="flex shrink-0 items-center rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700/80 dark:bg-slate-950"
        >
          <button
            type="button"
            onClick={() => switchWorkspace('overview')}
            data-testid="workspace-switch-overview"
            aria-pressed={!isDesignerActive && activeSection !== 'modules'}
            className={`flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              !isDesignerActive && activeSection !== 'modules'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Overview</span>
          </button>
          <button
            type="button"
            onClick={() => switchWorkspace('designer')}
            data-testid="workspace-switch-designer"
            aria-pressed={isDesignerActive}
            className={`flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isDesignerActive
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Visual Designer</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('modules')}
            data-testid="workspace-switch-modules"
            aria-pressed={activeSection === 'modules'}
            className={`flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'modules'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Modules</span>
          </button>
        </div>

        <span className="h-4 w-px bg-slate-200 dark:bg-slate-800 hidden sm:inline shrink-0" aria-hidden="true" />

        {/* Project Selector */}
        <div className="hidden md:flex min-w-0 items-center">
          <label htmlFor="topbar-project-select" className="sr-only">
            Active Project
          </label>
          <select
            id="topbar-project-select"
            aria-label="Active Project"
            value={activeProject?.id ?? ''}
            onChange={(e) => setActiveProject(e.target.value)}
            className="h-8 w-24 xl:w-32 truncate rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-800 hover:border-slate-300 focus:border-indigo-500 focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-100"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Prominent Environment Selector */}
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              TIER_DOT_CLASS[activeEnv?.tier ?? 'dev']
            }`}
            title={`Environment tier: ${activeEnv?.tier ?? 'dev'}`}
          />
          <label htmlFor="topbar-env-select" className="sr-only">
            Active Environment
          </label>
          <select
            id="topbar-env-select"
            data-testid="topbar-env-select"
            aria-label="Active Environment"
            value={activeEnv?.id ?? ''}
            onChange={(e) => setActiveEnvironment(e.target.value)}
            className={`h-8 w-24 sm:w-28 truncate rounded-md border px-2 text-xs font-semibold focus:border-indigo-500 focus:outline-none ${
              activeEnv?.tier === 'production'
                ? 'border-red-400/70 bg-red-50 text-red-900 dark:border-red-800/80 dark:bg-red-950/40 dark:text-red-200'
                : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-100'
            }`}
          >
            {projectEnvs.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </select>
        </div>

        {/* Git Repository + Branch Selector */}
        <div className="relative shrink-0" ref={branchMenuRef}>
          <button
            type="button"
            data-testid="topbar-branch-button"
            onClick={() => {
              setBranchMenuOpen((v) => !v);
              setNotifOpen(false);
              setProfileOpen(false);
            }}
            aria-expanded={branchMenuOpen}
            aria-label="Git repository and branch selector"
            className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              !mapping.aligned
                ? 'border-amber-400/70 bg-amber-50 text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/40 dark:text-amber-200'
                : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span className="hidden 2xl:inline text-slate-500 dark:text-slate-400 max-w-[110px] truncate">
              {gitMode === 'github_connected' && connectedRepo
                ? connectedRepo.name
                : 'Local Demo Git'}
              :
            </span>
            <span className="font-mono font-semibold max-w-[96px] truncate">
              {currentBranch}
            </span>
            {isDirtyGit && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
                title="Uncommitted changes on current branch"
              />
            )}
            <ChevronDown className="h-3 w-3 text-slate-400" />
          </button>

          {branchMenuOpen && (
            <div
              data-testid="topbar-branch-popover"
              className="absolute left-0 mt-1.5 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            >
              {/* Connection Status Header */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <FolderGit2 className="h-3.5 w-3.5 text-indigo-500" />
                    <span>
                      {gitMode === 'github_connected'
                        ? `GitHub · ${gitAuth.user?.login ?? 'Connected'}`
                        : 'Local Demo Git Mode'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {gitMode === 'github_connected' && connectedRepo
                      ? connectedRepo.fullName
                      : 'Sign in with GitHub OAuth to browse & branch real remote repos'}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void refreshBranches()}
                    title="Refresh branches"
                    className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${gitLoading ? 'animate-spin' : ''}`} />
                  </button>
                  {gitMode === 'github_connected' ? (
                    <button
                      type="button"
                      onClick={() => void disconnectGitHub()}
                      title="Disconnect GitHub"
                      className="flex h-7 items-center gap-1 rounded border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Unlink className="h-3 w-3" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="connect-github-oauth-btn"
                      onClick={() => void handleConnectGitHub()}
                      className="flex h-7 items-center gap-1 rounded bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700"
                    >
                      <span>Connect GitHub</span>
                    </button>
                  )}
                </div>
              </div>

              {(oauthFeedback || gitError) && (
                <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                  {oauthFeedback || gitError}
                </div>
              )}

              {/* Repo Picker when GitHub Connected */}
              {gitMode === 'github_connected' && repositories.length > 0 && (
                <div className="mt-2">
                  <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                    Connected GitHub Repository
                  </label>
                  <select
                    value={connectedRepo?.fullName ?? ''}
                    onChange={(e) => {
                      const repo = repositories.find((r) => r.fullName === e.target.value);
                      if (repo) void selectGithubRepo(repo);
                    }}
                    className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {repositories.map((r) => (
                      <option key={r.id} value={r.fullName}>
                        {r.fullName} {r.private ? '(private)' : '(public)'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Latest Commit Summary */}
              {activeBranchInfo && (
                <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                      <GitCommit className="h-3 w-3" />
                      {activeBranchInfo.shortSha}
                    </span>
                    <span className="text-[10.5px] text-slate-500 truncate">
                      {activeBranchInfo.authorName}
                    </span>
                  </div>
                  <div className="mt-0.5 text-slate-700 dark:text-slate-300 truncate">
                    {activeBranchInfo.commitMessage}
                  </div>
                </div>
              )}

              {/* Branch Search */}
              <div className="relative mt-2.5">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  placeholder="Filter branches..."
                  className="h-7 w-full rounded-md border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {/* Branch List */}
              <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                {filteredBranches.map((b) => {
                  const isCurrent = b.name === currentBranch;
                  const isEnvMapped = activeEnv?.mappedBranch === b.name;
                  return (
                    <button
                      key={b.name}
                      type="button"
                      data-testid={`branch-option-${b.name}`}
                      onClick={() => {
                        setBranchMenuOpen(false);
                        requestBranchSwitch(b.name);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isCurrent
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-medium truncate">{b.name}</span>
                          {b.protected && (
                            <span title="Protected branch">
                              <Lock className="h-3 w-3 text-amber-500 shrink-0" />
                            </span>
                          )}
                          {isEnvMapped && (
                            <span className="rounded bg-slate-200/80 px-1 py-0.2 text-[9.5px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              mapped
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[10.5px] text-slate-500 dark:text-slate-400">
                          {b.shortSha} · {b.commitMessage}
                        </div>
                      </div>
                      {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-500" />}
                    </button>
                  );
                })}
                {filteredBranches.length === 0 && (
                  <div className="py-3 text-center text-[11px] text-slate-500">
                    No matching branches.
                  </div>
                )}
              </div>

              {/* Create Branch Form */}
              <form
                onSubmit={handleCreateBranch}
                className="mt-2.5 border-t border-slate-200 pt-2.5 dark:border-slate-800"
              >
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newBranchName}
                    onChange={(e) => {
                      setNewBranchName(e.target.value);
                      setBranchActionError(null);
                    }}
                    placeholder={`New branch from ${currentBranch}...`}
                    aria-label="New branch name"
                    className="h-7 flex-1 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="flex h-7 items-center gap-1 rounded bg-slate-800 px-2.5 text-[11px] font-medium text-white hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Create</span>
                  </button>
                </div>
                {branchActionError && (
                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    {branchActionError}
                  </p>
                )}
              </form>
            </div>
          )}
        </div>

        {/* Cloud Provider Selector */}
        <div className="hidden 2xl:flex items-center gap-1.5 pl-0.5 shrink-0">
          <CloudProviderBadgeIcon
            provider={activeProviderFilter === 'all' ? 'aws' : activeProviderFilter}
            className="h-4 w-4 shrink-0"
          />
          <label htmlFor="topbar-provider-select" className="sr-only">
            Cloud Provider
          </label>
          <select
            id="topbar-provider-select"
            aria-label="Cloud Provider"
            value={activeProviderFilter}
            onChange={(e) =>
              setActiveProviderFilter(e.target.value as CloudProvider | 'all')
            }
            className="h-8 w-32 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200"
          >
            <option value="aws">AWS (Active MVP)</option>
            <option value="azure">Azure (Planned)</option>
            <option value="gcp">GCP (Planned)</option>
            <option value="all">All Providers</option>
          </select>
        </div>
      </div>

      {/* Right Controls: Save State, Search, Theme, Notifications, Profile */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Unsaved / Save State Indicator */}
        <button
          type="button"
          onClick={() => saveWorkspaceSnapshot()}
          title={
            saveStatus === 'error' && saveError
              ? saveError
              : saveStatus === 'unsaved'
                ? 'Unsaved edits queued — click to save immediately'
                : 'Workspace changes saved locally'
          }
          data-testid="workspace-save-indicator"
          className={`hidden md:flex h-8 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
            saveStatus === 'error'
              ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800/80 dark:bg-red-950/50 dark:text-red-300'
              : saveStatus === 'unsaved'
                ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          {saveStatus === 'error' ? (
            <>
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>Save Failed</span>
            </>
          ) : saveStatus === 'unsaved' ? (
            <>
              <Clock className="h-3 w-3 shrink-0" />
              <span>Unsaved</span>
            </>
          ) : (
            <>
              <Check className="h-3 w-3 shrink-0 text-emerald-500" />
              <span>Saved</span>
            </>
          )}
        </button>

        {/* Resource Search */}
        <div className="relative hidden xl:block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search resources"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
            placeholder="Search canvas..."
            className="h-8 w-32 2xl:w-40 rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
          />
          {searchFocused && searchQuery.trim().length > 0 && (
            <div className="absolute right-0 mt-1.5 w-72 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
              {searchMatches.length === 0 ? (
                <div className="px-2.5 py-2 text-xs text-slate-500">
                  No resources match &ldquo;{searchQuery}&rdquo; in active environment.
                </div>
              ) : (
                searchMatches.map((node) => {
                  if (node.data.kind !== 'resource') return null;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onMouseDown={() => {
                        setActiveSection('designer');
                        setSelectedNodeId(node.id);
                        setSearchFocused(false);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                        {node.data.displayName}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-slate-500 shrink-0">
                        {node.data.resourceType}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Theme Switch */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setNotifOpen((v) => !v);
              setProfileOpen(false);
              setBranchMenuOpen(false);
            }}
            aria-label="Workspace notifications"
            className="relative flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <Bell className="h-3.5 w-3.5" />
            {(issueCount > 0 || overrideCount > 0) && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-mono font-semibold text-white">
                {issueCount + overrideCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-1.5 w-72 sm:w-80 rounded-lg border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Workspace Diagnostics
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  {activeEnv?.slug}
                </span>
              </div>
              <div className="mt-2 space-y-2 max-h-64 overflow-y-auto text-xs">
                {activeEnv?.isDemo && (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                    Demo blueprint active. Saved locally as draft; no live cloud account connected.
                  </div>
                )}
                {overrideCount > 0 && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                    {overrideCount} HCL file(s) have manual edits pending reconciliation in Terraform Code.
                  </div>
                )}
                {generation?.issues.map((issue, idx) => (
                  <button
                    key={`${issue.nodeId}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveSection('designer');
                      setSelectedNodeId(issue.nodeId);
                      setNotifOpen(false);
                    }}
                    className="flex w-full items-start gap-2 rounded-md border border-slate-200 p-2 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                  >
                    <AlertTriangle
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        issue.severity === 'error' ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                        {issue.resourceType}.{issue.logicalName}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        {issue.message}
                      </div>
                    </div>
                  </button>
                ))}
                {issueCount === 0 && overrideCount === 0 && (
                  <div className="py-2 text-slate-500">
                    All schema checks pass for {activeEnv?.name}.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile & Active RBAC Role */}
        <div className="relative">
          <button
            type="button"
            data-testid="topbar-profile-button"
            onClick={() => {
              setProfileOpen((v) => !v);
              setNotifOpen(false);
              setBranchMenuOpen(false);
            }}
            aria-label="User profile and workspace menu"
            className="flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <User className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden lg:inline whitespace-nowrap">{workspaceRole}</span>
          </button>

          {profileOpen && (
            <div className="absolute right-0 mt-1.5 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
              <div className="border-b border-slate-200 pb-2 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {gitAuth.connected && gitAuth.user ? gitAuth.user.login : 'Workspace Architect'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Active Role: {workspaceRole}
                </div>
              </div>

              <div className="mt-2 border-b border-slate-200 pb-2 dark:border-slate-800">
                <label
                  htmlFor="rbac-role-select"
                  className="mb-1 flex items-center gap-1 text-[10.5px] font-medium text-slate-500"
                >
                  <Shield className="h-3 w-3" />
                  <span>Simulate RBAC Role</span>
                </label>
                <select
                  id="rbac-role-select"
                  value={workspaceRole}
                  onChange={(e) => setWorkspaceRole(e.target.value as WorkspaceRole)}
                  className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {WORKSPACE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-2 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('settings');
                    setProfileOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <span>Workspace Settings</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetDemoWorkspace();
                    setProfileOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Demo Blueprint</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
