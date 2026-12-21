import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  GitBranch,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { checkBranchMappingWarning, getRolePermissions } from '../../core/git-manager';
import { useStudioStore } from '../../store/useStudioStore';

export function EnvironmentGovernancePanel() {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const branches = useStudioStore((s) => s.branches);
  const currentBranch = useStudioStore((s) => s.currentBranch);
  const workspaceRole = useStudioStore((s) => s.workspaceRole);

  const updateEnvironmentSettings = useStudioStore((s) => s.updateEnvironmentSettings);
  const updateEnvApprovalPolicy = useStudioStore((s) => s.updateEnvApprovalPolicy);
  const recordEnvGovernanceAction = useStudioStore((s) => s.recordEnvGovernanceAction);
  const requestBranchSwitch = useStudioStore((s) => s.requestBranchSwitch);

  const perms = getRolePermissions(workspaceRole);
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const projectEnvs = environments.filter((e) => e.projectId === activeProject?.id);
  const activeEnv =
    environments.find((e) => e.id === activeEnvironmentId) ?? projectEnvs[0];

  const [prodConfirmInput, setProdConfirmInput] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!activeProject || !activeEnv) return null;

  const isProd = activeEnv.tier === 'production';
  const branchInfo = branches.find((b) => b.name === currentBranch);
  const mapping = checkBranchMappingWarning(activeEnv, currentBranch);

  const handlePlanOrApprovalGate = (action: 'plan_preview' | 'approval_granted' | 'apply_blocked') => {
    if (isProd && prodConfirmInput.trim() !== activeEnv.slug) {
      setStatusMessage(
        `Production safeguard: type "${activeEnv.slug}" in the confirmation box to proceed.`
      );
      return;
    }
    if (action === 'approval_granted' && !perms.canApprovePlan) {
      setStatusMessage(
        `RBAC block: active role "${workspaceRole}" cannot approve plans. Switch to Approver or Admin.`
      );
      return;
    }
    if (action === 'apply_blocked') {
      recordEnvGovernanceAction(
        activeEnv.id,
        'apply_blocked',
        'Apply execution blocked in client-only studio (requires isolated Terraform worker + cloud credentials).'
      );
      setStatusMessage(
        'Apply intentionally blocked: Terraform Visual Studio does not execute live cloud mutations without an isolated runner & cloud IAM credentials.'
      );
      return;
    }

    recordEnvGovernanceAction(
      activeEnv.id,
      action,
      action === 'plan_preview'
        ? `Generated plan checklist on branch "${currentBranch}" for ${activeEnv.name}.`
        : `Approved deployment readiness on "${currentBranch}" by ${workspaceRole}.`
    );
    setStatusMessage(
      action === 'plan_preview'
        ? 'Plan review snapshot recorded cleanly in environment audit log.'
        : 'Plan approval recorded in environment audit trail.'
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-4 space-y-5 dark:bg-slate-950">
      {/* Architecture Separation Notice */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          Environment, Git Branch &amp; Terraform State Separation
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          Each environment (<code className="font-mono">DEV</code>,{' '}
          <code className="font-mono">STAGING</code>,{' '}
          <code className="font-mono">PRODUCTION</code>) maintains its own root module directory,{' '}
          <code className="font-mono">terraform.tfvars</code>, approval rules, and isolated Terraform
          state key. Switching Git branches never shares mutable state files or triggers{' '}
          <code className="font-mono">terraform apply</code> automatically.
        </p>
      </div>

      {/* Environment-to-Branch Mapping & State Table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Environment-to-Branch &amp; State Backend Matrix ({activeProject.name})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950">
              <tr>
                <th className="px-4 py-2 font-medium">Environment</th>
                <th className="px-4 py-2 font-medium">Tier</th>
                <th className="px-4 py-2 font-medium">Mapped Git Branch</th>
                <th className="px-4 py-2 font-medium">Isolated Backend</th>
                <th className="px-4 py-2 font-medium">State Key Path</th>
                <th className="px-4 py-2 font-medium">Sync Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {projectEnvs.map((env) => {
                const mapStatus = checkBranchMappingWarning(env, currentBranch);
                const isActive = env.id === activeEnv.id;
                return (
                  <tr
                    key={env.id}
                    className={isActive ? 'bg-indigo-50/40 dark:bg-indigo-500/5' : ''}
                  >
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {env.name}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] uppercase ${
                          env.tier === 'production'
                            ? 'bg-red-500/15 text-red-500'
                            : env.tier === 'staging'
                              ? 'bg-amber-500/15 text-amber-500'
                              : 'bg-emerald-500/15 text-emerald-500'
                        }`}
                      >
                        {env.tier}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        aria-label={`Mapped branch for ${env.name}`}
                        disabled={!perms.canEditCanvasOrModules}
                        value={env.mappedBranch}
                        onChange={(e) =>
                          updateEnvironmentSettings(env.id, { mappedBranch: e.target.value })
                        }
                        className="h-7 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {branches.map((b) => (
                          <option key={b.name} value={b.name}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <Database className="h-3.5 w-3.5 text-slate-400" />
                        <span>{env.stateBackendType}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {env.stateKeyPrefix}
                    </td>
                    <td className="px-4 py-2.5">
                      {mapStatus.aligned ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Aligned</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => requestBranchSwitch(env.mappedBranch)}
                          className="inline-flex items-center gap-1 text-[11px] text-amber-600 hover:underline dark:text-amber-400"
                        >
                          <GitBranch className="h-3 w-3" />
                          <span>Viewing {currentBranch}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Production Safeguards & RBAC Enforcement */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isProd ? (
                <ShieldAlert className="h-4 w-4 text-red-500" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
              )}
              <span>Safety Gates: {activeEnv.name}</span>
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              Role: {workspaceRole}
            </span>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 dark:border-slate-800">
              <span>Require environment name confirmation</span>
              <input
                type="checkbox"
                disabled={!perms.canManageGovernance}
                checked={activeEnv.approvalPolicy.requireConfirmation}
                onChange={(e) =>
                  updateEnvApprovalPolicy(activeEnv.id, {
                    requireConfirmation: e.target.checked,
                  })
                }
              />
            </label>
            <label className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 dark:border-slate-800">
              <span>Require reviewed Terraform plan before apply</span>
              <input
                type="checkbox"
                disabled={!perms.canManageGovernance}
                checked={activeEnv.approvalPolicy.requirePlanApproval}
                onChange={(e) =>
                  updateEnvApprovalPolicy(activeEnv.id, {
                    requirePlanApproval: e.target.checked,
                  })
                }
              />
            </label>
            <label className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 dark:border-slate-800">
              <span>Require two-person approval for Production</span>
              <input
                type="checkbox"
                disabled={!perms.canManageGovernance}
                checked={activeEnv.approvalPolicy.requireTwoPersonApproval}
                onChange={(e) =>
                  updateEnvApprovalPolicy(activeEnv.id, {
                    requireTwoPersonApproval: e.target.checked,
                  })
                }
              />
            </label>
          </div>

          {!mapping.aligned && mapping.warningMessage && (
            <div className="flex items-start gap-2 rounded border border-amber-400/50 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{mapping.warningMessage}</span>
            </div>
          )}

          {branchInfo?.protected && (
            <div className="flex items-center gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <Lock className="h-3.5 w-3.5 text-amber-500" />
              <span>
                Branch <code className="font-mono">{branchInfo.name}</code> is protected.
                Production changes require plan review and approval.
              </span>
            </div>
          )}

          {isProd && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-red-600 dark:text-red-400">
                Type <code className="font-mono">{activeEnv.slug}</code> to unlock Production actions:
              </label>
              <input
                type="text"
                data-testid="prod-confirmation-input"
                value={prodConfirmInput}
                onChange={(e) => setProdConfirmInput(e.target.value)}
                placeholder={activeEnv.slug}
                className="h-8 w-full rounded border border-red-300 bg-white px-2.5 font-mono text-xs dark:border-red-900 dark:bg-slate-950"
              />
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => handlePlanOrApprovalGate('plan_preview')}
              className="h-8 rounded border border-slate-200 px-3 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Record Plan Check
            </button>
            <button
              type="button"
              data-testid="grant-approval-btn"
              onClick={() => handlePlanOrApprovalGate('approval_granted')}
              className="h-8 rounded bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Approve Plan ({workspaceRole})
            </button>
            <button
              type="button"
              data-testid="verify-apply-gate-btn"
              onClick={() => handlePlanOrApprovalGate('apply_blocked')}
              className="h-8 rounded border border-red-400/60 bg-red-500/10 px-3 text-xs font-medium text-red-600 hover:bg-red-500/20 dark:text-red-300"
            >
              Test Apply Safeguard
            </button>
          </div>

          {statusMessage && (
            <div
              data-testid="governance-status-message"
              className="rounded border border-slate-200 bg-slate-100 px-3 py-2 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
            >
              {statusMessage}
            </div>
          )}
        </section>

        {/* Environment Execution & Approval Audit Log */}
        <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Environment Audit History ({activeEnv.executionHistory?.length ?? 0})
          </h3>
          {(activeEnv.executionHistory ?? []).length === 0 ? (
            <div className="rounded border border-dashed border-slate-300 p-4 text-xs text-slate-500 dark:border-slate-700">
              No governance or approval events recorded for {activeEnv.name} yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(activeEnv.executionHistory ?? []).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-indigo-500">
                      {entry.action}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {entry.actor} · {entry.branch}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {entry.summary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
