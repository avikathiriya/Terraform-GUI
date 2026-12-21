import React, { useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Blocks,
  Download,
  FileCode2,
  FolderTree,
  GitCommit,
  Layers,
  PackagePlus,
  ShieldCheck,
} from 'lucide-react';
import { buildProjectExportTree } from '../../core/module-hcl';
import { useStudioStore } from '../../store/useStudioStore';
import { EnvironmentGovernancePanel } from '../modules/EnvironmentGovernancePanel';
import { ModuleEnvironmentComposer } from '../modules/ModuleEnvironmentComposer';
import { ResourceModuleBuilder } from '../modules/ResourceModuleBuilder';

type StudioTab = 'create_module' | 'use_module' | 'governance' | 'export_tree';

export function ModuleStudioView() {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const modules = useStudioStore((s) => s.modules);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const currentBranch = useStudioStore((s) => s.currentBranch);
  const hasUncommittedChanges = useStudioStore((s) => s.hasUncommittedChanges);
  const commitChangesToBranch = useStudioStore((s) => s.commitChangesToBranch);

  const [tab, setTab] = useState<StudioTab>('create_module');
  const [selectedExportPath, setSelectedExportPath] = useState('');
  const [commitMsg, setCommitMsg] = useState('');
  const [committedNotice, setCommittedNotice] = useState(false);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const projectEnvs = environments.filter((e) => e.projectId === activeProject?.id);
  const isDirty = hasUncommittedChanges();

  const exportFiles = useMemo(() => {
    if (!activeProject) return [];
    return buildProjectExportTree(activeProject, projectEnvs, modules, currentBranch);
  }, [activeProject, projectEnvs, modules, currentBranch]);

  const activeExportFile =
    exportFiles.find((f) => f.path === selectedExportPath) ?? exportFiles[0];

  const handleDownloadProjectZip = async () => {
    if (!activeProject) return;
    const zip = new JSZip();
    for (const file of exportFiles) {
      zip.file(file.path, file.content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.slug}-${currentBranch}-terraform-project.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCommit = (e: React.FormEvent) => {
    e.preventDefault();
    commitChangesToBranch(
      commitMsg.trim() || `chore(${currentBranch}): commit modules & environment snapshot`
    );
    setCommitMsg('');
    setCommittedNotice(true);
    setTimeout(() => setCommittedNotice(false), 2000);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Studio Mode Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Terraform Module Studio Modes"
            className="flex items-center rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700/80 dark:bg-slate-950"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'create_module'}
              data-testid="module-tab-create"
              onClick={() => setTab('create_module')}
              className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors ${
                tab === 'create_module'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <PackagePlus className="h-3.5 w-3.5" />
              <span>Module Builder</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'use_module'}
              data-testid="module-tab-use"
              onClick={() => setTab('use_module')}
              className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors ${
                tab === 'use_module'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Blocks className="h-3.5 w-3.5" />
              <span>Use in Environments</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'governance'}
              data-testid="module-tab-governance"
              onClick={() => setTab('governance')}
              className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors ${
                tab === 'governance'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Branches &amp; Safety</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'export_tree'}
              data-testid="module-tab-export"
              onClick={() => setTab('export_tree')}
              className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors ${
                tab === 'export_tree'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <FolderTree className="h-3.5 w-3.5" />
              <span>Project Tree ({exportFiles.length})</span>
            </button>
          </div>
        </div>

        {/* Quick Commit Snapshot & Full Project ZIP Export */}
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleCommit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              placeholder={`Commit to ${currentBranch}...`}
              aria-label="Commit message"
              className="h-7 w-40 sm:w-52 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              data-testid="commit-branch-btn"
              className={`flex h-7 items-center gap-1 rounded px-2.5 text-[11px] font-medium transition-colors ${
                isDirty
                  ? 'bg-amber-600 text-white hover:bg-amber-700'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <GitCommit className="h-3.5 w-3.5" />
              <span>{committedNotice ? 'Committed' : isDirty ? 'Commit Changes' : 'Commit Snapshot'}</span>
            </button>
          </form>

          <button
            type="button"
            data-testid="export-project-zip-btn"
            onClick={() => void handleDownloadProjectZip()}
            className="flex h-7 items-center gap-1 rounded bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export ZIP</span>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {tab === 'create_module' && (
          <ResourceModuleBuilder onOpenUseModule={() => setTab('use_module')} />
        )}
        {tab === 'use_module' && <ModuleEnvironmentComposer />}
        {tab === 'governance' && <EnvironmentGovernancePanel />}
        {tab === 'export_tree' && (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <aside className="w-72 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 flex items-center gap-1.5 px-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Layers className="h-3.5 w-3.5 text-indigo-500" />
                <span>terraform-project/ ({currentBranch})</span>
              </div>
              <ul className="space-y-0.5">
                {exportFiles.map((f) => {
                  const selected = f.path === activeExportFile?.path;
                  return (
                    <li key={f.path}>
                      <button
                        type="button"
                        onClick={() => setSelectedExportPath(f.path)}
                        className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left font-mono text-[11px] ${
                          selected
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <FileCode2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">{f.path.replace('terraform-project/', '')}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </aside>
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
              {activeExportFile && (
                <>
                  <div className="border-b border-slate-200 bg-white px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {activeExportFile.path}
                    </span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-500">{activeExportFile.description}</span>
                  </div>
                  <pre
                    data-testid="export-tree-file-content"
                    className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200"
                  >
                    {activeExportFile.content}
                  </pre>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
