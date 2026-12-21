import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Link2,
  RotateCcw,
  Save,
  Tag,
  X,
} from 'lucide-react';
import { sanitizeTerraformId } from '../../core/aws-catalog';
import {
  getCompatibleModuleReferences,
  getModuleResourceFields,
  isTerraformExpression,
  normalizeModuleResourceConfig,
  unwrapInterpolation,
  validateModuleResource,
  type ModuleInspectorSection,
  type ModuleResourceFieldDef,
} from '../../core/module-resource-schema';
import type { ModuleResourceSpec, TerraformModule } from '../../core/types';
import { AwsResourceIcon } from '../icons/CloudIcons';

interface ModuleResourceInspectorProps {
  activeModule: TerraformModule;
  resource: ModuleResourceSpec;
  committedResource: ModuleResourceSpec;
  canEdit: boolean;
  onLivePatch: (resourceId: string, patch: Partial<ModuleResourceSpec>) => void;
  onSave: (resourceId: string) => boolean;
  onReset: (resourceId: string) => void;
  onClose: () => void;
  onConvertToVariable?: (
    resourceId: string,
    fieldName: string,
    varName: string,
    varType: 'string' | 'number' | 'bool',
    defaultValue?: unknown
  ) => void;
}

const SECTION_ORDER: ModuleInspectorSection[] = [
  'General',
  'Resource References',
  'Configuration',
  'Tags',
];

function serializeSpec(spec: ModuleResourceSpec): string {
  return JSON.stringify({
    logicalName: spec.logicalName,
    displayName: spec.displayName,
    config: normalizeModuleResourceConfig(spec.resourceType, spec.config, spec.logicalName),
  });
}

export function ModuleResourceInspector({
  activeModule,
  resource,
  committedResource,
  canEdit,
  onLivePatch,
  onSave,
  onReset,
  onClose,
  onConvertToVariable,
}: ModuleResourceInspectorProps) {
  const [tagKey, setTagKey] = useState('');
  const [tagValue, setTagValue] = useState('');
  const [customExprFields, setCustomExprFields] = useState<Record<string, boolean>>({});
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const normalizedConfig = useMemo(
    () => normalizeModuleResourceConfig(resource.resourceType, resource.config, resource.logicalName),
    [resource.resourceType, resource.config, resource.logicalName]
  );

  const fields = useMemo(
    () => getModuleResourceFields(resource.resourceType),
    [resource.resourceType]
  );

  const validation = useMemo(
    () => validateModuleResource({ ...resource, config: normalizedConfig }, activeModule),
    [resource, normalizedConfig, activeModule]
  );

  const hasUnsavedChanges = useMemo(
    () => serializeSpec(resource) !== serializeSpec(committedResource),
    [resource, committedResource]
  );

  const updateConfigField = (fieldName: string, value: unknown) => {
    if (!canEdit) return;
    setSaveNotice(null);
    onLivePatch(resource.id, {
      config: {
        ...normalizedConfig,
        [fieldName]: value,
      },
    });
  };

  const handleSaveClick = () => {
    if (!canEdit) return;
    if (!validation.valid) {
      setSaveNotice('Fix validation errors before saving.');
      return;
    }
    const ok = onSave(resource.id);
    if (ok) {
      setSaveNotice('Saved');
      window.setTimeout(() => setSaveNotice(null), 2000);
    }
  };

  const handleResetClick = () => {
    if (!canEdit) return;
    setSaveNotice(null);
    onReset(resource.id);
  };

  // Subnet Name / Resource Name tag convenience accessor
  const tagsVal = normalizedConfig.tags;
  const isTagsExpression = typeof tagsVal === 'string';
  const tagsMap: Record<string, string> =
    !isTagsExpression && tagsVal && typeof tagsVal === 'object' && !Array.isArray(tagsVal)
      ? Object.fromEntries(
          Object.entries(tagsVal as Record<string, unknown>).map(([k, v]) => [
            k,
            String(v ?? ''),
          ])
        )
      : {};

  const supportsNameTag = [
    'aws_vpc',
    'aws_subnet',
    'aws_internet_gateway',
    'aws_nat_gateway',
    'aws_route_table',
    'aws_instance',
  ].includes(resource.resourceType);

  const renderField = (field: ModuleResourceFieldDef) => {
    const fieldId = `mod-res-${resource.id}-${field.name}`;
    const errorMsg = validation.fieldErrors[field.name];
    const warningMsg = validation.fieldWarnings[field.name];
    const rawVal = normalizedConfig[field.name];

    if (field.type === 'tags') {
      return (
        <div key={field.name} className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
              <Tag className="h-3 w-3 text-indigo-400" />
              <span>{field.label}</span>
            </span>
            {field.allowExpression && (
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => {
                  if (isTagsExpression) {
                    updateConfigField('tags', { Name: resource.logicalName });
                  } else {
                    updateConfigField('tags', '${var.tags}');
                  }
                }}
                className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                {isTagsExpression ? 'Switch to Key/Value' : 'Use var.tags'}
              </button>
            )}
          </div>

          {isTagsExpression ? (
            <input
              id={fieldId}
              type="text"
              disabled={!canEdit}
              value={unwrapInterpolation(String(tagsVal))}
              onChange={(e) => updateConfigField('tags', e.target.value)}
              placeholder="var.tags"
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          ) : (
            <div className="space-y-1.5">
              {Object.entries(tagsMap).map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-950"
                >
                  <span className="truncate font-mono text-slate-700 dark:text-slate-200">
                    {k} = &quot;{v}&quot;
                  </span>
                  <button
                    type="button"
                    disabled={!canEdit}
                    aria-label={`Remove tag ${k}`}
                    onClick={() => {
                      const next = { ...tagsMap };
                      delete next[k];
                      updateConfigField('tags', next);
                    }}
                    className="text-slate-400 hover:text-red-500 disabled:opacity-40"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <div className="flex min-w-0 gap-1.5">
                <input
                  type="text"
                  disabled={!canEdit}
                  placeholder="Key"
                  aria-label="New tag key"
                  value={tagKey}
                  onChange={(e) => setTagKey(e.target.value)}
                  className="h-7 w-0 min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-2 text-[11px] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <input
                  type="text"
                  disabled={!canEdit}
                  placeholder="Value"
                  aria-label="New tag value"
                  value={tagValue}
                  onChange={(e) => setTagValue(e.target.value)}
                  className="h-7 w-0 min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-2 text-[11px] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={!canEdit || !tagKey.trim()}
                  onClick={() => {
                    if (!tagKey.trim()) return;
                    updateConfigField('tags', {
                      ...tagsMap,
                      [tagKey.trim()]: tagValue.trim(),
                    });
                    setTagKey('');
                    setTagValue('');
                  }}
                  className="h-7 shrink-0 rounded bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  Add
                </button>
              </div>
            </div>
          )}
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{field.tooltip}</p>
        </div>
      );
    }

    if (field.type === 'resource_ref') {
      const candidates = getCompatibleModuleReferences(
        activeModule,
        resource.id,
        field.refResourceTypes ?? [],
        field.refAttr ?? 'id'
      );
      const currentStr = unwrapInterpolation(String(rawVal ?? ''));
      const inCandidates =
        currentStr === '' || candidates.some((c) => c.expression === currentStr);
      const useCustom = customExprFields[field.name] || !inCandidates;

      return (
        <div key={field.name} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={fieldId}
              className="flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              <Link2 className="h-3 w-3 text-indigo-400" />
              <span>
                {field.label} {field.required && <span className="text-red-500">*</span>}
              </span>
            </label>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() =>
                setCustomExprFields((prev) => ({
                  ...prev,
                  [field.name]: !useCustom,
                }))
              }
              className="font-mono text-[10px] text-indigo-500 hover:underline"
            >
              {useCustom ? 'Use Picker' : 'Custom Expr'}
            </button>
          </div>

          {useCustom ? (
            <input
              id={fieldId}
              type="text"
              disabled={!canEdit}
              value={currentStr}
              onChange={(e) => updateConfigField(field.name, e.target.value)}
              placeholder={field.placeholder}
              className={`h-8 w-full rounded-md border bg-slate-50 px-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-950 dark:text-slate-100 ${
                errorMsg
                  ? 'border-red-400 dark:border-red-500'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            />
          ) : (
            <select
              id={fieldId}
              disabled={!canEdit}
              value={currentStr}
              onChange={(e) => updateConfigField(field.name, e.target.value)}
              className={`h-8 w-full rounded-md border bg-slate-50 px-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-950 dark:text-slate-100 ${
                errorMsg
                  ? 'border-red-400 dark:border-red-500'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <option value="">-- Select compatible reference --</option>
              {candidates.map((cand) => (
                <option key={cand.expression} value={cand.expression}>
                  {cand.label}
                </option>
              ))}
            </select>
          )}
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{field.tooltip}</p>
          {errorMsg && (
            <p className="text-[11px] text-red-600 dark:text-red-400">{errorMsg}</p>
          )}
        </div>
      );
    }

    if (field.type === 'resource_ref_list') {
      const candidates = getCompatibleModuleReferences(
        activeModule,
        resource.id,
        field.refResourceTypes ?? [],
        field.refAttr ?? 'id'
      );
      const isExpr = typeof rawVal === 'string';
      const selectedList: string[] = Array.isArray(rawVal)
        ? rawVal.map((x) => unwrapInterpolation(String(x)))
        : [];

      return (
        <div key={field.name} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={fieldId}
              className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              {field.label} {field.required && <span className="text-red-500">*</span>}
            </label>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => {
                if (isExpr) {
                  updateConfigField(field.name, []);
                } else {
                  updateConfigField(field.name, candidates.find((c) => c.sourceKind === 'variable')?.expression ?? '');
                }
              }}
              className="font-mono text-[10px] text-indigo-500 hover:underline"
            >
              {isExpr ? 'Pick Resources' : 'Use Expression'}
            </button>
          </div>

          {isExpr ? (
            <input
              id={fieldId}
              type="text"
              disabled={!canEdit}
              value={unwrapInterpolation(String(rawVal))}
              onChange={(e) => updateConfigField(field.name, e.target.value)}
              placeholder={field.placeholder}
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          ) : (
            <div className="space-y-1 rounded-md border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              {candidates.filter((c) => c.sourceKind === 'resource').length === 0 ? (
                <div className="text-[11px] text-slate-500">
                  No compatible resources in this module yet.
                </div>
              ) : (
                candidates
                  .filter((c) => c.sourceKind === 'resource')
                  .map((cand) => {
                    const checked = selectedList.includes(cand.expression);
                    return (
                      <label
                        key={cand.expression}
                        className="flex cursor-pointer items-center gap-2 text-[11px]"
                      >
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...selectedList, cand.expression]
                              : selectedList.filter((item) => item !== cand.expression);
                            updateConfigField(field.name, next);
                          }}
                        />
                        <span className="font-mono text-slate-700 dark:text-slate-200">
                          {cand.expression}
                        </span>
                      </label>
                    );
                  })
              )}
            </div>
          )}
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{field.tooltip}</p>
          {errorMsg && (
            <p className="text-[11px] text-red-600 dark:text-red-400">{errorMsg}</p>
          )}
        </div>
      );
    }

    if (field.type === 'boolean') {
      const isExpr = typeof rawVal === 'string' && isTerraformExpression(rawVal);
      const checked = rawVal === true || rawVal === 'true';

      return (
        <div key={field.name} className="space-y-1">
          <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950">
            <label
              htmlFor={fieldId}
              className="flex-1 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              {field.label}
            </label>
            {isExpr ? (
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] text-indigo-400">
                  {unwrapInterpolation(String(rawVal))}
                </span>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => updateConfigField(field.name, false)}
                  className="text-[10px] text-slate-400 hover:text-slate-200"
                >
                  Override
                </button>
              </div>
            ) : (
              <input
                id={fieldId}
                type="checkbox"
                disabled={!canEdit}
                checked={checked}
                onChange={(e) => updateConfigField(field.name, e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            )}
          </div>
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{field.tooltip}</p>
        </div>
      );
    }

    if (field.type === 'select') {
      const currentStr = unwrapInterpolation(String(rawVal ?? ''));
      const inOptions =
        currentStr === '' || (field.options ?? []).some((opt) => opt.value === currentStr);
      const useCustom = customExprFields[field.name] || !inOptions;

      return (
        <div key={field.name} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={fieldId}
              className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              {field.label} {field.required && <span className="text-red-500">*</span>}
            </label>
            {field.allowExpression && (
              <button
                type="button"
                disabled={!canEdit}
                onClick={() =>
                  setCustomExprFields((prev) => ({
                    ...prev,
                    [field.name]: !useCustom,
                  }))
                }
                className="font-mono text-[10px] text-indigo-500 hover:underline"
              >
                {useCustom ? 'Preset List' : 'Var Expr'}
              </button>
            )}
          </div>

          {useCustom ? (
            <input
              id={fieldId}
              type="text"
              disabled={!canEdit}
              value={currentStr}
              onChange={(e) => updateConfigField(field.name, e.target.value)}
              placeholder={field.placeholder || 'var.value'}
              className={`h-8 w-full rounded-md border bg-slate-50 px-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-950 dark:text-slate-100 ${
                errorMsg
                  ? 'border-red-400 dark:border-red-500'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            />
          ) : (
            <select
              id={fieldId}
              disabled={!canEdit}
              value={currentStr}
              onChange={(e) => updateConfigField(field.name, e.target.value)}
              className={`h-8 w-full rounded-md border bg-slate-50 px-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-950 dark:text-slate-100 ${
                errorMsg
                  ? 'border-red-400 dark:border-red-500'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              {(field.options ?? []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{field.tooltip}</p>
          {errorMsg && (
            <p className="text-[11px] text-red-600 dark:text-red-400">{errorMsg}</p>
          )}
        </div>
      );
    }

    // Text or Number
    const displayValue =
      rawVal === undefined || rawVal === null
        ? ''
        : typeof rawVal === 'string'
          ? unwrapInterpolation(rawVal)
          : String(rawVal);

    const isVarBound = displayValue.startsWith('var.');
    const isLongField = field.name === 'public_key' || field.name === 'user_data';

    return (
      <div key={field.name} className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={fieldId}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            {field.label} {field.required && <span className="text-red-500">*</span>}
          </label>
          {onConvertToVariable && !isVarBound && !resource.isDataSource && (
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => {
                const suggestedName = sanitizeTerraformId(
                  `${resource.logicalName}_${field.name}`,
                  field.name
                );
                const inferredType = field.type === 'number' ? 'number' : 'string';
                onConvertToVariable(
                  resource.id,
                  field.name,
                  suggestedName,
                  inferredType,
                  displayValue.trim() !== '' ? rawVal : undefined
                );
              }}
              title="Promote this field to a reusable input variable in variables.tf"
              className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-indigo-400 hover:bg-indigo-500/20 disabled:opacity-40"
            >
              Make var.*
            </button>
          )}
        </div>
        {isLongField ? (
          <textarea
            id={fieldId}
            rows={2}
            disabled={!canEdit}
            value={displayValue}
            placeholder={field.placeholder}
            onChange={(e) => updateConfigField(field.name, e.target.value)}
            className={`w-full rounded-md border bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-950 dark:text-slate-100 ${
              errorMsg
                ? 'border-red-400 dark:border-red-500'
                : warningMsg
                  ? 'border-amber-400 dark:border-amber-500'
                  : 'border-slate-200 dark:border-slate-700'
            }`}
          />
        ) : (
          <input
            id={fieldId}
            type="text"
            disabled={!canEdit}
            value={displayValue}
            placeholder={field.placeholder}
            onChange={(e) => {
              const val = e.target.value;
              if (field.type === 'number' && /^-?\d+$/.test(val.trim())) {
                updateConfigField(field.name, Number(val.trim()));
              } else {
                updateConfigField(field.name, val);
              }
            }}
            className={`h-8 w-full rounded-md border bg-slate-50 px-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:bg-slate-950 dark:text-slate-100 ${
              errorMsg
                ? 'border-red-400 dark:border-red-500'
                : warningMsg
                  ? 'border-amber-400 dark:border-amber-500'
                  : 'border-slate-200 dark:border-slate-700'
            }`}
          />
        )}
        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{field.tooltip}</p>
        {errorMsg && (
          <p className="flex items-start gap-1 text-[11px] font-medium text-red-600 dark:text-red-400">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>{errorMsg}</span>
          </p>
        )}
        {!errorMsg && warningMsg && (
          <p className="flex items-start gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>{warningMsg}</span>
          </p>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="Module Resource Configuration Inspector"
      data-testid="module-resource-inspector"
      className="flex w-full md:w-88 xl:w-96 shrink-0 flex-col border-t md:border-t-0 md:border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Inspector Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2">
          <AwsResourceIcon resourceType={resource.resourceType} className="h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {resource.displayName}
            </div>
            <div className="truncate font-mono text-[10.5px] text-indigo-600 dark:text-indigo-400">
              {resource.isDataSource ? 'data.' : ''}
              {resource.resourceType}.{resource.logicalName}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasUnsavedChanges ? (
            <span
              data-testid="module-inspector-unsaved"
              className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300"
            >
              Unsaved changes
            </span>
          ) : (
            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
              Synced
            </span>
          )}
          <button
            type="button"
            data-testid="module-inspector-close"
            onClick={onClose}
            aria-label="Close resource inspector"
            title="Close resource inspector"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
        {/* Validation Banner */}
        <div
          data-testid="module-inspector-validation"
          className={`rounded-md border px-2.5 py-2 text-[11px] ${
            validation.valid && validation.summaryWarnings.length === 0
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
              : !validation.valid
                ? 'border-red-200 bg-red-50/80 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                : 'border-amber-200 bg-amber-50/80 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300'
          }`}
        >
          <div className="flex items-center gap-1.5 font-medium">
            {!validation.valid ? (
              <>
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{validation.summaryErrors.length} validation error(s)</span>
              </>
            ) : validation.summaryWarnings.length > 0 ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{validation.summaryWarnings[0]}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>Resource configuration valid</span>
              </>
            )}
          </div>
        </div>

        {/* Data source notice */}
        {resource.isDataSource && (
          <div className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-300">
            Read-only Terraform <code className="font-mono">data</code> lookup emitted in{' '}
            <code className="font-mono">{resource.fileGroup || 'main.tf'}</code>. Toggle{' '}
            <strong>Existing VPC</strong> vs <strong>Default VPC</strong> in the module header to change lookup behavior.
          </div>
        )}

        {/* 1. General Section (always rendered first) */}
        <section className="space-y-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            General
          </h3>

          <div className="space-y-1">
            <label
              htmlFor={`mod-res-logical-${resource.id}`}
              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              Resource Name <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-950">
              <span className="shrink-0 font-mono text-[11px] text-slate-500">
                {resource.resourceType}.
              </span>
              <input
                id={`mod-res-logical-${resource.id}`}
                type="text"
                disabled={!canEdit}
                value={resource.logicalName}
                onChange={(e) => {
                  setSaveNotice(null);
                  const cleaned = sanitizeTerraformId(e.target.value, resource.logicalName);
                  onLivePatch(resource.id, { logicalName: cleaned });
                }}
                className="h-8 w-full bg-transparent pl-0.5 font-mono text-xs text-slate-900 focus:outline-none dark:text-slate-100"
              />
            </div>
            {validation.fieldErrors.logicalName && (
              <p className="text-[11px] text-red-600 dark:text-red-400">
                {validation.fieldErrors.logicalName}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor={`mod-res-display-${resource.id}`}
              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              Display Label
            </label>
            <input
              id={`mod-res-display-${resource.id}`}
              type="text"
              disabled={!canEdit}
              value={resource.displayName}
              onChange={(e) => {
                setSaveNotice(null);
                onLivePatch(resource.id, { displayName: e.target.value });
              }}
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {supportsNameTag && !isTagsExpression && (
            <div className="space-y-1">
              <label
                htmlFor={`mod-res-tag-name-${resource.id}`}
                className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
              >
                {resource.resourceType === 'aws_subnet'
                  ? 'Subnet Name (tags.Name)'
                  : 'AWS Resource Name Tag (tags.Name)'}
              </label>
              <input
                id={`mod-res-tag-name-${resource.id}`}
                type="text"
                disabled={!canEdit}
                value={tagsMap.Name ?? ''}
                placeholder={resource.logicalName}
                onChange={(e) => {
                  const val = e.target.value;
                  const nextTags = { ...tagsMap };
                  if (val.trim()) {
                    nextTags.Name = val;
                  } else {
                    delete nextTags.Name;
                  }
                  updateConfigField('tags', nextTags);
                }}
                className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          )}

          {fields
            .filter((f) => f.section === 'General')
            .map((field) => renderField(field))}
        </section>

        {/* Remaining Sections: Resource References | Configuration | Tags */}
        {SECTION_ORDER.filter((s) => s !== 'General').map((sectionName) => {
          const sectionFields = fields.filter((f) => f.section === sectionName);
          if (sectionFields.length === 0) return null;

          return (
            <section
              key={sectionName}
              className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
            >
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {sectionName}
              </h3>
              {sectionFields.map((field) => renderField(field))}
            </section>
          );
        })}
      </div>

      {/* Inspector Footer: Reset + Save */}
      <div className="border-t border-slate-200 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/80">
        {saveNotice && (
          <div
            className={`mb-2 text-[11px] font-medium ${
              saveNotice === 'Saved'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {saveNotice}
          </div>
        )}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="module-inspector-reset"
            disabled={!canEdit || !hasUnsavedChanges}
            onClick={handleResetClick}
            className="flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            data-testid="module-inspector-save"
            disabled={!canEdit}
            onClick={handleSaveClick}
            className="flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
