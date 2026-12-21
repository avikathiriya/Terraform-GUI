import React, { useEffect, useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Blocks,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  GitCompare,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  Shield,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { sanitizeTerraformId } from '../../core/aws-catalog';
import {
  buildComponentFromTemplate,
  COMPONENT_TEMPLATES,
  searchCatalogAndTemplates,
  syncModuleOutputsFromResources,
  syncModuleVariablesFromResources,
  type ComponentTemplateDef,
} from '../../core/component-templates';
import { getRolePermissions } from '../../core/git-manager';
import {
  generateModuleFiles,
  validateModuleDefinition,
} from '../../core/module-hcl';
import { createDefaultModuleResourceConfig } from '../../core/module-resource-schema';
import type {
  AwsResourceType,
  ModuleCategory,
  ModuleNetworkMode,
  ModuleResourceSpec,
  ModuleVariableType,
  TerraformModule,
} from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { AwsResourceIcon } from '../icons/CloudIcons';
import { ModuleFolderPreviewModal } from './ModuleFolderPreviewModal';
import { ModuleResourceInspector } from './ModuleResourceInspector';

type CenterSubTab = 'resources' | 'variables' | 'outputs' | 'scripts';

interface ResourceModuleBuilderProps {
  onOpenUseModule: (moduleId?: string) => void;
}

export function ResourceModuleBuilder({
  onOpenUseModule,
}: ResourceModuleBuilderProps) {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const modules = useStudioStore((s) => s.modules);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const workspaceRole = useStudioStore((s) => s.workspaceRole);
  const theme = useStudioStore((s) => s.theme);

  const createModule = useStudioStore((s) => s.createModule);
  const createOrSelectComponentModule = useStudioStore((s) => s.createOrSelectComponentModule);
  const setModuleNetworkMode = useStudioStore((s) => s.setModuleNetworkMode);
  const addModuleResource = useStudioStore((s) => s.addModuleResource);
  const updateModuleResource = useStudioStore((s) => s.updateModuleResource);
  const removeModuleResource = useStudioStore((s) => s.removeModuleResource);
  const addModuleVariable = useStudioStore((s) => s.addModuleVariable);
  const updateModuleVariable = useStudioStore((s) => s.updateModuleVariable);
  const removeModuleVariable = useStudioStore((s) => s.removeModuleVariable);
  const addModuleOutput = useStudioStore((s) => s.addModuleOutput);
  const updateModuleOutput = useStudioStore((s) => s.updateModuleOutput);
  const removeModuleOutput = useStudioStore((s) => s.removeModuleOutput);
  const updateModuleAuxiliaryFile = useStudioStore((s) => s.updateModuleAuxiliaryFile);
  const setModuleManualHclOverride = useStudioStore((s) => s.setModuleManualHclOverride);
  const clearModuleManualHclOverride = useStudioStore((s) => s.clearModuleManualHclOverride);
  const convertResourceFieldToVariable = useStudioStore((s) => s.convertResourceFieldToVariable);
  const publishModuleVersion = useStudioStore((s) => s.publishModuleVersion);

  const perms = getRolePermissions(workspaceRole);
  const canEdit = perms.canEditCanvasOrModules;
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);

  const activeModules = useMemo(() => modules.filter((m) => !m.archived), [modules]);
  const [selectedModuleId, setSelectedModuleId] = useState<string>(() => {
    const comp = activeModules.find((m) => m.isComponentModule);
    return comp?.id ?? activeModules[0]?.id ?? '';
  });

  const activeModule =
    activeModules.find((m) => m.id === selectedModuleId) ?? activeModules[0];

  // Left catalog search & template customization state
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTemplateId, setExpandedTemplateId] = useState<ComponentTemplateDef['id'] | null>('ec2-app');
  const [templateNetworkModes, setTemplateNetworkModes] = useState<Record<string, ModuleNetworkMode>>({
    'ec2-app': 'existing_vpc',
  });
  const [templateSelectedRes, setTemplateSelectedRes] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const tpl of COMPONENT_TEMPLATES) {
      init[tpl.id] = tpl.resources.filter((r) => r.defaultEnabled).map((r) => r.id);
    }
    return init;
  });

  // Center & Right panel state
  const [centerTab, setCenterTab] = useState<CenterSubTab>('resources');
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);
  const [inspectorDrafts, setInspectorDrafts] = useState<Record<string, ModuleResourceSpec>>({});
  const [showInspector, setShowInspector] = useState(true);

  // Bottom Monaco HCL Editor state
  const [editorExpanded, setEditorExpanded] = useState(true);
  const [editorHeight, setEditorHeight] = useState(260);
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [showCompare, setShowCompare] = useState(false);
  const [copied, setCopied] = useState(false);

  // Modals & notifications
  const [showFolderPreview, setShowFolderPreview] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newModName, setNewModName] = useState('');
  const [newModSlug, setNewModSlug] = useState('');
  const [newModCategory, setNewModCategory] = useState<ModuleCategory>('custom');
  const [newModDesc, setNewModDesc] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Add Variable / Output inline forms
  const [newVarName, setNewVarName] = useState('');
  const [newVarType, setNewVarType] = useState<ModuleVariableType>('string');
  const [newVarDesc, setNewVarDesc] = useState('');
  const [newVarRequired, setNewVarRequired] = useState(true);
  const [newVarDefault, setNewVarDefault] = useState('');

  const [newOutName, setNewOutName] = useState('');
  const [newOutType, setNewOutType] = useState<ModuleVariableType>('string');
  const [newOutExpr, setNewOutExpr] = useState('');
  const [newOutDesc, setNewOutDesc] = useState('');

  // Reset selected resource when module changes
  useEffect(() => {
    if (!activeModule) {
      setSelectedResourceId(null);
      return;
    }
    const stillExists = activeModule.resources.some((r) => r.id === selectedResourceId);
    if (!stillExists) {
      const preferred =
        activeModule.resources.find((r) => r.resourceType === 'aws_instance') ??
        activeModule.resources.find((r) => !r.isDataSource) ??
        activeModule.resources[0];
      setSelectedResourceId(preferred?.id ?? null);
    }
  }, [activeModule, selectedResourceId]);

  const searchResults = useMemo(
    () => searchCatalogAndTemplates(searchQuery, modules),
    [searchQuery, modules]
  );

  const generatedFiles = useMemo(() => {
    if (!activeModule) return [];
    return generateModuleFiles(activeModule);
  }, [activeModule]);

  const activeFile =
    generatedFiles.find((f) => f.path === selectedFilePath) ?? generatedFiles[0];

  const manualOverride =
    activeModule && activeFile
      ? activeModule.manualHclOverrides?.[activeFile.path]
      : undefined;
  const baseGenerated =
    activeModule && activeFile
      ? activeModule.manualHclBaseGenerated?.[activeFile.path]
      : undefined;
  const hasManualOverride = typeof manualOverride === 'string';
  const hasConflictWithVisual =
    Boolean(activeFile) &&
    hasManualOverride &&
    typeof baseGenerated === 'string' &&
    baseGenerated !== activeFile?.content;
  const displayedCode = hasManualOverride
    ? manualOverride ?? ''
    : activeFile?.content ?? '';

  const moduleIssues = useMemo(
    () => (activeModule ? validateModuleDefinition(activeModule) : []),
    [activeModule]
  );
  const errorCount = moduleIssues.filter((i) => i.severity === 'error').length;
  const warningCount = moduleIssues.filter((i) => i.severity === 'warning').length;

  const committedResource = activeModule?.resources.find((r) => r.id === selectedResourceId);
  const draftResource =
    selectedResourceId && inspectorDrafts[selectedResourceId]
      ? inspectorDrafts[selectedResourceId]
      : committedResource;

  const notify = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice(null), 2400);
  };

  const handleToggleTemplateRes = (tplId: string, resId: string) => {
    setTemplateSelectedRes((prev) => {
      const curr = new Set(prev[tplId] ?? []);
      if (curr.has(resId)) curr.delete(resId);
      else curr.add(resId);
      return { ...prev, [tplId]: Array.from(curr) };
    });
  };

  const handleAddComponent = (tpl: ComponentTemplateDef) => {
    if (!canEdit) return;
    const built = buildComponentFromTemplate(tpl.id, {
      networkMode: templateNetworkModes[tpl.id] ?? 'existing_vpc',
      enabledResourceIds: templateSelectedRes[tpl.id],
    });
    const modId = createOrSelectComponentModule(built);
    setSelectedModuleId(modId);
    setCenterTab('resources');
    setShowInspector(true);
    setEditorExpanded(true);
    const defaultFile = `modules/${built.slug}/${tpl.id === 'ec2-app' ? 'ec2.tf' : 'main.tf'}`;
    setSelectedFilePath(defaultFile);
    notify(`Loaded component module modules/${built.slug}/ (${built.resources.length} blocks)`);
  };

  const handleAddIndividualResource = (resourceType: AwsResourceType, label: string, fileGroup: string) => {
    if (!activeModule || !canEdit) return;
    const baseName = resourceType.replace(/^aws_/, '');
    let logicalName = baseName;
    let idx = 2;
    while (activeModule.resources.some((r) => r.resourceType === resourceType && r.logicalName === logicalName)) {
      logicalName = `${baseName}_${idx}`;
      idx += 1;
    }
    const newId = addModuleResource(activeModule.id, {
      resourceType,
      logicalName,
      displayName: label,
      fileGroup: activeModule.isComponentModule ? fileGroup : undefined,
      config: createDefaultModuleResourceConfig(resourceType, logicalName),
    });
    setSelectedResourceId(newId);
    setShowInspector(true);
    setCenterTab('resources');
    notify(`Added ${resourceType}.${logicalName}`);
  };

  const handleInspectorLivePatch = (resourceId: string, patch: Partial<ModuleResourceSpec>) => {
    if (!activeModule || !canEdit) return;
    const base =
      inspectorDrafts[resourceId] ??
      activeModule.resources.find((r) => r.id === resourceId);
    if (!base) return;
    const nextDraft: ModuleResourceSpec = {
      ...base,
      ...patch,
      config: patch.config ? { ...patch.config } : base.config,
    };
    setInspectorDrafts((prev) => ({ ...prev, [resourceId]: nextDraft }));
    updateModuleResource(activeModule.id, resourceId, patch);
  };

  const handleInspectorSave = (resourceId: string) => {
    if (!activeModule) return false;
    setInspectorDrafts((prev) => {
      const next = { ...prev };
      delete next[resourceId];
      return next;
    });
    notify('Resource saved');
    return true;
  };

  const handleInspectorReset = (resourceId: string) => {
    setInspectorDrafts((prev) => {
      const next = { ...prev };
      delete next[resourceId];
      return next;
    });
  };

  const handleConvertToVariable = (
    resourceId: string,
    fieldName: string,
    varName: string,
    varType: 'string' | 'number' | 'bool',
    defaultValue?: unknown
  ) => {
    if (!activeModule || !canEdit) return;
    convertResourceFieldToVariable(activeModule.id, resourceId, fieldName, {
      name: varName,
      type: varType,
      description: `Parameterized ${fieldName} for module ${activeModule.slug}`,
      required: defaultValue === undefined,
      defaultValue,
    });
    notify(`Bound field to var.${varName} in variables.tf`);
  };

  const handleSyncVariables = () => {
    if (!activeModule || !canEdit) return;
    const synced = syncModuleVariablesFromResources(activeModule);
    const addedCount = synced.length - activeModule.variables.length;
    for (let i = activeModule.variables.length; i < synced.length; i += 1) {
      addModuleVariable(activeModule.id, synced[i]);
    }
    notify(addedCount > 0 ? `Added ${addedCount} missing variable(s)` : 'variables.tf is already in sync');
  };

  const handleSyncOutputs = () => {
    if (!activeModule || !canEdit) return;
    const synced = syncModuleOutputsFromResources(activeModule);
    const addedCount = synced.length - activeModule.outputs.length;
    for (let i = activeModule.outputs.length; i < synced.length; i += 1) {
      addModuleOutput(activeModule.id, synced[i]);
    }
    notify(addedCount > 0 ? `Added ${addedCount} output(s)` : 'outputs.tf is already in sync');
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadActiveFile = () => {
    if (!activeFile) return;
    const blob = new Blob([displayedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'main.tf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCreateCustomModule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModName.trim()) return;
    const id = createModule({
      name: newModName.trim(),
      slug: newModSlug.trim() || undefined,
      category: newModCategory,
      description: newModDesc.trim() || 'Reusable Terraform infrastructure module.',
    });
    setSelectedModuleId(id);
    setShowCreateModal(false);
    setNewModName('');
    setNewModSlug('');
    setNewModDesc('');
    notify('Created new custom module');
  };

  const handleSaveModuleVersion = () => {
    if (!activeModule || !canEdit) return;
    const parts = activeModule.currentVersion.split('.').map((n) => Number(n) || 0);
    const nextVersion = `${parts[0] || 1}.${parts[1] || 0}.${(parts[2] || 0) + 1}`;
    publishModuleVersion(
      activeModule.id,
      nextVersion,
      `Saved module builder snapshot (${activeModule.resources.length} resources)`
    );
    notify(`Saved modules/${activeModule.slug} v${nextVersion}`);
  };

  const auxiliaryEntries = Object.entries(activeModule?.auxiliaryFiles ?? {});
  const editorLanguage = activeFile?.path.endsWith('.sh')
    ? 'shell'
    : activeFile?.path.endsWith('.md')
      ? 'markdown'
      : 'hcl';

  return (
    <div
      data-testid="resource-module-builder"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-950 text-slate-100"
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label htmlFor="active-module-select" className="sr-only">
            Active Module
          </label>
          <select
            id="active-module-select"
            data-testid="active-module-select"
            value={activeModule?.id ?? ''}
            onChange={(e) => {
              setSelectedModuleId(e.target.value);
              setSelectedFilePath('');
            }}
            className="h-7 max-w-[230px] rounded-md border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] font-medium text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            {activeModules.map((m) => (
              <option key={m.id} value={m.id}>
                modules/{m.slug} {m.isComponentModule ? '(Component)' : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={!canEdit}
            data-testid="builder-create-module-btn"
            onClick={() => setShowCreateModal(true)}
            className="flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create Module</span>
          </button>

          <button
            type="button"
            disabled={!canEdit || !activeModule}
            data-testid="builder-save-module-btn"
            onClick={handleSaveModuleVersion}
            className="flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save Module</span>
          </button>

          {statusNotice && (
            <span className="flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              {statusNotice}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeProject && activeEnv && (
            <button
              type="button"
              data-testid="builder-use-in-env-btn"
              onClick={() => onOpenUseModule(activeModule?.id)}
              className="flex h-7 items-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/20"
            >
              <span>
                Use in {activeEnv.slug.toUpperCase()}
              </span>
              <ArrowRight className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            disabled={!activeModule}
            data-testid="builder-generate-folder-btn"
            onClick={() => setShowFolderPreview(true)}
            className="flex h-7 items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Generate Module Folder</span>
          </button>
        </div>
      </div>

      {/* Main 3-column upper workspace (Left Catalog | Center Module | Right Inspector) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* LEFT PANEL: Resource & Component Search */}
        <aside
          data-testid="module-component-catalog"
          className="flex w-72 xl:w-80 shrink-0 flex-col border-r border-slate-800 bg-slate-900/70"
        >
          <div className="border-b border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Components &amp; Resources
              </span>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                data-testid="catalog-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search components (e.g. EC2, RDS)..."
                className="h-8 w-full rounded-md border border-slate-700 bg-slate-950 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
            {/* Section 1: Component Templates */}
            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-indigo-400">
                  Component Templates ({searchResults.templates.length})
                </h3>
                <span className="text-[10px] text-slate-500">1 folder</span>
              </div>

              {searchResults.templates.length === 0 ? (
                <div className="rounded border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[11px] text-slate-500">
                  No component template matches &quot;{searchQuery}&quot;.
                </div>
              ) : (
                searchResults.templates.map((tpl) => {
                  const isExpanded = expandedTemplateId === tpl.id;
                  const checkedList = templateSelectedRes[tpl.id] ?? [];
                  const netMode = templateNetworkModes[tpl.id] ?? 'existing_vpc';
                  return (
                    <div
                      key={tpl.id}
                      data-testid={`component-template-${tpl.id}`}
                      className={`rounded-lg border transition-colors ${
                        tpl.recommended
                          ? 'border-indigo-500/40 bg-indigo-950/20'
                          : 'border-slate-800 bg-slate-950/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTemplateId(isExpanded ? null : tpl.id)
                        }
                        className="flex w-full items-start justify-between gap-2 p-2.5 text-left"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Server className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                            <span className="truncate text-xs font-semibold text-slate-100">
                              {tpl.name}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                            modules/{tpl.slug}/ · {checkedList.length} blocks
                          </div>
                        </div>
                        {tpl.recommended && (
                          <span className="shrink-0 rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9.5px] font-medium text-indigo-300">
                            Recommended
                          </span>
                        )}
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-800/80 px-2.5 pb-2.5 pt-2 space-y-2">
                          <p className="text-[10.5px] leading-relaxed text-slate-400">
                            {tpl.description}
                          </p>

                          {tpl.supportsNetworkMode && (
                            <div className="space-y-1">
                              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                                Network Mode
                              </div>
                              <div className="grid grid-cols-2 gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTemplateNetworkModes((p) => ({
                                      ...p,
                                      [tpl.id]: 'existing_vpc',
                                    }))
                                  }
                                  className={`rounded border px-1.5 py-1 text-[10.5px] font-medium ${
                                    netMode === 'existing_vpc'
                                      ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                                      : 'border-slate-700 bg-slate-900 text-slate-400'
                                  }`}
                                >
                                  Existing VPC
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTemplateNetworkModes((p) => ({
                                      ...p,
                                      [tpl.id]: 'default_vpc',
                                    }))
                                  }
                                  className={`rounded border px-1.5 py-1 text-[10.5px] font-medium ${
                                    netMode === 'default_vpc'
                                      ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                                      : 'border-slate-700 bg-slate-900 text-slate-400'
                                  }`}
                                >
                                  Default VPC
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="space-y-1">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                              Included Resources
                            </div>
                            {tpl.resources.map((r) => {
                              const checked = r.required || checkedList.includes(r.id);
                              return (
                                <label
                                  key={r.id}
                                  className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800/60"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={r.required}
                                    onChange={() => handleToggleTemplateRes(tpl.id, r.id)}
                                    className="mt-0.5 h-3 w-3 rounded border-slate-600 bg-slate-900 text-indigo-500"
                                  />
                                  <span className="min-w-0 leading-tight">
                                    <span className="block">{r.label}</span>
                                    <span className="font-mono text-[9.5px] text-slate-500">
                                      {r.fileGroup}
                                    </span>
                                  </span>
                                </label>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            disabled={!canEdit}
                            data-testid={`add-component-btn-${tpl.id}`}
                            onClick={() => handleAddComponent(tpl)}
                            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-indigo-600 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>
                              Add {tpl.shortLabel} Component
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* Section 2: Individual Resource Blocks */}
            <section className="space-y-1.5 border-t border-slate-800 pt-3">
              <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                Individual Resource Blocks ({searchResults.resources.length})
              </h3>
              <div className="space-y-1">
                {searchResults.resources.slice(0, searchQuery.trim() ? 25 : 8).map((item) => (
                  <button
                    key={item.resourceType}
                    type="button"
                    disabled={!canEdit || !activeModule}
                    data-testid={`add-individual-${item.resourceType}`}
                    onClick={() =>
                      handleAddIndividualResource(item.resourceType, item.label, item.fileGroup)
                    }
                    className="flex w-full items-center justify-between gap-2 rounded-md border border-slate-800/80 bg-slate-950/50 px-2.5 py-1.5 text-left hover:border-slate-700 hover:bg-slate-800/60 disabled:opacity-40"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <AwsResourceIcon resourceType={item.resourceType} className="h-3.5 w-3.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium text-slate-200">
                          {item.label}
                        </div>
                        <div className="truncate font-mono text-[9.5px] text-slate-500">
                          {item.resourceType}
                        </div>
                      </div>
                    </div>
                    <Plus className="h-3 w-3 shrink-0 text-slate-500" />
                  </button>
                ))}
              </div>
            </section>

            {/* Section 3: Existing Saved Modules */}
            <section className="space-y-1.5 border-t border-slate-800 pt-3">
              <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                Saved Modules ({searchResults.savedModules.length})
              </h3>
              <div className="space-y-1">
                {searchResults.savedModules.map((m) => {
                  const selected = m.id === activeModule?.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`saved-module-${m.slug}`}
                      onClick={() => {
                        setSelectedModuleId(m.id);
                        setSelectedFilePath('');
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left ${
                        selected
                          ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
                          : 'border-slate-800/80 bg-slate-950/40 text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium">{m.name}</div>
                        <div className="font-mono text-[9.5px] text-slate-500">
                          modules/{m.slug} · {m.resources.length} res · v{m.currentVersion}
                        </div>
                      </div>
                      {m.isComponentModule ? (
                        <Box className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      ) : (
                        <Blocks className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </aside>

        {/* CENTER PANEL: Selected Module Builder */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-slate-950">
          {!activeModule ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <Server className="mb-3 h-10 w-10 text-indigo-500/60" />
              <h2 className="text-sm font-semibold text-slate-200">
                Select or Add a Component Module
              </h2>
              <p className="mt-1 max-w-sm text-xs text-slate-400">
                Search for EC2 on the left and click <strong>Add EC2 App Component</strong> to generate a complete reusable module folder.
              </p>
            </div>
          ) : (
            <>
              {/* Module Header & Network Mode Switch */}
              <div className="border-b border-slate-800 bg-slate-900/50 px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-slate-100">
                        {activeModule.name}
                      </h2>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10.5px] text-indigo-300">
                        modules/{activeModule.slug}/
                      </span>
                      <span className="rounded border border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        v{activeModule.currentVersion}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {activeModule.description}
                    </p>
                  </div>

                  {/* Network Mode Toggle for EC2 Component */}
                  {activeModule.componentTemplateId === 'ec2-app' && (
                    <div
                      data-testid="module-network-mode-toggle"
                      className="flex shrink-0 items-center rounded-md border border-slate-700 bg-slate-950 p-0.5"
                    >
                      <button
                        type="button"
                        disabled={!canEdit}
                        data-testid="network-mode-existing-vpc"
                        onClick={() => setModuleNetworkMode(activeModule.id, 'existing_vpc')}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          (activeModule.networkMode ?? 'existing_vpc') === 'existing_vpc'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Existing VPC
                      </button>
                      <button
                        type="button"
                        disabled={!canEdit}
                        data-testid="network-mode-default-vpc"
                        onClick={() => setModuleNetworkMode(activeModule.id, 'default_vpc')}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          activeModule.networkMode === 'default_vpc'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Default VPC
                      </button>
                    </div>
                  )}
                </div>

                {/* Validation / Security Summary Bar */}
                {(errorCount > 0 || warningCount > 0) && (
                  <div
                    data-testid="module-validation-banner"
                    className={`mt-2.5 flex items-start gap-2 rounded-md border px-3 py-1.5 text-[11px] ${
                      errorCount > 0
                        ? 'border-red-500/40 bg-red-950/40 text-red-300'
                        : 'border-amber-500/40 bg-amber-950/40 text-amber-300'
                    }`}
                  >
                    {errorCount > 0 ? (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <span className="font-medium">
                        {errorCount > 0
                          ? `${errorCount} error(s)`
                          : `${warningCount} warning(s)`}
                        :{' '}
                      </span>
                      <span>{moduleIssues[0]?.message}</span>
                    </div>
                  </div>
                )}

                {/* Sub-tabs */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'resources', label: `Resources (${activeModule.resources.length})` },
                        { id: 'variables', label: `Variables (${activeModule.variables.length})` },
                        { id: 'outputs', label: `Outputs (${activeModule.outputs.length})` },
                        ...(auxiliaryEntries.length > 0
                          ? [{ id: 'scripts', label: `Scripts (${auxiliaryEntries.length})` }]
                          : []),
                      ] as Array<{ id: CenterSubTab; label: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        data-testid={`builder-subtab-${t.id}`}
                        onClick={() => setCenterTab(t.id)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          centerTab === t.id
                            ? 'bg-slate-800 text-indigo-300 border border-slate-700'
                            : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200 border border-transparent'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* Quick Add Resource Shortcuts */}
                  {centerTab === 'resources' && canEdit && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleAddIndividualResource('aws_instance', 'EC2 Instance', 'ec2.tf')
                        }
                        className="flex h-6 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" />
                        <span>EC2</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAddIndividualResource('aws_security_group', 'Security Group', 'security_group.tf')
                        }
                        className="flex h-6 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
                      >
                        <Shield className="h-3 w-3" />
                        <span>SG</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Sub-tab Body */}
              <div className="flex-1 overflow-y-auto p-3">
                {centerTab === 'resources' && (
                  <div className="space-y-1.5">
                    {activeModule.resources.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                        No resources in this module yet. Add a resource block from the left panel.
                      </div>
                    ) : (
                      activeModule.resources.map((res) => {
                        const selected = res.id === selectedResourceId && showInspector;
                        const fileTag = res.fileGroup || 'main.tf';
                        const resIssues = moduleIssues.filter((i) => i.targetId === res.id);
                        const hasErr = resIssues.some((i) => i.severity === 'error');
                        const hasWarn = resIssues.some((i) => i.severity === 'warning');

                        return (
                          <div
                            key={res.id}
                            data-testid={`module-resource-row-${res.resourceType}-${res.logicalName}`}
                            onClick={() => {
                              setSelectedResourceId(res.id);
                              setShowInspector(true);
                              const targetPath = `modules/${activeModule.slug}/${fileTag}`;
                              if (generatedFiles.some((f) => f.path === targetPath)) {
                                setSelectedFilePath(targetPath);
                              }
                            }}
                            className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors ${
                              selected
                                ? 'border-indigo-500 bg-indigo-500/10'
                                : 'border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-900'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <AwsResourceIcon
                                resourceType={res.resourceType}
                                className="h-4 w-4 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-medium text-slate-100">
                                    {res.displayName}
                                  </span>
                                  {res.isDataSource && (
                                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-sky-300">
                                      data
                                    </span>
                                  )}
                                  {hasErr && (
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                                  )}
                                  {!hasErr && hasWarn && (
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                                  )}
                                </div>
                                <div className="truncate font-mono text-[10.5px] text-slate-400">
                                  {res.isDataSource ? 'data.' : ''}
                                  {res.resourceType}.{res.logicalName}
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <span className="rounded border border-slate-700/80 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                                {fileTag}
                              </span>
                              {!res.isDataSource && canEdit && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${res.displayName}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeModuleResource(activeModule.id, res.id);
                                  }}
                                  className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {centerTab === 'variables' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-300">
                        Generated <code className="font-mono text-indigo-400">variables.tf</code> inputs
                      </span>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={handleSyncVariables}
                        className="flex h-7 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 text-[11px] text-slate-200 hover:bg-slate-800"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Sync from var.* refs</span>
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {activeModule.variables.map((v, idx) => (
                        <div
                          key={`${v.name}-${idx}`}
                          className="grid grid-cols-1 gap-2 rounded-md border border-slate-800 bg-slate-900/60 p-2.5 sm:grid-cols-12 sm:items-center"
                        >
                          <div className="sm:col-span-3 font-mono text-xs font-semibold text-indigo-300">
                            {v.name}
                          </div>
                          <div className="sm:col-span-2 font-mono text-[11px] text-slate-400">
                            {v.type}
                          </div>
                          <div className="sm:col-span-4 text-[11px] text-slate-400">
                            {v.description || '—'}
                          </div>
                          <div className="flex items-center justify-end gap-2 sm:col-span-3">
                            <label className="flex items-center gap-1 text-[10.5px] text-slate-400">
                              <input
                                type="checkbox"
                                disabled={!canEdit}
                                checked={v.required}
                                onChange={(e) =>
                                  updateModuleVariable(activeModule.id, idx, {
                                    ...v,
                                    required: e.target.checked,
                                  })
                                }
                              />
                              req
                            </label>
                            {!v.required && (
                              <span className="max-w-[90px] truncate font-mono text-[10px] text-emerald-400">
                                ={JSON.stringify(v.defaultValue ?? '')}
                              </span>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                aria-label={`Delete variable ${v.name}`}
                                onClick={() => removeModuleVariable(activeModule.id, idx)}
                                className="rounded p-1 text-slate-500 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {canEdit && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const clean = sanitizeTerraformId(newVarName, '');
                          if (!clean) return;
                          addModuleVariable(activeModule.id, {
                            name: clean,
                            type: newVarType,
                            description: newVarDesc.trim() || `Input variable ${clean}`,
                            required: newVarRequired,
                            defaultValue: newVarRequired
                              ? undefined
                              : newVarType === 'number'
                                ? Number(newVarDefault) || 0
                                : newVarType === 'bool'
                                  ? newVarDefault === 'true'
                                  : newVarDefault,
                          });
                          setNewVarName('');
                          setNewVarDesc('');
                          setNewVarDefault('');
                        }}
                        className="grid grid-cols-1 gap-2 rounded-md border border-dashed border-slate-700 bg-slate-900/40 p-2.5 sm:grid-cols-12"
                      >
                        <input
                          type="text"
                          value={newVarName}
                          onChange={(e) => setNewVarName(e.target.value)}
                          placeholder="var_name"
                          className="h-7 rounded border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] sm:col-span-3"
                        />
                        <select
                          value={newVarType}
                          onChange={(e) => setNewVarType(e.target.value as ModuleVariableType)}
                          className="h-7 rounded border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] sm:col-span-2"
                        >
                          <option value="string">string</option>
                          <option value="number">number</option>
                          <option value="bool">bool</option>
                          <option value="list(string)">list(string)</option>
                          <option value="map(string)">map(string)</option>
                        </select>
                        <input
                          type="text"
                          value={newVarDesc}
                          onChange={(e) => setNewVarDesc(e.target.value)}
                          placeholder="Description"
                          className="h-7 rounded border border-slate-700 bg-slate-950 px-2 text-[11px] sm:col-span-3"
                        />
                        <input
                          type="text"
                          disabled={newVarRequired}
                          value={newVarDefault}
                          onChange={(e) => setNewVarDefault(e.target.value)}
                          placeholder="Default"
                          className="h-7 rounded border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] disabled:opacity-40 sm:col-span-2"
                        />
                        <button
                          type="submit"
                          className="h-7 rounded bg-indigo-600 px-2 text-[11px] font-medium text-white hover:bg-indigo-700 sm:col-span-2"
                        >
                          + Add Var
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {centerTab === 'outputs' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-300">
                        Exported <code className="font-mono text-indigo-400">outputs.tf</code> values
                      </span>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={handleSyncOutputs}
                        className="flex h-7 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 text-[11px] text-slate-200 hover:bg-slate-800"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Auto-sync outputs</span>
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {activeModule.outputs.map((o, idx) => (
                        <div
                          key={`${o.name}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/60 p-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-emerald-400">
                                {o.name}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                ({o.type})
                              </span>
                            </div>
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={o.valueExpr}
                              onChange={(e) =>
                                updateModuleOutput(activeModule.id, idx, {
                                  ...o,
                                  valueExpr: e.target.value,
                                })
                              }
                              className="mt-1 h-7 w-72 max-w-full rounded border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] text-slate-200"
                            />
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Remove output ${o.name}`}
                              onClick={() => removeModuleOutput(activeModule.id, idx)}
                              className="rounded p-1 text-slate-500 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {canEdit && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const clean = sanitizeTerraformId(newOutName, '');
                          if (!clean || !newOutExpr.trim()) return;
                          addModuleOutput(activeModule.id, {
                            name: clean,
                            type: newOutType,
                            valueExpr: newOutExpr.trim(),
                            description: newOutDesc.trim() || `Exported ${clean}`,
                          });
                          setNewOutName('');
                          setNewOutExpr('');
                          setNewOutDesc('');
                        }}
                        className="grid grid-cols-1 gap-2 rounded-md border border-dashed border-slate-700 bg-slate-900/40 p-2.5 sm:grid-cols-12"
                      >
                        <input
                          type="text"
                          value={newOutName}
                          onChange={(e) => setNewOutName(e.target.value)}
                          placeholder="output_name"
                          className="h-7 rounded border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] sm:col-span-3"
                        />
                        <input
                          type="text"
                          value={newOutExpr}
                          onChange={(e) => setNewOutExpr(e.target.value)}
                          placeholder="aws_instance.my_instance[*].id"
                          className="h-7 rounded border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] sm:col-span-4"
                        />
                        <input
                          type="text"
                          value={newOutDesc}
                          onChange={(e) => setNewOutDesc(e.target.value)}
                          placeholder="Description"
                          className="h-7 rounded border border-slate-700 bg-slate-950 px-2 text-[11px] sm:col-span-3"
                        />
                        <button
                          type="submit"
                          className="h-7 rounded bg-indigo-600 px-2 text-[11px] font-medium text-white hover:bg-indigo-700 sm:col-span-2"
                        >
                          + Output
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {centerTab === 'scripts' && (
                  <div className="space-y-3">
                    {auxiliaryEntries.map(([fileName, content]) => (
                      <div key={fileName} className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-indigo-300">
                            <Terminal className="h-3.5 w-3.5" />
                            modules/{activeModule.slug}/{fileName}
                          </span>
                          <span className="text-[10.5px] text-slate-400">
                            Referenced via <code className="font-mono">file(&quot;$&#123;path.module&#125;/{fileName}&quot;)</code>
                          </span>
                        </div>
                        <textarea
                          rows={12}
                          disabled={!canEdit}
                          data-testid={`aux-script-editor-${fileName}`}
                          value={content}
                          onChange={(e) =>
                            updateModuleAuxiliaryFile(activeModule.id, fileName, e.target.value)
                          }
                          className="w-full rounded-md border border-slate-700 bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </main>

        {/* RIGHT PANEL: Resource Inspector */}
        {activeModule && showInspector && draftResource && committedResource && (
          <ModuleResourceInspector
            activeModule={activeModule}
            resource={draftResource}
            committedResource={committedResource}
            canEdit={canEdit}
            onLivePatch={handleInspectorLivePatch}
            onSave={handleInspectorSave}
            onReset={handleInspectorReset}
            onClose={() => setShowInspector(false)}
            onConvertToVariable={handleConvertToVariable}
          />
        )}
      </div>

      {/* BOTTOM PANEL: Live Monaco HCL Editor */}
      {activeModule && (
        <section
          data-testid="module-hcl-bottom-panel"
          className="flex shrink-0 flex-col border-t border-slate-800 bg-slate-900"
          style={{ height: editorExpanded ? `${editorHeight}px` : '36px' }}
        >
          {/* Editor Header & Tabs */}
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-2">
            <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
              <button
                type="button"
                onClick={() => setEditorExpanded((v) => !v)}
                aria-label={editorExpanded ? 'Collapse HCL editor' : 'Expand HCL editor'}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                {editorExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </button>
              <span className="mr-1 shrink-0 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                HCL
              </span>
              {generatedFiles.map((f) => {
                const fileName = f.path.replace(`modules/${activeModule.slug}/`, '');
                const active = f.path === activeFile?.path;
                const edited = typeof activeModule.manualHclOverrides?.[f.path] === 'string';
                return (
                  <button
                    key={f.path}
                    type="button"
                    data-testid={`hcl-tab-${fileName}`}
                    onClick={() => {
                      setSelectedFilePath(f.path);
                      setEditorExpanded(true);
                    }}
                    className={`flex h-6 shrink-0 items-center gap-1 rounded px-1.5 font-mono text-[10.5px] transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    }`}
                  >
                    <FileCode2 className="h-2.5 w-2.5 opacity-80" />
                    <span>{fileName}</span>
                    {edited && (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Manual override active" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {editorExpanded && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditorHeight((h) => (h < 360 ? 380 : 250))}
                    className="hidden h-6 items-center gap-1 rounded border border-slate-700 px-1.5 text-[10px] text-slate-400 hover:text-slate-200 sm:flex"
                  >
                    <Layers className="h-3 w-3" />
                    <span>{editorHeight < 360 ? 'Tall' : 'Normal'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="flex h-6 items-center gap-1 rounded border border-slate-700 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadActiveFile}
                    className="flex h-6 items-center gap-1 rounded border border-slate-700 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" />
                    <span>File</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Conflict / Manual Override Banner */}
          {editorExpanded && hasManualOverride && activeFile && (
            <div
              data-testid="hcl-manual-override-banner"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-950/40 px-3 py-1.5 text-[11px] text-amber-200"
            >
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {hasConflictWithVisual
                    ? 'Conflict: Resource configuration changed while manual HCL edit is active. Manual edit is preserved.'
                    : 'Manual HCL edit active for this file — visual changes will not silently overwrite it.'}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCompare((v) => !v)}
                  className="flex items-center gap-1 rounded border border-amber-500/40 px-2 py-0.5 text-[10.5px] hover:bg-amber-500/20"
                >
                  <GitCompare className="h-3 w-3" />
                  <span>{showCompare ? 'Hide Compare' : 'Compare'}</span>
                </button>
                <button
                  type="button"
                  data-testid="accept-generated-hcl-btn"
                  onClick={() => {
                    clearModuleManualHclOverride(activeModule.id, activeFile.path);
                    setShowCompare(false);
                  }}
                  className="rounded bg-amber-600 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-amber-700"
                >
                  Accept Generated
                </button>
              </div>
            </div>
          )}

          {/* Monaco Code Editor */}
          {editorExpanded && activeFile && (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <div className="min-w-0 flex-1">
                <ErrorBoundary areaName="Monaco HCL Editor">
                  <Editor
                    height="100%"
                    language={editorLanguage}
                    theme={theme === 'dark' ? 'vs-dark' : 'vs'}
                    value={displayedCode}
                    onChange={(val) => {
                      if (typeof val === 'string' && activeFile) {
                        if (val === activeFile.content) {
                          clearModuleManualHclOverride(activeModule.id, activeFile.path);
                        } else {
                          setModuleManualHclOverride(
                            activeModule.id,
                            activeFile.path,
                            val,
                            activeFile.content
                          );
                        }
                      }
                    }}
                    options={{
                      readOnly: !canEdit,
                      minimap: { enabled: false },
                      fontSize: 12,
                      lineNumbers: 'on',
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      tabSize: 2,
                      wordWrap: 'off',
                    }}
                  />
                </ErrorBoundary>
              </div>

              {showCompare && hasManualOverride && (
                <div className="w-1/2 overflow-auto border-l border-slate-700 bg-slate-950 p-3">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                    Latest Generated HCL (read-only)
                  </div>
                  <pre className="font-mono text-[11px] leading-relaxed text-slate-300">
                    {activeFile.content}
                  </pre>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Generate Module Folder Modal */}
      {showFolderPreview && activeModule && (
        <ModuleFolderPreviewModal
          mod={activeModule}
          activeEnvSlug={activeEnv?.slug}
          onClose={() => setShowFolderPreview(false)}
          onUseInEnvironment={() => {
            setShowFolderPreview(false);
            onOpenUseModule(activeModule.id);
          }}
        />
      )}

      {/* Create Blank Custom Module Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create custom Terraform module"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleCreateCustomModule}
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Create Custom Module</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-300">Module Name</label>
              <input
                type="text"
                required
                value={newModName}
                onChange={(e) => setNewModName(e.target.value)}
                placeholder="Payments Worker App"
                className="h-8 w-full rounded border border-slate-700 bg-slate-950 px-2.5 text-xs text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">Folder Slug</label>
                <input
                  type="text"
                  value={newModSlug}
                  onChange={(e) => setNewModSlug(e.target.value)}
                  placeholder="payments-worker"
                  className="h-8 w-full rounded border border-slate-700 bg-slate-950 px-2.5 font-mono text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">Category</label>
                <select
                  value={newModCategory}
                  onChange={(e) => setNewModCategory(e.target.value as ModuleCategory)}
                  className="h-8 w-full rounded border border-slate-700 bg-slate-950 px-2 text-xs text-slate-100"
                >
                  <option value="custom">Custom</option>
                  <option value="ec2">EC2</option>
                  <option value="vpc">VPC</option>
                  <option value="rds">RDS</option>
                  <option value="s3">S3</option>
                  <option value="security_group">Security Group</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-300">Description</label>
              <textarea
                rows={2}
                value={newModDesc}
                onChange={(e) => setNewModDesc(e.target.value)}
                placeholder="Describe what infrastructure resources this module manages."
                className="w-full rounded border border-slate-700 bg-slate-950 p-2 text-xs text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="h-8 rounded border border-slate-700 px-3 text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-8 rounded bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Create Module
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
