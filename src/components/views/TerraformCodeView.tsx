import React, { useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileCode2,
  FolderTree,
  GitCompare,
  RefreshCw,
  Search,
  Terminal,
} from 'lucide-react';
import { generateTerraformProject } from '../../core/hcl-generator';
import { buildProjectExportTree } from '../../core/module-hcl';
import { useStudioStore } from '../../store/useStudioStore';
import { ErrorBoundary } from '../common/ErrorBoundary';

export function TerraformCodeView() {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const modules = useStudioStore((s) => s.modules);
  const currentBranch = useStudioStore((s) => s.currentBranch);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const theme = useStudioStore((s) => s.theme);
  const setManualHclOverride = useStudioStore((s) => s.setManualHclOverride);
  const clearManualHclOverride = useStudioStore((s) => s.clearManualHclOverride);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const projectEnvs = environments.filter((e) => e.projectId === activeProject?.id);
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);

  const generation = useMemo(() => {
    if (!activeProject || !activeEnv) return null;
    return generateTerraformProject(activeProject, activeEnv);
  }, [activeProject, activeEnv]);

  const [selectedPath, setSelectedPath] = useState('terraform/main.tf');
  const [hclSearch, setHclSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const [showCompare, setShowCompare] = useState(false);

  const selectedFile =
    generation?.files.find((f) => f.path === selectedPath) ?? generation?.files[0];

  const manualOverride =
    activeEnv && selectedFile ? activeEnv.manualHclOverrides[selectedFile.path] : undefined;
  const baseGenerated =
    activeEnv && selectedFile
      ? activeEnv.manualHclBaseGenerated?.[selectedFile.path]
      : undefined;
  const hasManualOverride = typeof manualOverride === 'string';
  const hasConflictWithCanvas =
    Boolean(selectedFile) &&
    hasManualOverride &&
    typeof baseGenerated === 'string' &&
    baseGenerated !== selectedFile?.content;
  const displayedCode = hasManualOverride
    ? manualOverride ?? ''
    : selectedFile?.content ?? '';

  const searchMatchCount = useMemo(() => {
    const q = hclSearch.trim().toLowerCase();
    if (!q) return 0;
    return displayedCode
      .split('\n')
      .filter((line) => line.toLowerCase().includes(q)).length;
  }, [displayedCode, hclSearch]);

  if (!activeProject || !activeEnv || !generation || !selectedFile) {
    return (
      <div className="p-8 text-sm text-slate-500">
        No active environment selected.
      </div>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in headless context
    }
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    for (const file of generation.files) {
      const content = activeEnv.manualHclOverrides[file.path] ?? file.content;
      zip.file(file.path, content);
    }
    for (const treeFile of buildProjectExportTree(
      activeProject,
      projectEnvs,
      modules,
      currentBranch
    )) {
      zip.file(treeFile.path, treeFile.content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.slug}-${activeEnv.slug}-terraform.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Terraform HCL Workspace
          </h1>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{activeProject.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{activeEnv.slug}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {generation.resourceCount} resources
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search inside HCL file"
              value={hclSearch}
              onChange={(e) => setHclSearch(e.target.value)}
              placeholder="Search HCL lines..."
              className="h-8 w-44 rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          {hclSearch.trim() && (
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {searchMatchCount} line(s)
            </span>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Code'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadZip}
            className="flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download ZIP</span>
          </button>
        </div>
      </div>

      {/* Main Split: File Tree + Monaco Editor */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* File Tree */}
        <aside
          aria-label="Terraform Module Files"
          className="w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-2 flex items-center gap-1.5 px-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <FolderTree className="h-3.5 w-3.5" />
            <span>Generated Module</span>
          </div>
          <ul className="space-y-0.5">
            {generation.files.map((file) => {
              const isSelected = file.path === selectedFile.path;
              const hasOverride = typeof activeEnv.manualHclOverrides[file.path] === 'string';
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPath(file.path);
                      setShowCompare(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                      isSelected
                        ? 'bg-indigo-50 text-indigo-700 font-medium dark:bg-indigo-500/15 dark:text-indigo-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">
                        {file.path.replace('terraform/', '')}
                      </span>
                    </span>
                    {hasOverride && (
                      <span className="ml-1 text-[10px] text-amber-600 dark:text-amber-400">
                        edited
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Validation & CLI Worker Notice */}
          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
              <Terminal className="h-3.5 w-3.5 text-slate-500" />
              <span>CLI Validation Status</span>
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-400">
              Client-side Zod schemas checked ({generation.issues.length} issue(s)). Actual <code className="font-mono">terraform fmt</code> and <code className="font-mono">terraform validate</code> execute in isolated Phase 2 worker containers.
            </p>
          </div>
        </aside>

        {/* Code Area */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* File Context & Conflict Banner */}
          <div className="border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {selectedFile.path}
                </span>
                <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                <span>{selectedFile.description}</span>
              </div>
              {hasManualOverride && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCompare((v) => !v)}
                    className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <GitCompare className="h-3 w-3" />
                    <span>{showCompare ? 'Hide Canvas Diff' : 'Compare with Canvas'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearManualHclOverride(selectedFile.path);
                      setShowCompare(false);
                    }}
                    className="flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Accept Canvas HCL</span>
                  </button>
                </div>
              )}
            </div>

            {hasConflictWithCanvas ? (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Canvas properties changed since your manual HCL edit. Your manual override is preserved and did not alter the visual graph; reconcile when ready via Accept Canvas HCL.
                </span>
              </div>
            ) : hasManualOverride ? (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
                <FileCode2 className="h-4 w-4 shrink-0" />
                <span>
                  Manual HCL override active for {selectedFile.path}. Visual graph nodes remain untouched, and future graph edits will preserve your manual HCL until reconciled.
                </span>
              </div>
            ) : null}
          </div>

          {showCompare && hasManualOverride ? (
            <div className="grid flex-1 grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0 divide-slate-200 dark:divide-slate-800 overflow-hidden">
              <div className="flex flex-col overflow-hidden">
                <div className="bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Generated from Visual Canvas (Read-Only)
                </div>
                <pre className="flex-1 overflow-auto bg-white p-4 font-mono text-xs text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {selectedFile.content}
                </pre>
              </div>
              <div className="flex flex-col overflow-hidden">
                <div className="bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Your Manual HCL Override (Active)
                </div>
                <pre className="flex-1 overflow-auto bg-white p-4 font-mono text-xs text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {manualOverride}
                </pre>
              </div>
            </div>
          ) : (
            <div className="min-h-[400px] flex-1">
              <ErrorBoundary areaName="Terraform HCL Editor">
                <Editor
                  height="100%"
                  path={`${activeEnv.id}/${selectedFile.path}`}
                  language="hcl"
                  theme={theme === 'dark' ? 'vs-dark' : 'vs'}
                  value={displayedCode}
                  onChange={(val) => {
                    if (typeof val === 'string' && val !== selectedFile.content) {
                      setManualHclOverride(selectedFile.path, val, selectedFile.content);
                    } else if (val === selectedFile.content && hasManualOverride) {
                      clearManualHclOverride(selectedFile.path);
                    }
                  }}
                  options={{
                    minimap: { enabled: false },
                    fontSize: 13,
                    fontFamily: "'JetBrains Mono', monospace",
                    lineNumbers: 'on',
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    tabSize: 2,
                    wordWrap: 'on',
                  }}
                />
              </ErrorBoundary>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
