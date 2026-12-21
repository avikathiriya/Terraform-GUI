import React, { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  AWS_RESOURCE_CATALOG,
  PLANNED_MULTICLOUD_ADAPTERS,
} from '../../core/aws-catalog';
import { useStudioStore } from '../../store/useStudioStore';
import { AwsResourceIcon, CloudProviderBadgeIcon } from '../icons/CloudIcons';

export function ResourceLibraryView() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const addResourceNode = useStudioStore((s) => s.addResourceNode);
  const setActiveSection = useStudioStore((s) => s.setActiveSection);

  const awsItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(AWS_RESOURCE_CATALOG).filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Cloud Resource Library
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Provider-specific resource schemas with dedicated Zod validation and Terraform HCL generators.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label="Search resource library"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search AWS resources..."
                className="h-9 w-60 rounded-md border border-slate-200 bg-white pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {['All', 'Networking', 'Compute', 'Security & IAM', 'Storage', 'Database'].map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  category === cat
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            )
          )}
        </div>

        {/* AWS MVP Catalog */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {awsItems.map((res) => (
            <div
              key={res.type}
              className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                      <AwsResourceIcon resourceType={res.type} className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {res.label}
                      </h2>
                      <div className="font-mono text-[11px] text-slate-500">
                        {res.type}
                      </div>
                    </div>
                  </div>
                  <CloudProviderBadgeIcon provider="aws" className="h-5 w-5 shrink-0" />
                </div>

                <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {res.description}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span>{res.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{res.fields.length} schema fields</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {res.supportsBulkImportInPhase3
                      ? 'Phase 3 Bulk Import'
                      : 'Manual ID Import'}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                <span className="font-mono text-[11px] text-slate-500 truncate max-w-[160px]">
                  {res.estimatedMonthlyUsdHint ?? 'Usage-based'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    addResourceNode(res.type);
                    setActiveSection('designer');
                  }}
                  className="flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add to Canvas</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Planned Azure & GCP Adapters */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Extensible Provider Adapters (Azure &amp; GCP — Phase 4)
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Provider schemas are strictly isolated per cloud. Azure and GCP adapters plug into the unified canvas without sharing generic resource definitions.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PLANNED_MULTICLOUD_ADAPTERS.map((item) => (
              <div
                key={item.type}
                className="flex items-center justify-between rounded-md border border-dashed border-slate-200 p-3 dark:border-slate-800"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CloudProviderBadgeIcon provider={item.provider} className="h-5 w-5 shrink-0" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                      {item.label}
                    </div>
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      {item.type}
                    </div>
                  </div>
                </div>
                <span className="ml-2 text-[11px] font-mono text-slate-400 shrink-0">
                  {item.phase}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
