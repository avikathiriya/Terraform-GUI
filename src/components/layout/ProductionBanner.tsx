import React from 'react';
import { AlertTriangle, GitBranch, ShieldAlert } from 'lucide-react';
import { checkBranchMappingWarning } from '../../core/git-manager';
import { useStudioStore } from '../../store/useStudioStore';

export function ProductionBanner() {
  const environments = useStudioStore((s) => s.environments);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const currentBranch = useStudioStore((s) => s.currentBranch);
  const workspaceRole = useStudioStore((s) => s.workspaceRole);
  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const requestBranchSwitch = useStudioStore((s) => s.requestBranchSwitch);

  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);
  if (!activeEnv) return null;

  const isProd = activeEnv.tier === 'production';
  const mapping = checkBranchMappingWarning(activeEnv, currentBranch);

  if (!isProd && mapping.aligned) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/90 px-3.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/95">
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        {isProd && (
          <div
            data-testid="production-safety-banner"
            className="flex items-center gap-1.5 font-medium text-red-700 dark:text-red-300"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-500" />
            <span>
              PRODUCTION Environment Active ({activeEnv.slug}) · State:{' '}
              <code className="font-mono">{activeEnv.stateBackendType}</code> (
              <code className="font-mono">{activeEnv.stateKeyPrefix}</code>)
              {activeEnv.approvalPolicy.requirePlanApproval
                ? ' · Plan + Approval Gate Required'
                : ''}
            </span>
          </div>
        )}

        {!mapping.aligned && mapping.warningMessage && (
          <div
            data-testid="branch-mapping-mismatch-banner"
            className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            <span>{mapping.warningMessage}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {!mapping.aligned && (
          <button
            type="button"
            onClick={() => requestBranchSwitch(mapping.expectedBranch)}
            className="flex items-center gap-1 rounded border border-amber-400/70 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
          >
            <GitBranch className="h-3 w-3" />
            <span>Switch to {mapping.expectedBranch}</span>
          </button>
        )}
        <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
          Role: {workspaceRole}
        </span>
        {isProd && (
          <button
            type="button"
            onClick={() => setActiveSection('modules')}
            className="rounded border border-red-400/60 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-500/20 dark:text-red-300"
          >
            Review Safeguards
          </button>
        )}
      </div>
    </div>
  );
}
