import React, { useMemo, useRef, useState } from 'react';
import { Box, PanelLeftClose, Plus, Search, StickyNote, X } from 'lucide-react';
import {
  AWS_RESOURCE_CATALOG,
  PLANNED_MULTICLOUD_ADAPTERS,
} from '../../core/aws-catalog';
import type { ResourceCategory } from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';
import { AwsResourceIcon, CloudProviderBadgeIcon } from '../icons/CloudIcons';

const CATEGORIES: ResourceCategory[] = [
  'Networking',
  'Compute',
  'Security & IAM',
  'Storage',
  'Database',
];

export function ResourcePalette() {
  const [filter, setFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ResourceCategory | 'All'>('All');

  const activeProviderFilter = useStudioStore((s) => s.activeProviderFilter);
  const paletteOpen = useStudioStore((s) => s.paletteOpen);
  const paletteWidth = useStudioStore((s) => s.panelSizes.paletteWidth);
  const setPaletteOpen = useStudioStore((s) => s.setPaletteOpen);
  const setPanelSize = useStudioStore((s) => s.setPanelSize);
  const addResourceNode = useStudioStore((s) => s.addResourceNode);
  const addGroupNode = useStudioStore((s) => s.addGroupNode);
  const addAnnotationNode = useStudioStore((s) => s.addAnnotationNode);

  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const awsResources = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return Object.values(AWS_RESOURCE_CATALOG).filter((res) => {
      if (selectedCategory !== 'All' && res.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        res.label.toLowerCase().includes(q) ||
        res.type.toLowerCase().includes(q) ||
        res.description.toLowerCase().includes(q)
      );
    });
  }, [filter, selectedCategory]);

  const plannedResources = useMemo(() => {
    if (activeProviderFilter === 'aws') return [];
    const q = filter.trim().toLowerCase();
    return PLANNED_MULTICLOUD_ADAPTERS.filter((item) => {
      if (activeProviderFilter !== 'all' && item.provider !== activeProviderFilter) {
        return false;
      }
      if (!q) return true;
      return item.label.toLowerCase().includes(q) || item.type.toLowerCase().includes(q);
    });
  }, [activeProviderFilter, filter]);

  const handleDragStart = (event: React.DragEvent, resourceType: string) => {
    event.dataTransfer.setData('application/tfvs-resource-type', resourceType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = { startX: e.clientX, startWidth: paletteWidth };
    const onMove = (ev: PointerEvent) => {
      if (!dragStartRef.current) return;
      const delta = ev.clientX - dragStartRef.current.startX;
      setPanelSize('paletteWidth', dragStartRef.current.startWidth + delta);
    };
    const onUp = () => {
      dragStartRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (!paletteOpen) return null;

  return (
    <aside
      aria-label="Resource Library Palette"
      data-testid="resource-palette-panel"
      style={{ width: `${paletteWidth}px` }}
      className="fixed inset-y-12 left-0 z-30 flex h-[calc(100%-3rem)] shrink-0 flex-col border-r border-slate-200 bg-white shadow-xl md:static md:z-auto md:h-full md:shadow-none dark:border-slate-800/90 dark:bg-slate-900"
    >
      <div className="border-b border-slate-200 p-2.5 dark:border-slate-800/90">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              Resource Library
            </h2>
            <span className="font-mono text-[10.5px] text-slate-500 tabular-nums shrink-0">
              11 AWS
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPaletteOpen(false)}
            aria-label="Collapse resource library"
            title="Collapse Resource Library"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
          >
            <PanelLeftClose className="hidden h-3.5 w-3.5 md:block" />
            <X className="h-3.5 w-3.5 md:hidden" />
          </button>
        </div>

        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Filter palette resources"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter AWS resources..."
            className="h-7 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-100"
          />
        </div>

        <div className="mt-2 flex flex-wrap gap-1">
          {(['All', ...CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors whitespace-nowrap ${
                selectedCategory === cat
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {cat === 'Security & IAM' ? 'IAM / SG' : cat}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {awsResources.map((res) => (
          <div
            key={res.type}
            draggable
            onDragStart={(e) => handleDragStart(e, res.type)}
            className="group flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-2 text-left transition-colors hover:border-indigo-400/70 hover:bg-indigo-50/30 cursor-grab active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-indigo-500/60 dark:hover:bg-indigo-950/20"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 dark:border-slate-700/80 dark:bg-slate-800">
                <AwsResourceIcon resourceType={res.type} className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                  {res.label}
                </div>
                <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {res.type}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => addResourceNode(res.type)}
              aria-label={`Add ${res.label} to canvas`}
              title={`Add ${res.label} to canvas`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-500 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-indigo-600 dark:hover:text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}

        {awsResources.length === 0 && (
          <div className="px-2 py-4 text-center text-xs text-slate-500">
            No AWS resources match your filter.
          </div>
        )}

        {plannedResources.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="px-1 pb-1.5 text-[11px] font-medium text-slate-500">
              Planned Multi-Cloud Adapters (Phase 4)
            </div>
            <div className="space-y-1">
              {plannedResources.map((item) => (
                <div
                  key={item.type}
                  className="flex items-center justify-between rounded-md border border-dashed border-slate-200 px-2 py-1.5 opacity-75 dark:border-slate-800"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CloudProviderBadgeIcon provider={item.provider} className="h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {item.label}
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-400">
                        {item.type}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Canvas Helpers: Group & Annotation */}
      <div className="border-t border-slate-200 p-2 grid grid-cols-2 gap-1.5 dark:border-slate-800/90">
        <button
          type="button"
          onClick={() => addGroupNode()}
          className="flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Box className="h-3.5 w-3.5" />
          <span>Add Group</span>
        </button>
        <button
          type="button"
          onClick={() => addAnnotationNode()}
          className="flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <StickyNote className="h-3.5 w-3.5" />
          <span>Add Note</span>
        </button>
      </div>

      {/* Desktop Resize Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize resource library panel"
        onPointerDown={handleResizePointerDown}
        className="hidden md:block absolute top-0 right-0 h-full w-1 cursor-col-resize hover:bg-indigo-500/50 transition-colors"
      />
    </aside>
  );
}
