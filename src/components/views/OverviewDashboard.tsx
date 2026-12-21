import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Code2,
  FolderPlus,
  Info,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import { generateTerraformProject } from '../../core/hcl-generator';
import { useStudioStore } from '../../store/useStudioStore';
import { CloudProviderBadgeIcon } from '../icons/CloudIcons';

export function OverviewDashboard() {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const activities = useStudioStore((s) => s.activities);

  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const setActiveEnvironment = useStudioStore((s) => s.setActiveEnvironment);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId) ?? environments[0];

  const stats = useMemo(() => {
    let totalResources = 0;
    let totalIssues = 0;
    const byType = new Map<string, number>();

    for (const env of environments) {
      const proj = projects.find((p) => p.id === env.projectId);
      if (proj) {
        const res = generateTerraformProject(proj, env);
        totalIssues += res.issues.length;
      }
      for (const node of env.nodes) {
        if (node.data.kind === 'resource') {
          totalResources += 1;
          byType.set(node.data.resourceType, (byType.get(node.data.resourceType) ?? 0) + 1);
        }
      }
    }

    const sortedTypes = Array.from(byType.entries()).sort((a, b) => b[1] - a[1]);
    return {
      totalProjects: projects.length,
      totalEnvironments: environments.length,
      totalResources,
      totalIssues,
      sortedTypes,
    };
  }, [environments, projects]);

  const activeGen = useMemo(() => {
    if (!activeProject || !activeEnv) return null;
    return generateTerraformProject(activeProject, activeEnv);
  }, [activeProject, activeEnv]);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-5 md:p-6 dark:bg-slate-950">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header & Primary Action */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800/80">
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Infrastructure Workspace Overview
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Design Infrastructure Visually. Generate Terraform. Deploy with Confidence.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSection('projects')}
              className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>New Project</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('designer')}
              className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Open Visual Designer</span>
            </button>
          </div>
        </div>

        {/* Honest Demo Workspace Notice */}
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800/90 dark:bg-slate-900/90 dark:text-slate-300"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <div>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Demo Mode &amp; Local Phase 1 Workspace:
            </span>{' '}
            Pre-loaded blueprints are AWS topologies saved as local browser drafts. Cloud Connections (0 live accounts), Terraform CLI worker runs, and Drift/Cost backends are staged for Phases 2–4 and are never simulated as real cloud executions.
          </div>
        </div>

        {/* Key Metric Grid (Single-Elevation Cards, Tabular Numerals, Zero Pills) */}
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Projects
            </div>
            <div className="mt-2 font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {stats.totalProjects}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {stats.totalEnvironments} active environments
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Designed AWS Resources
            </div>
            <div className="mt-2 font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {stats.totalResources}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Across all local canvases
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Schema &amp; Policy Notices
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {stats.totalIssues}
              </span>
              {stats.totalIssues > 0 && (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  Review recommended
                </span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Live Zod + security checks
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Connected Cloud Accounts
            </div>
            <div className="mt-2 font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              0
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              IAM AssumeRole arrives in Phase 3
            </div>
          </div>
        </div>

        {/* Operational Snapshot Row: Executions, Approvals, Drift, Cost (Honest Phase Status) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Terraform Executions
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-slate-800 dark:text-slate-200">
              0 queued · 0 failed
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Worker runner staged for Phase 2
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Pending Plan Approvals
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-slate-800 dark:text-slate-200">
              0 pending
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Saved plan review in Phase 2
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Estimated Monthly Cost
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-slate-800 dark:text-slate-200">
              Pricing API Unconnected
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Per-resource hints shown in Inspector
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Drift Alerts
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-slate-800 dark:text-slate-200">
              Scanner Inactive
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Scheduled drift checks in Phase 4
            </div>
          </div>
        </div>

        {/* Two-Column Detail Area: Environments Table + Resource Distribution */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Environment Status Table */}
          <div className="lg:col-span-2 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Project Environments
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('projects')}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
              >
                Manage All
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <th className="px-4 py-2.5 font-medium">Environment</th>
                    <th className="px-4 py-2.5 font-medium">Provider</th>
                    <th className="px-4 py-2.5 font-medium">Region</th>
                    <th className="px-4 py-2.5 font-medium text-right">Resources</th>
                    <th className="px-4 py-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {environments.map((env) => {
                    const proj = projects.find((p) => p.id === env.projectId);
                    const resCount = env.nodes.filter(
                      (n) => n.data.kind === 'resource'
                    ).length;
                    const isCurrent = env.id === activeEnv?.id;
                    return (
                      <tr
                        key={env.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          isCurrent ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {proj?.name} · {env.slug}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            TF v{env.terraformVersion} · {env.isDemo ? 'Demo Blueprint' : 'Custom'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <CloudProviderBadgeIcon provider={env.provider} className="h-4 w-4" />
                            <span className="uppercase font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              {env.provider}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {env.region}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {resCount}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveEnvironment(env.id);
                              setActiveSection('designer');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                          >
                            <span>Design</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Resource Distribution Chart */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Resource Distribution
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Active provider: AWS ({stats.totalResources} total nodes)
            </p>

            <div className="mt-4 space-y-2.5">
              {stats.sortedTypes.slice(0, 7).map(([type, count]) => {
                const pct = stats.totalResources
                  ? Math.round((count / stats.totalResources) * 100)
                  : 0;
                return (
                  <div key={type} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {type}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              {stats.sortedTypes.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-500">
                  No resources placed yet.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Row: Active Validation Findings + Recent Activity */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Environment Validation ({activeEnv?.slug})
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('code')}
                className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Inspect HCL</span>
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {activeGen?.issues.length ? (
                activeGen.issues.slice(0, 5).map((issue, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    {issue.severity === 'error' ? (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <div>
                      <div className="font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                        {issue.resourceType}.{issue.logicalName}
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {issue.message}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                  All {activeGen?.resourceCount ?? 0} resources in {activeEnv?.name} pass client-side Zod schema and dependency cycle checks.
                </div>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity Timeline
            </h2>
            <div className="mt-3 space-y-2.5 max-h-60 overflow-y-auto">
              {activities.slice(0, 8).map((act) => (
                <div
                  key={act.id}
                  className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 text-xs last:border-b-0 dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {act.action}
                    </div>
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      {act.actor} · {act.target}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
                    {new Date(act.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
