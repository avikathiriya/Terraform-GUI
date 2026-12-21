import React, { useRef, useState } from 'react';
import { ArrowRight, Download, FolderPlus, Layers, Plus, Upload } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { CloudProviderBadgeIcon } from '../icons/CloudIcons';

export function ProjectsView() {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);

  const createProject = useStudioStore((s) => s.createProject);
  const createEnvironment = useStudioStore((s) => s.createEnvironment);
  const setActiveProject = useStudioStore((s) => s.setActiveProject);
  const setActiveEnvironment = useStudioStore((s) => s.setActiveEnvironment);
  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const importProjectBundle = useStudioStore((s) => s.importProjectBundle);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importNotice, setImportNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [showNewProject, setShowNewProject] = useState(false);
  const [projName, setProjName] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [envName, setEnvName] = useState('dev');
  const [region, setRegion] = useState('us-east-1');
  const [formError, setFormError] = useState('');

  const [addingEnvForProjectId, setAddingEnvForProjectId] = useState<string | null>(null);
  const [newEnvName, setNewEnvName] = useState('');
  const [newEnvRegion, setNewEnvRegion] = useState('us-east-1');
  const [newEnvBackend, setNewEnvBackend] = useState<'local_preview' | 's3'>('local_preview');

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (projName.trim().length < 2) {
      setFormError('Project name must be at least 2 characters.');
      return;
    }
    if (envName.trim().length < 2) {
      setFormError('Initial environment name is required.');
      return;
    }
    setFormError('');
    createProject({
      name: projName,
      description: projDesc,
      primaryProvider: 'aws',
      initialEnvName: envName,
      region,
    });
    setProjName('');
    setProjDesc('');
    setShowNewProject(false);
  };

  const handleAddEnvironment = (e: React.FormEvent, projectId: string) => {
    e.preventDefault();
    if (newEnvName.trim().length < 2) return;
    createEnvironment({
      projectId,
      name: newEnvName,
      region: newEnvRegion,
      terraformVersion: '1.9.8',
      stateBackendType: newEnvBackend,
    });
    setAddingEnvForProjectId(null);
    setNewEnvName('');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importProjectBundle(text);
    setImportNotice(res);
    e.target.value = '';
  };

  const handleExportProject = (projectId: string) => {
    const project = projects.find((p) => p.id === projectId);
    if (!project) return;
    const projEnvs = environments.filter((e) => e.projectId === projectId);
    const payload = JSON.stringify({ project, environments: projEnvs }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.slug}.tfvs.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Projects &amp; Environments
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Isolate Terraform root modules, variables, and state backends per project and environment.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.tfvs.json"
              onChange={handleImportFile}
              className="sr-only"
              aria-label="Import project JSON file"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import Project</span>
            </button>
            <button
              type="button"
              onClick={() => setShowNewProject((v) => !v)}
              className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>{showNewProject ? 'Cancel' : 'Create Project'}</span>
            </button>
          </div>
        </div>

        {importNotice && (
          <div
            role="status"
            className={`rounded-md border px-3.5 py-2 text-xs ${
              importNotice.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300'
            }`}
          >
            {importNotice.message}
          </div>
        )}

        {showNewProject && (
          <form
            onSubmit={handleCreateProject}
            className="rounded-lg border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Create Infrastructure Project
            </h2>
            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                {formError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="new-proj-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Project Name <span className="text-red-500">*</span>
                </label>
                <input
                  id="new-proj-name"
                  type="text"
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="Payments Core Service"
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label
                  htmlFor="new-proj-env"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Initial Environment <span className="text-red-500">*</span>
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    id="new-proj-env"
                    type="text"
                    value={envName}
                    onChange={(e) => setEnvName(e.target.value)}
                    placeholder="dev"
                    className="h-9 w-1/2 rounded-md border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <select
                    aria-label="Initial AWS Region"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="h-9 w-1/2 rounded-md border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="us-east-1">us-east-1</option>
                    <option value="us-west-2">us-west-2</option>
                    <option value="eu-west-1">eu-west-1</option>
                    <option value="ap-southeast-1">ap-southeast-1</option>
                  </select>
                </div>
              </div>
            </div>
            <div>
              <label
                htmlFor="new-proj-desc"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Architecture Description
              </label>
              <input
                id="new-proj-desc"
                type="text"
                value={projDesc}
                onChange={(e) => setProjDesc(e.target.value)}
                placeholder="VPC, compute tier, and isolated RDS database"
                className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewProject(false)}
                className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Create &amp; Switch Workspace
              </button>
            </div>
          </form>
        )}

        <div className="space-y-4">
          {projects.map((proj) => {
            const projEnvs = environments.filter((e) => e.projectId === proj.id);
            const isProjActive = proj.id === activeProjectId;

            return (
              <section
                key={proj.id}
                className={`rounded-lg border bg-white p-5 dark:bg-slate-900 ${
                  isProjActive
                    ? 'border-indigo-300 dark:border-indigo-700/70'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <CloudProviderBadgeIcon provider={proj.primaryProvider} className="h-5 w-5" />
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        {proj.name}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono">{proj.slug}</span>
                      <span aria-hidden="true">·</span>
                      <span>{proj.owner}</span>
                      <span aria-hidden="true">·</span>
                      <span>{proj.isDemo ? 'Demo Blueprint' : 'Custom Workspace'}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
                      {proj.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleExportProject(proj.id)}
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAddingEnvForProjectId(
                          addingEnvForProjectId === proj.id ? null : proj.id
                        )
                      }
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Environment</span>
                    </button>
                    {!isProjActive && (
                      <button
                        type="button"
                        onClick={() => setActiveProject(proj.id)}
                        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                      >
                        Select Project
                      </button>
                    )}
                  </div>
                </div>

                {addingEnvForProjectId === proj.id && (
                  <form
                    onSubmit={(e) => handleAddEnvironment(e, proj.id)}
                    className="mt-4 grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <input
                      type="text"
                      required
                      aria-label="New environment name"
                      value={newEnvName}
                      onChange={(e) => setNewEnvName(e.target.value)}
                      placeholder="qa or dr-west"
                      className="h-8 rounded border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <select
                      aria-label="New environment region"
                      value={newEnvRegion}
                      onChange={(e) => setNewEnvRegion(e.target.value)}
                      className="h-8 rounded border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="us-east-1">us-east-1</option>
                      <option value="us-west-2">us-west-2</option>
                      <option value="eu-west-1">eu-west-1</option>
                    </select>
                    <select
                      aria-label="State backend type"
                      value={newEnvBackend}
                      onChange={(e) =>
                        setNewEnvBackend(e.target.value as 'local_preview' | 's3')
                      }
                      className="h-8 rounded border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="local_preview">Local Preview Backend</option>
                      <option value="s3">AWS S3 Backend Block</option>
                    </select>
                    <button
                      type="submit"
                      className="h-8 rounded bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
                    >
                      Create Environment
                    </button>
                  </form>
                )}

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {projEnvs.map((env) => {
                    const resCount = env.nodes.filter(
                      (n) => n.data.kind === 'resource'
                    ).length;
                    const isEnvActive = env.id === activeEnvironmentId;
                    return (
                      <div
                        key={env.id}
                        className={`flex flex-col justify-between rounded-md border p-3.5 ${
                          isEnvActive
                            ? 'border-indigo-500 bg-indigo-50/40 dark:border-indigo-500/70 dark:bg-indigo-950/20'
                            : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-800/30'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {env.name}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {resCount} res
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-[11px] font-mono text-slate-500">
                            <span>TF {env.terraformVersion}</span>
                            <span aria-hidden="true">·</span>
                            <span>{env.stateBackendType}</span>
                          </div>
                        </div>

                        <div className="mt-3 flex items-center justify-between border-t border-slate-200/80 pt-2.5 dark:border-slate-700/60">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveEnvironment(env.id);
                              setActiveSection('designer');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                          >
                            <Layers className="h-3.5 w-3.5" />
                            <span>Open Designer</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveEnvironment(env.id);
                              setActiveSection('code');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                          >
                            <span>HCL</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
