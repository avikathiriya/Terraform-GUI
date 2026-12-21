import React, { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';

export function SettingsView() {
  const environments = useStudioStore((s) => s.environments);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const theme = useStudioStore((s) => s.theme);
  const setTheme = useStudioStore((s) => s.setTheme);
  const updateEnvironmentSettings = useStudioStore((s) => s.updateEnvironmentSettings);
  const resetDemoWorkspace = useStudioStore((s) => s.resetDemoWorkspace);

  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);

  const [tfVersion, setTfVersion] = useState(activeEnv?.terraformVersion ?? '1.9.8');
  const [region, setRegion] = useState(activeEnv?.region ?? 'us-east-1');
  const [secondaryRegion, setSecondaryRegion] = useState(
    activeEnv?.secondaryRegion ?? ''
  );
  const [backendType, setBackendType] = useState<'local_preview' | 's3'>(
    activeEnv?.stateBackendType === 's3' ? 's3' : 'local_preview'
  );
  const [bucketHint, setBucketHint] = useState(activeEnv?.stateBucketHint ?? '');
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (!activeEnv) return;
    setTfVersion(activeEnv.terraformVersion ?? '1.9.8');
    setRegion(activeEnv.region ?? 'us-east-1');
    setSecondaryRegion(activeEnv.secondaryRegion ?? '');
    setBackendType(activeEnv.stateBackendType === 's3' ? 's3' : 'local_preview');
    setBucketHint(activeEnv.stateBucketHint ?? '');
  }, [activeEnv]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEnv) return;
    updateEnvironmentSettings(activeEnv.id, {
      terraformVersion: tfVersion,
      region,
      secondaryRegion: secondaryRegion.trim() || undefined,
      stateBackendType: backendType,
      stateBucketHint: bucketHint.trim() || undefined,
    });
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Workspace &amp; Terraform Settings
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Configure theme preferences, target Terraform CLI version, provider aliases, and local persistence.
          </p>
        </div>

        {/* Appearance */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Interface Theme
          </h2>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`rounded-md border px-4 py-2 text-xs font-medium ${
                theme === 'light'
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              Light Mode
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`rounded-md border px-4 py-2 text-xs font-medium ${
                theme === 'dark'
                  ? 'border-indigo-500 bg-indigo-950/60 text-indigo-200'
                  : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              Dark Mode
            </button>
          </div>
        </section>

        {/* Environment HCL Generation Settings */}
        {activeEnv && (
          <form
            onSubmit={handleSave}
            className="rounded-lg border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Terraform Target Configuration ({activeEnv.name})
              </h2>
              {savedMsg && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Saved to HCL generator
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-tf-version"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Pinned Terraform CLI Version
                </label>
                <select
                  id="settings-tf-version"
                  value={tfVersion}
                  onChange={(e) => setTfVersion(e.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="1.9.8">1.9.8 (Recommended)</option>
                  <option value="1.8.5">1.8.5</option>
                  <option value="1.7.5">1.7.5</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-primary-region"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Primary AWS Region
                </label>
                <input
                  id="settings-primary-region"
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-secondary-region"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Secondary Provider Alias Region (Optional)
                </label>
                <input
                  id="settings-secondary-region"
                  type="text"
                  value={secondaryRegion}
                  onChange={(e) => setSecondaryRegion(e.target.value)}
                  placeholder="e.g. us-west-2"
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-backend"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Generated Backend Block
                </label>
                <select
                  id="settings-backend"
                  value={backendType}
                  onChange={(e) =>
                    setBackendType(e.target.value as 'local_preview' | 's3')
                  }
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="local_preview">Local Preview (versions.tf)</option>
                  <option value="s3">AWS S3 Remote State Block</option>
                </select>
              </div>
            </div>

            {backendType === 's3' && (
              <div>
                <label
                  htmlFor="settings-s3-bucket"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  S3 State Bucket Name
                </label>
                <input
                  id="settings-s3-bucket"
                  type="text"
                  value={bucketHint}
                  onChange={(e) => setBucketHint(e.target.value)}
                  placeholder="my-org-terraform-state"
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            )}

            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Environment Settings</span>
            </button>
          </form>
        )}

        {/* Local Storage Reset */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Local Draft Persistence
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            In Phase 1, non-sensitive architecture drafts, resource schemas, layout preferences, and manual HCL overrides are debounced and saved locally in browser storage. No cloud credentials or secrets are stored in the browser; multi-user PostgreSQL persistence arrives in Phase 2. Resetting restores the original Demo AWS blueprints.
          </p>
          <button
            type="button"
            onClick={resetDemoWorkspace}
            className="mt-3 flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Workspace to Demo Blueprints</span>
          </button>
        </section>
      </div>
    </div>
  );
}
