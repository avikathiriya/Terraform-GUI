import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCode2,
  Link2,
  Plus,
  Search,
  Trash2,
  Unlink,
} from 'lucide-react';
import { getSuggestedEnvCallName } from '../../core/component-templates';
import { getRolePermissions } from '../../core/git-manager';
import {
  areModuleTypesCompatible,
  generateEnvironmentFiles,
  generateModuleVariablesTf,
  parseOutputsTf,
  parseVariablesTf,
  validateEnvironmentModules,
  generateModuleOutputsTf,
} from '../../core/module-hcl';
import type { ModuleOutputDef } from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';

export function ModuleEnvironmentComposer() {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const modules = useStudioStore((s) => s.modules);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const workspaceRole = useStudioStore((s) => s.workspaceRole);

  const addModuleInstanceToEnv = useStudioStore((s) => s.addModuleInstanceToEnv);
  const setActiveEnvironment = useStudioStore((s) => s.setActiveEnvironment);
  const updateModuleInstanceInput = useStudioStore((s) => s.updateModuleInstanceInput);
  const updateModuleInstanceVersion = useStudioStore((s) => s.updateModuleInstanceVersion);
  const connectModuleOutputToInput = useStudioStore((s) => s.connectModuleOutputToInput);
  const disconnectModuleInput = useStudioStore((s) => s.disconnectModuleInput);
  const removeModuleInstanceFromEnv = useStudioStore((s) => s.removeModuleInstanceFromEnv);

  const perms = getRolePermissions(workspaceRole);
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const projectEnvs = environments.filter((e) => e.projectId === activeProject?.id);
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);

  const [moduleSearch, setModuleSearch] = useState('');
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>('');
  const [addCallNames, setAddCallNames] = useState<Record<string, string>>({});
  const [addError, setAddError] = useState<string | null>(null);
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [envFileIdx, setEnvFileIdx] = useState(0);

  const availableModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    return modules.filter((m) => {
      if (m.archived) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.slug.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });
  }, [modules, moduleSearch]);

  const instances = activeEnv?.moduleInstances ?? [];
  const selectedInstance =
    instances.find((i) => i.id === selectedInstanceId) ?? instances[0];
  const selectedMod = selectedInstance
    ? modules.find((m) => m.id === selectedInstance.moduleId)
    : undefined;

  // Parse variables directly from generated variables.tf for authoritative dynamic form
  const parsedVariables = useMemo(() => {
    if (!selectedMod) return [];
    const hcl = generateModuleVariablesTf(selectedMod.variables);
    return parseVariablesTf(hcl);
  }, [selectedMod]);

  // Collect all outputs exposed by OTHER modules in the active environment via parsed outputs.tf
  const availableUpstreamOutputs = useMemo(() => {
    if (!selectedInstance) return [];
    const items: Array<{
      instanceId: string;
      callName: string;
      output: ModuleOutputDef;
    }> = [];
    for (const inst of instances) {
      if (inst.id === selectedInstance.id) continue;
      const mod = modules.find((m) => m.id === inst.moduleId);
      if (!mod) continue;
      const parsedOuts = parseOutputsTf(generateModuleOutputsTf(mod.outputs));
      for (const out of parsedOuts) {
        items.push({
          instanceId: inst.id,
          callName: inst.callName,
          output: out,
        });
      }
    }
    return items;
  }, [instances, modules, selectedInstance]);

  const envFiles = useMemo(() => {
    if (!activeProject || !activeEnv) return [];
    return generateEnvironmentFiles(activeProject, activeEnv, modules);
  }, [activeProject, activeEnv, modules]);

  const envIssues = useMemo(() => {
    if (!activeEnv) return [];
    return validateEnvironmentModules(activeEnv, modules);
  }, [activeEnv, modules]);

  if (!activeProject || !activeEnv) {
    return <div className="p-6 text-xs text-slate-500">Select an active environment.</div>;
  }

  const handleAddModuleToEnv = (modId: string) => {
    setAddError(null);
    const mod = modules.find((m) => m.id === modId);
    if (!mod) return;
    const defaultCall = getSuggestedEnvCallName(activeEnv, mod);
    const chosenCall = addCallNames[modId]?.trim() || defaultCall;
    const res = addModuleInstanceToEnv(activeEnv.id, modId, chosenCall);
    if (!res.ok) {
      setAddError(res.error || 'Could not add module.');
      return;
    }
    if (res.id) setSelectedInstanceId(res.id);
    setAddCallNames((prev) => ({ ...prev, [modId]: '' }));
  };

  // Detect optional VPC auto-wiring suggestion for selected module instance
  const vpcOutputCandidate = availableUpstreamOutputs.find(
    (u) => u.output.name === 'vpc_id'
  );
  const subnetOutputCandidate = availableUpstreamOutputs.find(
    (u) => u.output.name === 'private_subnet_ids' || u.output.name === 'public_subnet_ids'
  );
  const canAutoWireNetwork = Boolean(
    selectedInstance &&
      selectedMod &&
      ((parsedVariables.some((v) => v.name === 'vpc_id') &&
        !selectedInstance.inputConnections?.vpc_id &&
        vpcOutputCandidate) ||
        (parsedVariables.some((v) => v.name === 'subnet_id') &&
          !selectedInstance.inputConnections?.subnet_id &&
          subnetOutputCandidate))
  );

  const handleAutoWireNetwork = () => {
    if (!selectedInstance) return;
    if (vpcOutputCandidate && parsedVariables.some((v) => v.name === 'vpc_id')) {
      connectModuleOutputToInput(activeEnv.id, selectedInstance.id, 'vpc_id', {
        sourceInstanceId: vpcOutputCandidate.instanceId,
        sourceModuleCallName: vpcOutputCandidate.callName,
        sourceOutputName: vpcOutputCandidate.output.name,
        expression: `module.${vpcOutputCandidate.callName}.${vpcOutputCandidate.output.name}`,
      });
    }
    if (subnetOutputCandidate && parsedVariables.some((v) => v.name === 'subnet_id')) {
      const isList = subnetOutputCandidate.output.type === 'list(string)';
      connectModuleOutputToInput(activeEnv.id, selectedInstance.id, 'subnet_id', {
        sourceInstanceId: subnetOutputCandidate.instanceId,
        sourceModuleCallName: subnetOutputCandidate.callName,
        sourceOutputName: subnetOutputCandidate.output.name,
        indexOrKey: isList ? '0' : undefined,
        expression: isList
          ? `module.${subnetOutputCandidate.callName}.${subnetOutputCandidate.output.name}[0]`
          : `module.${subnetOutputCandidate.callName}.${subnetOutputCandidate.output.name}`,
      });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Rail: Reusable Module Browser */}
      <aside className="flex w-68 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 p-3 space-y-2 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Add Module to {activeEnv.slug.toUpperCase()}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={moduleSearch}
              onChange={(e) => setModuleSearch(e.target.value)}
              placeholder="Search reusable modules..."
              className="h-7 w-full rounded border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          {addError && (
            <div className="rounded bg-red-500/10 px-2 py-1 text-[11px] text-red-500">
              {addError}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-2">
          {availableModules.map((mod) => {
            const suggestedCall = getSuggestedEnvCallName(activeEnv, mod);
            return (
              <div
                key={mod.id}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {mod.name}
                      </span>
                      {mod.isComponentModule && (
                        <span className="shrink-0 rounded bg-indigo-500/20 px-1 py-0.5 text-[9px] font-medium text-indigo-300">
                          Component
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-500">
                      modules/{mod.slug} · v{mod.currentVersion}
                    </div>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={addCallNames[mod.id] ?? ''}
                    onChange={(e) =>
                      setAddCallNames((p) => ({ ...p, [mod.id]: e.target.value }))
                    }
                    placeholder={suggestedCall}
                    className="h-7 flex-1 rounded border border-slate-200 bg-white px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    disabled={!perms.canEditCanvasOrModules}
                    data-testid={`add-module-to-env-${mod.slug}`}
                    onClick={() => handleAddModuleToEnv(mod.id)}
                    className="flex h-7 items-center gap-1 rounded bg-indigo-600 px-2 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Composer Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-slate-50 p-4 space-y-4 dark:bg-slate-950">
        {/* Environment Switcher Strip */}
        {projectEnvs.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium text-slate-500">Environment:</span>
              {projectEnvs.map((env) => {
                const isActive = env.id === activeEnv.id;
                return (
                  <button
                    key={env.id}
                    type="button"
                    data-testid={`composer-env-switch-${env.slug}`}
                    onClick={() => {
                      setActiveEnvironment(env.id);
                      setSelectedInstanceId('');
                      setEnvFileIdx(0);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    {env.name} ({env.moduleInstances.length})
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[10.5px] text-slate-500">
              State: {activeEnv.stateKeyPrefix}
            </span>
          </div>
        )}

        {/* Composed Module Calls Strip */}
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div>
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Environment Module Graph: {activeEnv.name}
              </h2>
              <p className="text-[11px] text-slate-500">
                Branch: <code className="font-mono">{activeEnv.mappedBranch}</code> · State Key:{' '}
                <code className="font-mono">{activeEnv.stateKeyPrefix}</code>
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {envIssues.length === 0 ? (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>All inputs valid</span>
                </span>
              ) : (
                <span className="flex items-center gap-1 text-amber-600 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{envIssues.length} input/dependency issue(s)</span>
                </span>
              )}
            </div>
          </div>

          {instances.length === 0 ? (
            <div className="rounded border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
              No modules composed in {activeEnv.name}. Add a VPC or EC2 module from the left catalog.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {instances.map((inst) => {
                const active = inst.id === selectedInstance?.id;
                const connCount = Object.keys(inst.inputConnections ?? {}).length;
                return (
                  <button
                    key={inst.id}
                    type="button"
                    data-testid={`composed-instance-${inst.callName}`}
                    onClick={() => setSelectedInstanceId(inst.id)}
                    className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-200'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    <span className="font-mono font-semibold">module.{inst.callName}</span>
                    <span className="text-[10.5px] text-slate-500">
                      ({inst.moduleSlug} v{inst.moduleVersion})
                    </span>
                    {connCount > 0 && (
                      <span className="flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
                        <Link2 className="h-2.5 w-2.5" />
                        {connCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Dynamic Variable Form + Output Browser Wiring */}
        {selectedInstance && selectedMod && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2 rounded-lg border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
                <div>
                  <h3 className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    module &ldquo;{selectedInstance.callName}&rdquo; — Variables Form
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Generated dynamically from <code className="font-mono">modules/{selectedMod.slug}/variables.tf</code>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    disabled={!perms.canEditCanvasOrModules}
                    value={selectedInstance.moduleVersion}
                    onChange={(e) =>
                      updateModuleInstanceVersion(
                        activeEnv.id,
                        selectedInstance.id,
                        e.target.value
                      )
                    }
                    className="h-7 rounded border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  >
                    {selectedMod.versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!perms.canEditCanvasOrModules}
                    onClick={() => removeModuleInstanceFromEnv(activeEnv.id, selectedInstance.id)}
                    className="flex h-7 items-center gap-1 rounded border border-red-300/70 px-2 text-[11px] text-red-600 hover:bg-red-50 dark:border-red-900/70 dark:text-red-400 disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>

              {canAutoWireNetwork && perms.canEditCanvasOrModules && (
                <div
                  data-testid="auto-wire-vpc-banner"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-[11px] text-indigo-200"
                >
                  <span className="flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5 text-indigo-400" />
                    <span>
                      Detected network outputs from{' '}
                      <code className="font-mono">
                        module.{vpcOutputCandidate?.callName ?? subnetOutputCandidate?.callName}
                      </code>
                      . Wire <code className="font-mono">vpc_id</code> /{' '}
                      <code className="font-mono">subnet_id</code> automatically?
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid="auto-wire-vpc-btn"
                    onClick={handleAutoWireNetwork}
                    className="rounded bg-indigo-600 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-indigo-700"
                  >
                    Auto-Wire Outputs
                  </button>
                </div>
              )}

              <div className="space-y-3">
                {parsedVariables.map((v) => {
                  const conn = selectedInstance.inputConnections?.[v.name];
                  const val = selectedInstance.inputValues?.[v.name];
                  const varIssues = envIssues.filter(
                    (i) => i.targetId === selectedInstance.id && i.field === v.name
                  );
                  const compatibleOutputs = availableUpstreamOutputs.filter((item) =>
                    areModuleTypesCompatible(item.output.type, v.type)
                  );

                  return (
                    <div
                      key={v.name}
                      className={`rounded-md border p-3 space-y-2 ${
                        varIssues.length > 0
                          ? 'border-amber-400/60 bg-amber-50/40 dark:border-amber-800 dark:bg-amber-950/20'
                          : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <label className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {v.name}
                          </label>
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">
                            {v.type}
                          </span>
                          {v.required ? (
                            <span className="text-[10.5px] font-medium text-amber-600 dark:text-amber-400">
                              Required
                            </span>
                          ) : (
                            <span className="text-[10.5px] text-slate-500">Optional</span>
                          )}
                        </div>

                        {conn ? (
                          <button
                            type="button"
                            disabled={!perms.canEditCanvasOrModules}
                            onClick={() =>
                              disconnectModuleInput(
                                activeEnv.id,
                                selectedInstance.id,
                                v.name
                              )
                            }
                            className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10.5px] text-emerald-500 hover:bg-emerald-500/20"
                          >
                            <Unlink className="h-3 w-3" />
                            <span>{conn.expression}</span>
                          </button>
                        ) : compatibleOutputs.length > 0 ? (
                          <select
                            aria-label={`Wire output into ${v.name}`}
                            data-testid={`wire-select-${v.name}`}
                            disabled={!perms.canEditCanvasOrModules}
                            value=""
                            onChange={(e) => {
                              const [srcInstId, outName, idxSuffix] = e.target.value.split('|');
                              const chosen = availableUpstreamOutputs.find(
                                (u) => u.instanceId === srcInstId && u.output.name === outName
                              );
                              if (!chosen) return;
                              const expr = idxSuffix
                                ? `module.${chosen.callName}.${chosen.output.name}[${idxSuffix}]`
                                : `module.${chosen.callName}.${chosen.output.name}`;
                              connectModuleOutputToInput(
                                activeEnv.id,
                                selectedInstance.id,
                                v.name,
                                {
                                  sourceInstanceId: chosen.instanceId,
                                  sourceModuleCallName: chosen.callName,
                                  sourceOutputName: chosen.output.name,
                                  indexOrKey: idxSuffix || undefined,
                                  expression: expr,
                                }
                              );
                            }}
                            className="h-6 max-w-[190px] rounded border border-indigo-500/40 bg-indigo-500/10 px-2 font-mono text-[10.5px] text-indigo-600 dark:text-indigo-300"
                          >
                            <option value="">Wire module output...</option>
                            {compatibleOutputs.map((u) => {
                              const needsElementPick =
                                u.output.type === 'list(string)' && v.type === 'string';
                              return (
                                <option
                                  key={`${u.instanceId}-${u.output.name}`}
                                  value={`${u.instanceId}|${u.output.name}|${needsElementPick ? '0' : ''}`}
                                >
                                  module.{u.callName}.{u.output.name}
                                  {needsElementPick ? '[0]' : ''} ({u.output.type})
                                </option>
                              );
                            })}
                          </select>
                        ) : null}
                      </div>

                      {v.description && (
                        <p className="text-[11px] text-slate-500">{v.description}</p>
                      )}

                      {!conn && (
                        <>
                          {v.type === 'bool' ? (
                            <label className="flex items-center gap-2 text-xs">
                              <input
                                type="checkbox"
                                disabled={!perms.canEditCanvasOrModules}
                                checked={Boolean(val)}
                                onChange={(e) =>
                                  updateModuleInstanceInput(
                                    activeEnv.id,
                                    selectedInstance.id,
                                    v.name,
                                    e.target.checked
                                  )
                                }
                              />
                              <span className="font-mono">{Boolean(val) ? 'true' : 'false'}</span>
                            </label>
                          ) : v.type === 'number' ? (
                            <input
                              type="number"
                              disabled={!perms.canEditCanvasOrModules}
                              value={val === undefined ? '' : Number(val)}
                              onChange={(e) =>
                                updateModuleInstanceInput(
                                  activeEnv.id,
                                  selectedInstance.id,
                                  v.name,
                                  e.target.value === '' ? '' : Number(e.target.value)
                                )
                              }
                              className="h-8 w-full rounded border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                          ) : v.type === 'list(string)' ? (
                            <input
                              type="text"
                              disabled={!perms.canEditCanvasOrModules}
                              value={
                                Array.isArray(val) ? val.join(', ') : String(val ?? '')
                              }
                              onChange={(e) =>
                                updateModuleInstanceInput(
                                  activeEnv.id,
                                  selectedInstance.id,
                                  v.name,
                                  e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                )
                              }
                              placeholder="Comma-separated items (e.g. 10.0.1.0/24, 10.0.2.0/24)"
                              className="h-8 w-full rounded border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                          ) : v.type === 'map(string)' || v.type === 'object' ? (
                            <textarea
                              rows={2}
                              disabled={!perms.canEditCanvasOrModules}
                              value={
                                typeof val === 'object' && val !== null
                                  ? JSON.stringify(val)
                                  : String(val ?? '{}')
                              }
                              onChange={(e) => {
                                try {
                                  const parsedObj = JSON.parse(e.target.value);
                                  updateModuleInstanceInput(
                                    activeEnv.id,
                                    selectedInstance.id,
                                    v.name,
                                    parsedObj
                                  );
                                } catch {
                                  updateModuleInstanceInput(
                                    activeEnv.id,
                                    selectedInstance.id,
                                    v.name,
                                    e.target.value
                                  );
                                }
                              }}
                              className="w-full rounded border border-slate-200 bg-white p-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                          ) : (
                            <div className="flex gap-1.5">
                              <input
                                type={v.sensitive && !showSecrets[v.name] ? 'password' : 'text'}
                                disabled={!perms.canEditCanvasOrModules}
                                data-testid={`input-${selectedInstance.callName}-${v.name}`}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  updateModuleInstanceInput(
                                    activeEnv.id,
                                    selectedInstance.id,
                                    v.name,
                                    e.target.value
                                  )
                                }
                                placeholder={
                                  v.required
                                    ? 'Required (no default in variables.tf)'
                                    : 'Optional value'
                                }
                                className="h-8 flex-1 rounded border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                              />
                              {v.sensitive && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowSecrets((p) => ({ ...p, [v.name]: !p[v.name] }))
                                  }
                                  className="flex h-8 w-8 items-center justify-center rounded border border-slate-200 text-slate-500 dark:border-slate-700"
                                >
                                  {showSecrets[v.name] ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}

                      {varIssues.map((iss, idx) => (
                        <div key={idx} className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          {iss.message}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Output Browser */}
            <aside className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Available Environment Outputs (`outputs.tf`)
              </h3>
              <p className="text-[11px] text-slate-500">
                Upstream outputs available for wiring into{' '}
                <code className="font-mono">module.{selectedInstance.callName}</code>:
              </p>
              {availableUpstreamOutputs.length === 0 ? (
                <div className="rounded border border-dashed border-slate-300 p-3 text-xs text-slate-500 dark:border-slate-700">
                  Add another module (such as VPC) to wire its outputs here.
                </div>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {availableUpstreamOutputs.map((u) => (
                    <div
                      key={`${u.instanceId}-${u.output.name}`}
                      className="rounded border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                          module.{u.callName}.{u.output.name}
                        </span>
                        <span className="rounded bg-slate-200 px-1 text-[10px] font-mono dark:bg-slate-800">
                          {u.output.type}
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] text-slate-500">
                        {u.output.description}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {envIssues.length > 0 && (
                <div className="border-t border-slate-200 pt-3 space-y-1.5 dark:border-slate-800">
                  <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    Validation Findings
                  </div>
                  {envIssues.map((iss, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />
                      <span>{iss.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </aside>
          </div>
        )}

        {/* Live Environment Root HCL Preview */}
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-100/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
            {envFiles.map((f, idx) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setEnvFileIdx(idx)}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  idx === envFileIdx
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <FileCode2 className="h-3 w-3" />
                <span>{f.path}</span>
              </button>
            ))}
          </div>
          <pre
            data-testid="environment-hcl-preview"
            className="max-h-72 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200"
          >
            {envFiles[envFileIdx]?.content ?? ''}
          </pre>
        </div>
      </div>
    </div>
  );
}
