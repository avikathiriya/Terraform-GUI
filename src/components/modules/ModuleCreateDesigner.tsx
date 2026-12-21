import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  FileCode2,
  GitCommit,
  Plus,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
} from 'lucide-react';
import { AWS_RESOURCE_CATALOG } from '../../core/aws-catalog';
import { getRolePermissions } from '../../core/git-manager';
import { generateModuleFiles, validateModuleDefinition } from '../../core/module-hcl';
import { createDefaultModuleResourceConfig } from '../../core/module-resource-schema';
import type {
  ModuleCategory,
  ModuleResourceSpec,
  ModuleVariableType,
  TerraformModule,
} from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';
import { ModuleResourceInspector } from './ModuleResourceInspector';

const AWS_RESOURCE_DEFINITIONS = Object.values(AWS_RESOURCE_CATALOG);

const MODULE_CATEGORIES: Array<{ value: ModuleCategory; label: string }> = [
  { value: 'vpc', label: 'VPC Module' },
  { value: 'ec2', label: 'EC2 Module' },
  { value: 'rds', label: 'RDS Module' },
  { value: 'security_group', label: 'Security Group Module' },
  { value: 's3', label: 'S3 Module' },
  { value: 'subnet', label: 'Subnet Module' },
  { value: 'alb', label: 'Load Balancer Module' },
  { value: 'custom', label: 'Custom Module' },
];

const VAR_TYPES: ModuleVariableType[] = [
  'string',
  'number',
  'bool',
  'list(string)',
  'map(string)',
  'object',
];

export function ModuleCreateDesigner() {
  const modules = useStudioStore((s) => s.modules);
  const workspaceRole = useStudioStore((s) => s.workspaceRole);
  const createModule = useStudioStore((s) => s.createModule);
  const updateModule = useStudioStore((s) => s.updateModule);
  const duplicateModule = useStudioStore((s) => s.duplicateModule);
  const archiveModule = useStudioStore((s) => s.archiveModule);
  const deleteModule = useStudioStore((s) => s.deleteModule);
  const addModuleVariable = useStudioStore((s) => s.addModuleVariable);
  const removeModuleVariable = useStudioStore((s) => s.removeModuleVariable);
  const addModuleOutput = useStudioStore((s) => s.addModuleOutput);
  const removeModuleOutput = useStudioStore((s) => s.removeModuleOutput);
  const addModuleResource = useStudioStore((s) => s.addModuleResource);
  const updateModuleResource = useStudioStore((s) => s.updateModuleResource);
  const removeModuleResource = useStudioStore((s) => s.removeModuleResource);
  const publishModuleVersion = useStudioStore((s) => s.publishModuleVersion);
  const saveWorkspaceSnapshot = useStudioStore((s) => s.saveWorkspaceSnapshot);

  const perms = getRolePermissions(workspaceRole);

  const [selectedId, setSelectedId] = useState<string>(modules[0]?.id ?? '');
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);
  const [committedByKey, setCommittedByKey] = useState<Record<string, ModuleResourceSpec>>({});
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [showNewForm, setShowNewForm] = useState(false);

  // Create Module modal/inline state
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newCategory, setNewCategory] = useState<ModuleCategory>('vpc');
  const [newDesc, setNewDesc] = useState('');

  // Add Variable form
  const [varName, setVarName] = useState('');
  const [varType, setVarType] = useState<ModuleVariableType>('string');
  const [varDesc, setVarDesc] = useState('');
  const [varRequired, setVarRequired] = useState(true);
  const [varDefault, setVarDefault] = useState('');
  const [varSensitive, setVarSensitive] = useState(false);

  // Add Output form
  const [outName, setOutName] = useState('');
  const [outType, setOutType] = useState<ModuleVariableType>('string');
  const [outExpr, setOutExpr] = useState('');
  const [outDesc, setOutDesc] = useState('');

  // Add Resource form
  const [resType, setResType] = useState('aws_vpc');
  const [resLogical, setResLogical] = useState('main');

  // Version publish form
  const [nextVersion, setNextVersion] = useState('');
  const [versionLog, setVersionLog] = useState('');

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return modules.filter((m) => {
      if (!showArchived && m.archived) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.slug.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });
  }, [modules, search, showArchived]);

  const activeModule: TerraformModule | undefined =
    modules.find((m) => m.id === selectedId) ?? filteredModules[0];

  const selectedResource = useMemo(() => {
    if (!activeModule || !selectedResourceId) return null;
    return activeModule.resources.find((r) => r.id === selectedResourceId) ?? null;
  }, [activeModule, selectedResourceId]);

  const committedResource = useMemo(() => {
    if (!activeModule || !selectedResource) return null;
    const key = `${activeModule.id}:${selectedResource.id}`;
    return committedByKey[key] ?? selectedResource;
  }, [activeModule, selectedResource, committedByKey]);

  const ensureCommittedBaseline = (modId: string, res: ModuleResourceSpec) => {
    const key = `${modId}:${res.id}`;
    setCommittedByKey((prev) => (prev[key] ? prev : { ...prev, [key]: structuredClone(res) }));
  };

  const handleSelectResource = (modId: string, res: ModuleResourceSpec) => {
    ensureCommittedBaseline(modId, res);
    setSelectedResourceId(res.id);
  };

  const handleLivePatchResource = (
    resourceId: string,
    patch: Partial<ModuleResourceSpec>
  ) => {
    if (!activeModule) return;
    const current = activeModule.resources.find((r) => r.id === resourceId);
    if (current) {
      ensureCommittedBaseline(activeModule.id, current);
    }
    updateModuleResource(activeModule.id, resourceId, patch);
  };

  const handleSaveResource = (resourceId: string): boolean => {
    if (!activeModule) return false;
    const current = activeModule.resources.find((r) => r.id === resourceId);
    if (!current) return false;
    const key = `${activeModule.id}:${resourceId}`;
    setCommittedByKey((prev) => ({
      ...prev,
      [key]: structuredClone(current),
    }));
    saveWorkspaceSnapshot();
    return true;
  };

  const handleResetResource = (resourceId: string) => {
    if (!activeModule) return;
    const key = `${activeModule.id}:${resourceId}`;
    const baseline = committedByKey[key];
    if (!baseline) return;
    updateModuleResource(activeModule.id, resourceId, {
      logicalName: baseline.logicalName,
      displayName: baseline.displayName,
      config: structuredClone(baseline.config),
    });
  };

  const generatedFiles = useMemo(() => {
    if (!activeModule) return [];
    return generateModuleFiles(activeModule);
  }, [activeModule]);

  const issues = useMemo(() => {
    if (!activeModule) return [];
    return validateModuleDefinition(activeModule);
  }, [activeModule]);

  const errorIssues = useMemo(
    () => issues.filter((i) => i.severity === 'error'),
    [issues]
  );
  const warningIssues = useMemo(
    () => issues.filter((i) => i.severity === 'warning'),
    [issues]
  );

  const activeFile = generatedFiles[selectedFileIndex] ?? generatedFiles[0];

  const handleCreateModule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canEditCanvasOrModules) return;
    const id = createModule({
      name: newName,
      slug: newSlug,
      category: newCategory,
      description: newDesc,
    });
    setSelectedId(id);
    setSelectedResourceId(null);
    setNewName('');
    setNewSlug('');
    setNewDesc('');
    setShowNewForm(false);
  };

  const handleAddVar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule || !varName.trim() || !perms.canEditCanvasOrModules) return;
    let parsedDefault: unknown = undefined;
    if (!varRequired && varDefault.trim()) {
      if (varType === 'number') parsedDefault = Number(varDefault);
      else if (varType === 'bool') parsedDefault = varDefault.trim() === 'true';
      else if (varType === 'list(string)') {
        parsedDefault = varDefault.split(',').map((s) => s.trim()).filter(Boolean);
      } else {
        parsedDefault = varDefault;
      }
    }
    addModuleVariable(activeModule.id, {
      name: varName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      type: varType,
      description: varDesc.trim(),
      required: varRequired,
      defaultValue: parsedDefault,
      sensitive: varSensitive,
    });
    setVarName('');
    setVarDesc('');
    setVarDefault('');
    setVarSensitive(false);
  };

  const handleAddOut = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule || !outName.trim() || !perms.canEditCanvasOrModules) return;
    addModuleOutput(activeModule.id, {
      name: outName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      type: outType,
      description: outDesc.trim(),
      valueExpr: outExpr.trim() || '""',
    });
    setOutName('');
    setOutExpr('');
    setOutDesc('');
  };

  const handleAddRes = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule || !resLogical.trim() || !perms.canEditCanvasOrModules) return;
    const cleanLogical =
      resLogical.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'resource';
    const def = AWS_RESOURCE_DEFINITIONS.find((d) => d.type === resType);
    const defaultCfg = createDefaultModuleResourceConfig(resType, cleanLogical);
    const newSpec: Omit<ModuleResourceSpec, 'id'> = {
      resourceType: resType,
      logicalName: cleanLogical,
      displayName: def?.label ?? resType,
      config: defaultCfg,
    };
    const newId = addModuleResource(activeModule.id, newSpec);
    setCommittedByKey((prev) => ({
      ...prev,
      [`${activeModule.id}:${newId}`]: { ...structuredClone(newSpec), id: newId },
    }));
    setSelectedResourceId(newId);
    setResLogical('secondary');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden">
      {/* Left Rail: Reusable Module Catalog */}
      <aside className="flex w-68 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 p-3 space-y-2 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Module Library ({filteredModules.length})
            </span>
            <button
              type="button"
              disabled={!perms.canEditCanvasOrModules}
              data-testid="create-module-open-btn"
              onClick={() => setShowNewForm((v) => !v)}
              className="flex h-7 items-center gap-1 rounded bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Module</span>
            </button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search modules..."
              className="h-7 w-full rounded border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            <span>Show archived modules</span>
          </label>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredModules.map((mod) => {
            const active = mod.id === activeModule?.id;
            return (
              <button
                key={mod.id}
                type="button"
                data-testid={`module-list-item-${mod.slug}`}
                onClick={() => {
                  setSelectedId(mod.id);
                  setSelectedResourceId(null);
                }}
                className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-indigo-500/60 bg-indigo-50 dark:bg-indigo-500/15'
                    : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {mod.name}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                    v{mod.currentVersion}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[10.5px] text-slate-500">
                  <span className="font-mono">modules/{mod.slug}</span>
                  <span>
                    {mod.variables.length}v · {mod.outputs.length}o
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Editor + Live Module HCL Preview */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-slate-50 p-4 space-y-4 dark:bg-slate-950">
        {showNewForm && (
          <form
            onSubmit={handleCreateModule}
            data-testid="create-module-form"
            className="rounded-lg border border-indigo-500/40 bg-white p-4 space-y-3 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Create New Reusable Terraform Module
              </h2>
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Module Name *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Enterprise VPC Module"
                  className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Directory Slug (`modules/&lt;slug&gt;`)
                </label>
                <input
                  type="text"
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  placeholder="custom-vpc"
                  className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Category
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ModuleCategory)}
                  className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {MODULE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Description
              </label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Multi-AZ VPC with public/private subnets and IGW"
                className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                className="h-8 rounded bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Create Module Blueprint
              </button>
            </div>
          </form>
        )}

        {!activeModule ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
            Select or create a Terraform module to design resources, variables, outputs, and HCL.
          </div>
        ) : (
          <>
            {/* Module Header & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    disabled={!perms.canEditCanvasOrModules}
                    value={activeModule.name}
                    onChange={(e) => updateModule(activeModule.id, { name: e.target.value })}
                    className="h-7 rounded border border-transparent bg-transparent px-1 font-display text-sm font-semibold text-slate-900 hover:border-slate-300 focus:border-indigo-500 focus:bg-slate-50 focus:outline-none dark:text-slate-100 dark:focus:bg-slate-950"
                  />
                  <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-500">
                    v{activeModule.currentVersion}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    modules/{activeModule.slug}/
                  </span>
                </div>
                <p className="px-1 text-xs text-slate-500 dark:text-slate-400">
                  {activeModule.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!perms.canEditCanvasOrModules}
                  onClick={() => {
                    const id = duplicateModule(activeModule.id);
                    if (id) {
                      setSelectedId(id);
                      setSelectedResourceId(null);
                    }
                  }}
                  className="flex h-7 items-center gap-1 rounded border border-slate-200 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Copy className="h-3 w-3" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  disabled={!perms.canEditCanvasOrModules}
                  onClick={() => archiveModule(activeModule.id, !activeModule.archived)}
                  className="flex h-7 items-center gap-1 rounded border border-slate-200 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Archive className="h-3 w-3" />
                  <span>{activeModule.archived ? 'Restore' : 'Archive'}</span>
                </button>
                <button
                  type="button"
                  disabled={!perms.canEditCanvasOrModules}
                  onClick={() => deleteModule(activeModule.id)}
                  className="flex h-7 items-center gap-1 rounded border border-red-300/70 px-2.5 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:border-red-900/70 dark:text-red-400 dark:hover:bg-red-950/40 disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            {/* Validation Status */}
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              {issues.length === 0 ? (
                <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    Module schema valid · Generates {generatedFiles.length} standard files under{' '}
                    <code className="font-mono">modules/{activeModule.slug}/</code>
                  </span>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  {errorIssues.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-red-600 dark:text-red-400">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      {errorIssues.map((iss, idx) => (
                        <span key={`err-${idx}`}>{iss.message}</span>
                      ))}
                    </div>
                  )}
                  {warningIssues.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-amber-600 dark:text-amber-300">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      {warningIssues.map((iss, idx) => (
                        <span key={`warn-${idx}`}>{iss.message}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Designer Sections: Resources | Variables | Outputs */}
            <div
              className={`grid gap-4 ${
                selectedResource
                  ? 'grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3'
                  : 'grid-cols-1 xl:grid-cols-3'
              }`}
            >
              {/* Resources */}
              <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    1. Module Resources ({activeModule.resources.length})
                  </h3>
                  <span className="shrink-0 whitespace-nowrap text-[10px] text-slate-400">
                    Click to edit
                  </span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {activeModule.resources.map((r) => {
                    const isSelected = r.id === selectedResource?.id;
                    const key = `${activeModule.id}:${r.id}`;
                    const baseline = committedByKey[key];
                    const isDirty =
                      baseline !== undefined &&
                      (baseline.logicalName !== r.logicalName ||
                        baseline.displayName !== r.displayName ||
                        JSON.stringify(baseline.config) !== JSON.stringify(r.config));

                    return (
                      <div
                        key={r.id}
                        className={`flex items-center justify-between gap-1.5 rounded border px-2 py-1.5 text-xs transition-colors ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500/40 dark:border-indigo-500 dark:bg-indigo-500/15'
                            : 'border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          data-testid={`module-resource-item-${r.resourceType}-${r.logicalName}`}
                          aria-pressed={isSelected}
                          onClick={() => handleSelectResource(activeModule.id, r)}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left focus:outline-none"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-mono text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                {r.resourceType}.{r.logicalName}
                              </span>
                              {isDirty && (
                                <span
                                  title="Unsaved changes"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                                />
                              )}
                            </div>
                            <div className="truncate text-[10.5px] text-slate-500">
                              {r.displayName}
                            </div>
                          </div>
                          <SlidersHorizontal
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isSelected ? 'text-indigo-500' : 'text-slate-400'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          disabled={!perms.canEditCanvasOrModules}
                          aria-label={`Remove ${r.resourceType}.${r.logicalName}`}
                          onClick={() => {
                            removeModuleResource(activeModule.id, r.id);
                            if (selectedResourceId === r.id) {
                              setSelectedResourceId(null);
                            }
                            setCommittedByKey((prev) => {
                              const copy = { ...prev };
                              delete copy[key];
                              return copy;
                            });
                          }}
                          className="shrink-0 p-1 text-slate-400 hover:text-red-500 disabled:opacity-40"
                          title="Remove resource"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <form onSubmit={handleAddRes} className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <div className="flex min-w-0 gap-1.5">
                    <select
                      value={resType}
                      onChange={(e) => setResType(e.target.value)}
                      className="h-7 w-0 min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    >
                      {AWS_RESOURCE_DEFINITIONS.map((d) => (
                        <option key={d.type} value={d.type}>
                          {d.type}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={resLogical}
                      onChange={(e) => setResLogical(e.target.value)}
                      placeholder="logical_name"
                      className="h-7 w-20 sm:w-24 shrink-0 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!perms.canEditCanvasOrModules}
                    className="flex h-7 w-full items-center justify-center gap-1 rounded bg-slate-800 text-[11px] font-medium text-white hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Resource Block</span>
                  </button>
                </form>
              </section>

              {/* Variables */}
              <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  2. Input Variables (`variables.tf`)
                </h3>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {activeModule.variables.map((v, idx) => (
                    <div
                      key={`${v.name}-${idx}`}
                      className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                            {v.name}
                          </span>
                          <span className="rounded bg-slate-200 px-1 text-[10px] font-mono dark:bg-slate-800">
                            {v.type}
                          </span>
                          {v.required && (
                            <span className="text-[10px] font-medium text-amber-500">req</span>
                          )}
                          {v.sensitive && (
                            <span className="text-[10px] font-medium text-red-400">secret</span>
                          )}
                        </div>
                        <div className="truncate text-[10.5px] text-slate-500">{v.description}</div>
                      </div>
                      <button
                        type="button"
                        disabled={!perms.canEditCanvasOrModules}
                        onClick={() => removeModuleVariable(activeModule.id, idx)}
                        className="p-1 text-slate-400 hover:text-red-500 disabled:opacity-40"
                        title="Remove variable"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddVar} className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={varName}
                      onChange={(e) => setVarName(e.target.value)}
                      placeholder="var_name"
                      className="h-7 w-full min-w-0 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                    <select
                      value={varType}
                      onChange={(e) => setVarType(e.target.value as ModuleVariableType)}
                      className="h-7 w-full min-w-0 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    >
                      {VAR_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={varDesc}
                    onChange={(e) => setVarDesc(e.target.value)}
                    placeholder="Variable description"
                    className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  />
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={varRequired}
                        onChange={(e) => setVarRequired(e.target.checked)}
                      />
                      <span>Required</span>
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={varSensitive}
                        onChange={(e) => setVarSensitive(e.target.checked)}
                      />
                      <span>Sensitive</span>
                    </label>
                    {!varRequired && (
                      <input
                        type="text"
                        value={varDefault}
                        onChange={(e) => setVarDefault(e.target.value)}
                        placeholder="Default value"
                        className="h-6 flex-1 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={!perms.canEditCanvasOrModules}
                    className="flex h-7 w-full items-center justify-center gap-1 rounded bg-slate-800 text-[11px] font-medium text-white hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Input Variable</span>
                  </button>
                </form>
              </section>

              {/* Outputs & Versioning */}
              <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  3. Outputs (`outputs.tf`) &amp; Releases
                </h3>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {activeModule.outputs.map((o, idx) => (
                    <div
                      key={`${o.name}-${idx}`}
                      className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                          {o.name} ({o.type})
                        </div>
                        <div className="font-mono truncate text-[10px] text-slate-500">
                          = {o.valueExpr}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!perms.canEditCanvasOrModules}
                        onClick={() => removeModuleOutput(activeModule.id, idx)}
                        className="p-1 text-slate-400 hover:text-red-500 disabled:opacity-40"
                        title="Remove output"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddOut} className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={outName}
                      onChange={(e) => setOutName(e.target.value)}
                      placeholder="output_name"
                      className="h-7 w-full min-w-0 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                    <select
                      value={outType}
                      onChange={(e) => setOutType(e.target.value as ModuleVariableType)}
                      className="h-7 w-full min-w-0 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    >
                      {VAR_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={outExpr}
                    onChange={(e) => setOutExpr(e.target.value)}
                    placeholder="Value expr (e.g. aws_vpc.main.id)"
                    className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={!perms.canEditCanvasOrModules}
                    className="flex h-7 w-full items-center justify-center gap-1 rounded bg-slate-800 text-[11px] font-medium text-white hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Module Output</span>
                  </button>
                </form>

                {/* Publish New Module Version */}
                <div className="border-t border-slate-200 pt-2.5 space-y-1.5 dark:border-slate-800">
                  <div className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    <Tag className="h-3 w-3 text-indigo-500" />
                    <span>Tag New Version (History: {activeModule.versions.length})</span>
                  </div>
                  <div className="flex min-w-0 gap-1.5">
                    <input
                      type="text"
                      value={nextVersion}
                      onChange={(e) => setNextVersion(e.target.value)}
                      placeholder="1.3.0"
                      className="h-7 w-14 shrink-0 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      type="text"
                      value={versionLog}
                      onChange={(e) => setVersionLog(e.target.value)}
                      placeholder="Release changelog"
                      className="h-7 w-0 min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-2 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      disabled={!perms.canEditCanvasOrModules || !nextVersion.trim()}
                      onClick={() => {
                        publishModuleVersion(activeModule.id, nextVersion, versionLog);
                        setNextVersion('');
                        setVersionLog('');
                      }}
                      className="flex h-7 shrink-0 items-center gap-1 rounded bg-emerald-600 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <GitCommit className="h-3 w-3" />
                      <span>Tag</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Generated Module HCL Preview Tabs */}
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-100/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
                {generatedFiles.map((f, idx) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedFileIndex(idx)}
                    className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                      idx === selectedFileIndex
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FileCode2 className="h-3 w-3" />
                    <span>{f.path.replace(`modules/${activeModule.slug}/`, '')}</span>
                  </button>
                ))}
              </div>
              <pre
                data-testid="module-hcl-preview"
                className="max-h-72 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200"
              >
                {activeFile?.content ?? ''}
              </pre>
            </div>
          </>
        )}
      </div>

      {/* Right-Side Resource Configuration Inspector */}
      {activeModule && selectedResource && committedResource && (
        <ModuleResourceInspector
          key={selectedResource.id}
          activeModule={activeModule}
          resource={selectedResource}
          committedResource={committedResource}
          canEdit={perms.canEditCanvasOrModules}
          onLivePatch={handleLivePatchResource}
          onSave={handleSaveResource}
          onReset={handleResetResource}
          onClose={() => setSelectedResourceId(null)}
        />
      )}
    </div>
  );
}
