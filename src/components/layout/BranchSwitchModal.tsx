import React, { useState } from 'react';
import { AlertTriangle, GitBranch, GitCommit, Trash2, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';

export function BranchSwitchModal() {
  const pendingBranchSwitch = useStudioStore((s) => s.pendingBranchSwitch);
  const currentBranch = useStudioStore((s) => s.currentBranch);
  const confirmBranchSwitchSave = useStudioStore((s) => s.confirmBranchSwitchSave);
  const confirmBranchSwitchDiscard = useStudioStore((s) => s.confirmBranchSwitchDiscard);
  const cancelBranchSwitch = useStudioStore((s) => s.cancelBranchSwitch);

  const [commitMessage, setCommitMessage] = useState('');

  if (!pendingBranchSwitch) return null;

  const defaultMsg = `chore(${currentBranch}): save snapshot before switching to ${pendingBranchSwitch.targetBranch}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="branch-switch-title"
      data-testid="branch-switch-guard-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="branch-switch-title"
                className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Uncommitted Changes on &ldquo;{currentBranch}&rdquo;
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Switching to <span className="font-mono font-medium">{pendingBranchSwitch.targetBranch}</span> will load that branch&apos;s snapshot.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cancelBranchSwitch}
            aria-label="Cancel branch switch"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4 text-xs">
          <p className="leading-relaxed text-slate-600 dark:text-slate-300">
            {pendingBranchSwitch.reason} Choose whether to commit your snapshot to{' '}
            <code className="font-mono">{currentBranch}</code> before checkout, discard local
            changes, or cancel. No Terraform commands will run automatically.
          </p>

          <div>
            <label
              htmlFor="branch-switch-commit-msg"
              className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              Commit message (for Save &amp; Commit)
            </label>
            <input
              id="branch-switch-commit-msg"
              type="text"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              placeholder={defaultMsg}
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={cancelBranchSwitch}
            className="h-8 rounded-md border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="branch-switch-discard"
            onClick={() => {
              confirmBranchSwitchDiscard();
              setCommitMessage('');
            }}
            className="flex h-8 items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Discard &amp; Switch</span>
          </button>
          <button
            type="button"
            data-testid="branch-switch-save-commit"
            onClick={() => {
              confirmBranchSwitchSave(commitMessage.trim() || defaultMsg);
              setCommitMessage('');
            }}
            className="flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <GitCommit className="h-3.5 w-3.5" />
            <GitBranch className="h-3 w-3" />
            <span>Save &amp; Commit, Then Switch</span>
          </button>
        </div>
      </div>
    </div>
  );
}
