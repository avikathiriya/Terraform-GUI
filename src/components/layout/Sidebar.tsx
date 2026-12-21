import React, { useEffect, useState } from 'react';
import {
  Activity,
  Blocks,
  ChevronsLeft,
  ChevronsRight,
  Cloud,
  Code2,
  Compass,
  DollarSign,
  FolderKanban,
  GitCompareArrows,
  History,
  Layers,
  LayoutDashboard,
  Package,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { NavSection } from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Design & Code' | 'Operations' | 'Governance';
  phaseTag?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Design & Code' },
  { id: 'projects', label: 'Projects', icon: FolderKanban, group: 'Design & Code' },
  { id: 'designer', label: 'Visual Designer', icon: Layers, group: 'Design & Code' },
  { id: 'modules', label: 'Module Studio', icon: Package, group: 'Design & Code' },
  { id: 'library', label: 'Resource Library', icon: Blocks, group: 'Design & Code' },
  { id: 'code', label: 'Terraform Code', icon: Code2, group: 'Design & Code' },

  { id: 'connections', label: 'Cloud Connections', icon: Cloud, group: 'Operations', phaseTag: 'Phase 3' },
  { id: 'discovery', label: 'Infrastructure Discovery', icon: Compass, group: 'Operations', phaseTag: 'Phase 3' },
  { id: 'executions', label: 'Execution History', icon: History, group: 'Operations', phaseTag: 'Phase 2' },
  { id: 'state', label: 'State Management', icon: Activity, group: 'Operations', phaseTag: 'Phase 3' },
  { id: 'drift', label: 'Drift Detection', icon: GitCompareArrows, group: 'Operations', phaseTag: 'Phase 4' },

  { id: 'cost', label: 'Cost Estimation', icon: DollarSign, group: 'Governance', phaseTag: 'Phase 4' },
  { id: 'policies', label: 'Security & Policies', icon: ShieldCheck, group: 'Governance', phaseTag: 'Phase 4' },
  { id: 'team', label: 'Team & Access', icon: Users, group: 'Governance', phaseTag: 'Phase 4' },
  { id: 'audit', label: 'Audit Logs', icon: ScrollText, group: 'Governance', phaseTag: 'Phase 4' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'Governance' },
];

export function Sidebar({
  mobileOpen,
  onCloseMobile,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const activeSection = useStudioStore((s) => s.activeSection);
  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const sidebarMode = useStudioStore((s) => s.sidebarMode);
  const toggleCompactSidebar = useStudioStore((s) => s.toggleCompactSidebar);
  const designerFullscreen = useStudioStore((s) => s.designerFullscreen);

  const [hoveredTip, setHoveredTip] = useState<{
    label: string;
    phaseTag?: string;
    top: number;
  } | null>(null);

  const groups: Array<NavItem['group']> = ['Design & Code', 'Operations', 'Governance'];
  const effectiveCollapsed = sidebarMode === 'collapsed' || designerFullscreen;
  const isCompact = sidebarMode === 'compact' && !designerFullscreen;

  const handleNav = (id: NavSection) => {
    setActiveSection(id);
    onCloseMobile();
  };

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const desktopWidthClass = effectiveCollapsed
    ? 'lg:w-0 lg:border-r-0'
    : isCompact
      ? 'lg:w-16'
      : 'lg:w-60';

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[1px] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        id="primary-sidebar"
        aria-label="Primary Navigation"
        aria-hidden={effectiveCollapsed && !mobileOpen ? true : undefined}
        className={`fixed inset-y-0 left-0 z-50 flex w-60 shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white transition-[width,transform] duration-200 ease-out dark:border-slate-800/90 dark:bg-slate-900 lg:static ${desktopWidthClass} ${
          effectiveCollapsed && !mobileOpen ? 'lg:pointer-events-none' : ''
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div
          className={`flex h-12 shrink-0 items-center border-b border-slate-200 dark:border-slate-800/90 ${
            isCompact ? 'justify-center px-2' : 'justify-between px-3.5'
          }`}
        >
          <button
            type="button"
            onClick={() => handleNav('overview')}
            title="Terraform Visual Studio — Overview"
            tabIndex={effectiveCollapsed && !mobileOpen ? -1 : 0}
            className="flex items-center gap-2.5 text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white font-display font-bold text-xs tracking-tight">
              TV
            </div>
            {!isCompact && (
              <span className="font-display text-[13.5px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
                Terraform Visual Studio
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav
          aria-label="Workspace Sections"
          className={`flex-1 overflow-y-auto py-3 ${
            isCompact ? 'px-2 space-y-3' : 'px-2.5 space-y-4'
          }`}
        >
          {groups.map((group, groupIdx) => {
            const items = NAV_ITEMS.filter((i) => i.group === group);
            return (
              <div key={group}>
                {!isCompact ? (
                  <div className="px-2 pb-1 text-[10.5px] font-semibold tracking-wide text-slate-400 dark:text-slate-500">
                    {group}
                  </div>
                ) : (
                  groupIdx > 0 && (
                    <div
                      className="mx-2 mb-2 h-px bg-slate-200 dark:bg-slate-800"
                      aria-hidden="true"
                    />
                  )
                )}
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleNav(item.id)}
                          aria-current={active ? 'page' : undefined}
                          aria-label={item.label}
                          title={isCompact ? item.label : undefined}
                          tabIndex={effectiveCollapsed && !mobileOpen ? -1 : 0}
                          onMouseEnter={(e) => {
                            if (!isCompact) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHoveredTip({
                              label: item.label,
                              phaseTag: item.phaseTag,
                              top: rect.top + rect.height / 2,
                            });
                          }}
                          onFocus={(e) => {
                            if (!isCompact) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHoveredTip({
                              label: item.label,
                              phaseTag: item.phaseTag,
                              top: rect.top + rect.height / 2,
                            });
                          }}
                          onMouseLeave={() => setHoveredTip(null)}
                          onBlur={() => setHoveredTip(null)}
                          className={`group flex w-full items-center rounded-md py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                            isCompact ? 'justify-center px-0 h-9' : 'justify-between px-2.5'
                          } ${
                            active
                              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                          }`}
                        >
                          <span
                            className={`flex items-center min-w-0 ${
                              isCompact ? 'justify-center' : 'gap-2.5'
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active
                                  ? 'text-indigo-600 dark:text-indigo-400'
                                  : 'text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300'
                              }`}
                            />
                            {!isCompact && <span className="truncate">{item.label}</span>}
                          </span>
                          {!isCompact && item.phaseTag && (
                            <span className="ml-2 text-[10px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
                              {item.phaseTag}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* Compact Rail Toggle & Local Workspace Footer */}
        <div
          className={`shrink-0 border-t border-slate-200 dark:border-slate-800/90 ${
            isCompact ? 'p-2 flex justify-center' : 'px-3 py-2.5 flex items-center justify-between gap-2'
          }`}
        >
          {!isCompact && (
            <div className="min-w-0">
              <div className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Phase 1 · Local Workspace
              </div>
              <div className="truncate text-[10.5px] text-slate-500 dark:text-slate-500">
                Draft storage · No live creds
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setHoveredTip(null);
              toggleCompactSidebar();
            }}
            aria-label={isCompact ? 'Expand sidebar labels' : 'Switch to compact icon sidebar'}
            title={isCompact ? 'Expand sidebar' : 'Compact icon mode'}
            tabIndex={effectiveCollapsed && !mobileOpen ? -1 : 0}
            className="hidden lg:flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
          >
            {isCompact ? (
              <ChevronsRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronsLeft className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </aside>

      {/* Non-clipped Compact Mode Tooltip */}
      {isCompact && hoveredTip && (
        <div
          role="tooltip"
          style={{ top: hoveredTip.top }}
          className="pointer-events-none fixed left-[70px] z-50 -translate-y-1/2 hidden lg:flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-100 shadow-lg whitespace-nowrap"
        >
          <span>{hoveredTip.label}</span>
          {hoveredTip.phaseTag && (
            <span className="font-mono text-[10px] text-slate-400">
              {hoveredTip.phaseTag}
            </span>
          )}
        </div>
      )}
    </>
  );
}
