import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  Link2,
  PanelRightClose,
  Trash2,
  X,
} from 'lucide-react';
import { getResourceDefinition } from '../../core/aws-catalog';
import type {
  AnnotationNodeData,
  CanvasEdge,
  CanvasNode,
  GroupNodeData,
  InspectorFieldSchema,
  ResourceNodeData,
} from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';
import { AwsResourceIcon } from '../icons/CloudIcons';

function ResourceForm({
  node,
  allNodes,
}: {
  node: CanvasNode & { data: ResourceNodeData };
  allNodes: CanvasNode[];
}) {
  const updateResourceConfig = useStudioStore((s) => s.updateResourceConfig);
  const deleteSelected = useStudioStore((s) => s.deleteSelected);

  const def = getResourceDefinition(node.data.resourceType);
  const [logicalName, setLogicalName] = useState(node.data.logicalName);
  const [displayName, setDisplayName] = useState(node.data.displayName);
  const [tagKey, setTagKey] = useState('');
  const [tagValue, setTagValue] = useState('');
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
  const lastCommittedConfigJson = React.useRef<string>(JSON.stringify(node.data.config));

  const {
    register,
    watch,
    reset,
    setValue,
    formState: { dirtyFields },
  } = useForm<Record<string, unknown>>({
    defaultValues: node.data.config,
  });

  // Sync form when switching selected node OR when graph state changes externally (e.g., onConnect / Undo / Redo)
  const serializedNodeConfig = JSON.stringify(node.data.config);
  useEffect(() => {
    setLogicalName(node.data.logicalName);
    setDisplayName(node.data.displayName);
    if (serializedNodeConfig !== lastCommittedConfigJson.current) {
      lastCommittedConfigJson.current = serializedNodeConfig;
      reset(node.data.config);
    }
  }, [node.id, node.data.logicalName, node.data.displayName, serializedNodeConfig, node.data.config, reset]);

  useEffect(() => {
    lastCommittedConfigJson.current = serializedNodeConfig;
    reset(node.data.config);
    setLogicalName(node.data.logicalName);
    setDisplayName(node.data.displayName);
  }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const watchedValues = watch();

  const validation = useMemo(() => {
    if (!def) return { valid: true, errors: {} as Record<string, string> };
    return def.validateConfig(watchedValues);
  }, [def, watchedValues]);

  // Combine per-field Zod errors with graph-wide errors (CIDR containment, overlaps, dangling refs, cycles)
  const graphErrors = node.data.validationErrors ?? [];
  const schemaErrors = Object.values(validation.errors);
  const combinedErrors = useMemo(() => {
    const set = new Set<string>([...schemaErrors, ...graphErrors]);
    return Array.from(set);
  }, [schemaErrors, graphErrors]);
  const isNodeValid = combinedErrors.length === 0;

  // Apply updates immediately whenever user edits any field so canvas & HCL stay live
  const handleCommit = (
    nextConfig: Record<string, unknown>,
    nextLogical = logicalName,
    nextDisplay = displayName
  ) => {
    lastCommittedConfigJson.current = JSON.stringify(nextConfig);
    updateResourceConfig(node.id, nextConfig, nextLogical, nextDisplay);
  };

  if (!def) {
    return (
      <div className="p-4 text-xs text-slate-500">
        No schema registered for {node.data.resourceType}.
      </div>
    );
  }

  const sections: Array<NonNullable<InspectorFieldSchema['section']>> = [
    'General',
    'Configuration',
    'Networking & Security',
    'Metadata',
  ];

  const resourceNodes = allNodes.filter(
    (n): n is CanvasNode & { data: ResourceNodeData } => n.data.kind === 'resource'
  );

  const currentTags =
    (watchedValues.tags as Record<string, string> | undefined) ?? {};

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      className="flex flex-1 flex-col overflow-y-auto p-4 space-y-5"
    >
      {/* Identity & Terraform Address */}
      <div className="space-y-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <label
            htmlFor="inspector-display-name"
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            Display Label <span className="text-red-500">*</span>
          </label>
          <input
            id="inspector-display-name"
            type="text"
            value={displayName}
            onChange={(e) => {
              const v = e.target.value;
              setDisplayName(v);
              handleCommit(watchedValues, logicalName, v);
            }}
            className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label
            htmlFor="inspector-logical-name"
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            Terraform Resource Address <span className="text-red-500">*</span>
          </label>
          <div className="mt-1 flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800/60">
            <span className="font-mono text-[11px] text-slate-500 shrink-0">
              {node.data.resourceType}.
            </span>
            <input
              id="inspector-logical-name"
              type="text"
              value={logicalName}
              onChange={(e) => {
                const v = e.target.value;
                setLogicalName(v);
                handleCommit(watchedValues, v, displayName);
              }}
              className="h-8 w-full bg-transparent pl-0.5 font-mono text-xs text-slate-900 focus:outline-none dark:text-slate-100"
            />
          </div>
        </div>

        {/* Live Validation Summary */}
        <div
          data-testid="inspector-validation-status"
          className={`rounded-md border px-2.5 py-2 text-[11px] ${
            isNodeValid
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-red-200 bg-red-50/80 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-medium">
              {isNodeValid ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Schema &amp; Graph Valid</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{combinedErrors.length} validation issue(s)</span>
                </>
              )}
            </span>
            {Object.keys(dirtyFields).length > 0 && (
              <span className="font-mono text-[10px]">Synced</span>
            )}
          </div>
          {!isNodeValid && (
            <ul className="mt-1.5 space-y-1 pl-5 list-disc text-[10.5px]">
              {combinedErrors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Dynamic Provider-Specific Fields */}
      {sections.map((sectionName) => {
        const fields = def.fields.filter(
          (f) => (f.section ?? 'Configuration') === sectionName
        );
        if (fields.length === 0) return null;

        return (
          <div key={sectionName} className="space-y-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {sectionName}
            </h3>

            {fields.map((field) => {
              const errorMsg = validation.errors[field.name];
              const fieldId = `field-${node.id}-${field.name}`;

              if (field.type === 'tags') {
                return (
                  <div key={field.name} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {field.label}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTooltip(activeTooltip === field.name ? null : field.name)
                        }
                        aria-label={`Help for ${field.label}`}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {activeTooltip === field.name && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {field.tooltip}
                      </p>
                    )}

                    <div className="space-y-1.5">
                      {Object.entries(currentTags).map(([k, v]) => (
                        <div
                          key={k}
                          className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                        >
                          <span className="font-mono text-slate-700 dark:text-slate-200 truncate">
                            {k} = &quot;{v}&quot;
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove tag ${k}`}
                            onClick={() => {
                              const nextTags = { ...currentTags };
                              delete nextTags[k];
                              setValue('tags', nextTags);
                              handleCommit({ ...watchedValues, tags: nextTags });
                            }}
                            className="text-slate-400 hover:text-red-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          placeholder="Key"
                          aria-label="New tag key"
                          value={tagKey}
                          onChange={(e) => setTagKey(e.target.value)}
                          className="h-7 w-1/2 rounded border border-slate-200 bg-white px-2 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                        />
                        <input
                          type="text"
                          placeholder="Value"
                          aria-label="New tag value"
                          value={tagValue}
                          onChange={(e) => setTagValue(e.target.value)}
                          className="h-7 w-1/2 rounded border border-slate-200 bg-white px-2 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!tagKey.trim()) return;
                            const nextTags = {
                              ...currentTags,
                              [tagKey.trim()]: tagValue.trim(),
                            };
                            setValue('tags', nextTags);
                            handleCommit({ ...watchedValues, tags: nextTags });
                            setTagKey('');
                            setTagValue('');
                          }}
                          className="h-7 shrink-0 rounded bg-slate-900 px-2.5 text-[11px] font-medium text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              if (field.type === 'boolean') {
                const reg = register(field.name);
                return (
                  <div key={field.name} className="space-y-1">
                    <label
                      htmlFor={fieldId}
                      className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/60 px-2.5 py-2 cursor-pointer dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        {field.label}
                      </span>
                      <input
                        id={fieldId}
                        type="checkbox"
                        {...reg}
                        onChange={(e) => {
                          reg.onChange(e);
                          handleCommit({
                            ...watchedValues,
                            [field.name]: e.target.checked,
                          });
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {field.tooltip}
                    </p>
                  </div>
                );
              }

              if (field.type === 'select') {
                const reg = register(field.name);
                return (
                  <div key={field.name}>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor={fieldId}
                        className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
                      >
                        {field.label}{' '}
                        {field.required && <span className="text-red-500">*</span>}
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTooltip(activeTooltip === field.name ? null : field.name)
                        }
                        aria-label={`Help for ${field.label}`}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <select
                      id={fieldId}
                      {...reg}
                      onChange={(e) => {
                        reg.onChange(e);
                        handleCommit({
                          ...watchedValues,
                          [field.name]: e.target.value,
                        });
                      }}
                      className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {field.options?.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {activeTooltip === field.name && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {field.tooltip}
                      </p>
                    )}
                    {errorMsg && (
                      <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                        {errorMsg}
                      </p>
                    )}
                  </div>
                );
              }

              if (field.type === 'resource_ref') {
                const candidates = resourceNodes.filter(
                  (cand) =>
                    cand.id !== node.id &&
                    (!field.refResourceTypes ||
                      field.refResourceTypes.includes(cand.data.resourceType))
                );
                const reg = register(field.name);

                return (
                  <div key={field.name}>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor={fieldId}
                        className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
                      >
                        {field.label}{' '}
                        {field.required && <span className="text-red-500">*</span>}
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTooltip(activeTooltip === field.name ? null : field.name)
                        }
                        aria-label={`Help for ${field.label}`}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <select
                      id={fieldId}
                      {...reg}
                      onChange={(e) => {
                        reg.onChange(e);
                        handleCommit({
                          ...watchedValues,
                          [field.name]: e.target.value,
                        });
                      }}
                      className={`mt-1 h-8 w-full rounded-md border bg-white px-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-800 dark:text-slate-100 ${
                        errorMsg
                          ? 'border-red-400 dark:border-red-500'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <option value="">-- Unassigned --</option>
                      {candidates.map((cand) => (
                        <option key={cand.id} value={cand.data.logicalName}>
                          {cand.data.resourceType}.{cand.data.logicalName} ({cand.data.displayName})
                        </option>
                      ))}
                    </select>
                    {activeTooltip === field.name && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {field.tooltip}
                      </p>
                    )}
                    {errorMsg && (
                      <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                        {errorMsg}
                      </p>
                    )}
                  </div>
                );
              }

              // Text or Number input
              const reg = register(field.name);
              const isNumber = field.type === 'number';
              return (
                <div key={field.name}>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={fieldId}
                      className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      {field.label}{' '}
                      {field.required && <span className="text-red-500">*</span>}
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveTooltip(activeTooltip === field.name ? null : field.name)
                      }
                      aria-label={`Help for ${field.label}`}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    id={fieldId}
                    type={isNumber ? 'number' : 'text'}
                    placeholder={field.placeholder}
                    {...reg}
                    onChange={(e) => {
                      reg.onChange(e);
                      const nextVal = isNumber ? Number(e.target.value) : e.target.value;
                      handleCommit({
                        ...watchedValues,
                        [field.name]: nextVal,
                      });
                    }}
                    className={`mt-1 h-8 w-full rounded-md border bg-white px-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-800 dark:text-slate-100 ${
                      isNumber || field.name.includes('cidr') || field.name === 'ami'
                        ? 'font-mono'
                        : ''
                    } ${
                      errorMsg
                        ? 'border-red-400 dark:border-red-500'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  />
                  {activeTooltip === field.name && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {field.tooltip}
                    </p>
                  )}
                  {errorMsg && (
                    <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                      {errorMsg}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}

      {/* Pricing Hint & Delete */}
      <div className="border-t border-slate-200 pt-4 space-y-3 dark:border-slate-800">
        {def.estimatedMonthlyUsdHint && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
            <div className="font-medium text-slate-800 dark:text-slate-100">
              Pricing Reference (Estimate Only)
            </div>
            <div className="mt-0.5 font-mono">{def.estimatedMonthlyUsdHint}</div>
          </div>
        )}

        <button
          type="button"
          onClick={() => deleteSelected([node.id], [])}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Remove Resource</span>
        </button>
      </div>
    </form>
  );
}

export function ResourceInspector() {
  const environments = useStudioStore((s) => s.environments);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const selectedNodeId = useStudioStore((s) => s.selectedNodeId);
  const selectedEdgeId = useStudioStore((s) => s.selectedEdgeId);
  const inspectorOpen = useStudioStore((s) => s.inspectorOpen);
  const inspectorWidth = useStudioStore((s) => s.panelSizes.inspectorWidth);
  const setInspectorOpen = useStudioStore((s) => s.setInspectorOpen);
  const setPanelSize = useStudioStore((s) => s.setPanelSize);
  const setSelectedNodeId = useStudioStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useStudioStore((s) => s.setSelectedEdgeId);
  const updateNodeData = useStudioStore((s) => s.updateNodeData);
  const toggleEdgeSemantics = useStudioStore((s) => s.toggleEdgeSemantics);
  const deleteSelected = useStudioStore((s) => s.deleteSelected);

  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);
  const selectedNode = activeEnv?.nodes.find((n) => n.id === selectedNodeId);
  const selectedEdge = activeEnv?.edges.find((e) => e.id === selectedEdgeId);

  if (!activeEnv || !inspectorOpen) return null;

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = { startX: e.clientX, startWidth: inspectorWidth };
    const onMove = (ev: PointerEvent) => {
      if (!dragStartRef.current) return;
      const delta = dragStartRef.current.startX - ev.clientX;
      setPanelSize('inspectorWidth', dragStartRef.current.startWidth + delta);
    };
    const onUp = () => {
      dragStartRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const panelClass =
    'relative flex w-full max-h-[46vh] md:max-h-none md:h-full shrink-0 flex-col border-t md:border-t-0 md:border-l border-slate-200 bg-white dark:border-slate-800/90 dark:bg-slate-900';

  const ResizeEdge = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize resource inspector panel"
      onPointerDown={handleResizePointerDown}
      className="hidden md:block absolute top-0 left-0 h-full w-1 cursor-col-resize hover:bg-indigo-500/50 transition-colors z-10"
    />
  );

  if (selectedEdge) {
    const sourceNode = activeEnv.nodes.find((n) => n.id === selectedEdge.source);
    const targetNode = activeEnv.nodes.find((n) => n.id === selectedEdge.target);
    const isDep = selectedEdge.data.semantics === 'terraform_depends_on';

    return (
      <aside
        aria-label="Edge Relationship Inspector"
        data-testid="resource-inspector-panel"
        style={{ ['--inspector-w' as string]: `${inspectorWidth}px` }}
        className={`${panelClass} md:w-[var(--inspector-w)]`}
      >
        {ResizeEdge}
        <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800/90">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-indigo-500" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Connection Semantics
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedEdgeId(null)}
              aria-label="Deselect edge"
              title="Deselect edge"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              aria-label="Collapse inspector"
              title="Collapse Inspector"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-[11px] text-slate-500">From</div>
            <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
              {sourceNode?.data.kind === 'resource'
                ? `${sourceNode.data.resourceType}.${sourceNode.data.logicalName}`
                : selectedEdge.source}
            </div>
            <div className="mt-2 text-[11px] text-slate-500">To</div>
            <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
              {targetNode?.data.kind === 'resource'
                ? `${targetNode.data.resourceType}.${targetNode.data.logicalName}`
                : selectedEdge.target}
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-medium text-slate-800 dark:text-slate-200">
              Edge Type
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              Architectural links document network/system topology visually without altering HCL. Terraform <code className="font-mono">depends_on</code> edges emit explicit ordering in <code className="font-mono">main.tf</code>.
            </p>
            <button
              type="button"
              onClick={() => toggleEdgeSemantics(selectedEdge.id)}
              className={`w-full rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                isDep
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-200'
              }`}
            >
              {isDep
                ? 'Active: Terraform depends_on (Switch to Architectural)'
                : 'Active: Architectural Link (Switch to depends_on)'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => deleteSelected([], [selectedEdge.id])}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Connection</span>
          </button>
        </div>
      </aside>
    );
  }

  if (!selectedNode) {
    return (
      <aside
        aria-label="Resource Inspector"
        data-testid="resource-inspector-panel"
        style={{ ['--inspector-w' as string]: `${inspectorWidth}px` }}
        className={`${panelClass} hidden md:flex md:w-[var(--inspector-w)]`}
      >
        {ResizeEdge}
        <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800/90">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Inspector
          </span>
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            aria-label="Collapse inspector"
            title="Collapse Inspector"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center p-5 text-center">
          <div className="rounded-lg border border-dashed border-slate-300 p-4 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              No Resource Selected
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              Select any AWS resource, group boundary, annotation, or edge on the canvas to inspect provider-specific properties and Terraform HCL bindings.
            </p>
          </div>
        </div>
      </aside>
    );
  }

  if (selectedNode.data.kind === 'group') {
    const g = selectedNode.data as GroupNodeData;
    return (
      <aside
        aria-label="Group Inspector"
        data-testid="resource-inspector-panel"
        style={{ ['--inspector-w' as string]: `${inspectorWidth}px` }}
        className={`${panelClass} md:w-[var(--inspector-w)]`}
      >
        {ResizeEdge}
        <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800/90">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Group Boundary
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedNodeId(null)}
              aria-label="Deselect group"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              aria-label="Collapse inspector"
              title="Collapse Inspector"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          <div>
            <label htmlFor="group-title" className="block text-[11px] font-medium">
              Group Title
            </label>
            <input
              id="group-title"
              type="text"
              value={g.title}
              onChange={(e) => updateNodeData(selectedNode.id, { title: e.target.value })}
              className="mt-1 h-8 w-full rounded-md border border-slate-200 px-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="group-subtitle" className="block text-[11px] font-medium">
              Subtitle
            </label>
            <input
              id="group-subtitle"
              type="text"
              value={g.subtitle ?? ''}
              onChange={(e) => updateNodeData(selectedNode.id, { subtitle: e.target.value })}
              className="mt-1 h-8 w-full rounded-md border border-slate-200 px-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <button
            type="button"
            onClick={() => deleteSelected([selectedNode.id], [])}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Group</span>
          </button>
        </div>
      </aside>
    );
  }

  if (selectedNode.data.kind === 'annotation') {
    const anno = selectedNode.data as AnnotationNodeData;
    return (
      <aside
        aria-label="Annotation Inspector"
        data-testid="resource-inspector-panel"
        style={{ ['--inspector-w' as string]: `${inspectorWidth}px` }}
        className={`${panelClass} md:w-[var(--inspector-w)]`}
      >
        {ResizeEdge}
        <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800/90">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Architecture Annotation
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedNodeId(null)}
              aria-label="Deselect annotation"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              aria-label="Collapse inspector"
              title="Collapse Inspector"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          <div>
            <label htmlFor="anno-text" className="block text-[11px] font-medium">
              Note Content
            </label>
            <textarea
              id="anno-text"
              rows={5}
              value={anno.text}
              onChange={(e) => updateNodeData(selectedNode.id, { text: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <button
            type="button"
            onClick={() => deleteSelected([selectedNode.id], [])}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Annotation</span>
          </button>
        </div>
      </aside>
    );
  }

  const resNode = selectedNode as CanvasNode & { data: ResourceNodeData };

  return (
    <aside
      aria-label="Resource Property Inspector"
      data-testid="resource-inspector-panel"
      style={{ ['--inspector-w' as string]: `${inspectorWidth}px` }}
      className={`${panelClass} md:w-[var(--inspector-w)]`}
    >
      {ResizeEdge}
      <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800/90">
        <div className="flex items-center gap-2 min-w-0">
          <AwsResourceIcon resourceType={resNode.data.resourceType} className="h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {resNode.data.displayName}
            </div>
            <div className="truncate font-mono text-[10px] text-slate-500">
              {resNode.data.resourceType}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedNodeId(null)}
            aria-label="Deselect resource"
            title="Clear selection"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            aria-label="Collapse inspector"
            title="Collapse Inspector"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <ResourceForm node={resNode} allNodes={activeEnv.nodes} />
    </aside>
  );
}
