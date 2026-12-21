import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type Edge,
  type Node,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import {
  AlertTriangle,
  ChevronDown,
  ClipboardPaste,
  Code2,
  Copy,
  LayoutGrid,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  Redo2,
  RefreshCw,
  Save,
  Scan,
  Trash2,
  Undo2,
} from 'lucide-react';
import { generateTerraformProject } from '../../core/hcl-generator';
import type { CanvasEdge, CanvasNode } from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';
import { ErrorBoundary } from '../common/ErrorBoundary';
import {
  AnnotationNode,
  Ec2Node,
  GroupNode,
  IgwNode,
  ResourceNode,
  RouteTableNode,
  S3Node,
  SecurityGroupNode,
  SubnetNode,
  VpcNode,
} from './CustomNodes';
import { ResourceInspector } from './ResourceInspector';
import { ResourcePalette } from './ResourcePalette';

const nodeTypes = {
  vpcNode: VpcNode,
  subnetNode: SubnetNode,
  securityGroupNode: SecurityGroupNode,
  ec2Node: Ec2Node,
  s3Node: S3Node,
  igwNode: IgwNode,
  routeTableNode: RouteTableNode,
  resourceNode: ResourceNode,
  groupNode: GroupNode,
  annotationNode: AnnotationNode,
};

function resolveReactFlowNodeType(node: CanvasNode): string {
  if (node.type === 'groupNode' || node.type === 'annotationNode') return node.type;
  if (node.data.kind !== 'resource') return 'resourceNode';
  switch (node.data.resourceType) {
    case 'aws_vpc':
      return 'vpcNode';
    case 'aws_subnet':
      return 'subnetNode';
    case 'aws_security_group':
      return 'securityGroupNode';
    case 'aws_instance':
      return 'ec2Node';
    case 'aws_s3_bucket':
      return 's3Node';
    case 'aws_internet_gateway':
      return 'igwNode';
    case 'aws_route_table':
      return 'routeTableNode';
    default:
      return 'resourceNode';
  }
}

function DesignerCanvasInner() {
  const projects = useStudioStore((s) => s.projects);
  const environments = useStudioStore((s) => s.environments);
  const activeProjectId = useStudioStore((s) => s.activeProjectId);
  const activeEnvironmentId = useStudioStore((s) => s.activeEnvironmentId);
  const activeSection = useStudioStore((s) => s.activeSection);
  const theme = useStudioStore((s) => s.theme);
  const selectedNodeId = useStudioStore((s) => s.selectedNodeId);
  const selectedEdgeId = useStudioStore((s) => s.selectedEdgeId);
  const activeEdgeSemantics = useStudioStore((s) => s.activeEdgeSemantics);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const clipboardNodes = useStudioStore((s) => s.clipboardNodes);

  const paletteOpen = useStudioStore((s) => s.paletteOpen);
  const inspectorOpen = useStudioStore((s) => s.inspectorOpen);
  const hclDrawerOpen = useStudioStore((s) => s.hclDrawerOpen);
  const designerFullscreen = useStudioStore((s) => s.designerFullscreen);
  const sidebarMode = useStudioStore((s) => s.sidebarMode);
  const hclHeight = useStudioStore((s) => s.panelSizes.hclHeight);

  const setEnvironmentGraph = useStudioStore((s) => s.setEnvironmentGraph);
  const addResourceNode = useStudioStore((s) => s.addResourceNode);
  const setSelectedNodeId = useStudioStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useStudioStore((s) => s.setSelectedEdgeId);
  const setActiveEdgeSemantics = useStudioStore((s) => s.setActiveEdgeSemantics);
  const deleteSelected = useStudioStore((s) => s.deleteSelected);
  const copyNodes = useStudioStore((s) => s.copyNodes);
  const pasteNodes = useStudioStore((s) => s.pasteNodes);
  const autoLayoutActiveEnv = useStudioStore((s) => s.autoLayoutActiveEnv);
  const connectNodes = useStudioStore((s) => s.connectNodes);
  const saveWorkspaceSnapshot = useStudioStore((s) => s.saveWorkspaceSnapshot);
  const reloadSavedWorkspace = useStudioStore((s) => s.reloadSavedWorkspace);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const setPaletteOpen = useStudioStore((s) => s.setPaletteOpen);
  const setInspectorOpen = useStudioStore((s) => s.setInspectorOpen);
  const setHclDrawerOpen = useStudioStore((s) => s.setHclDrawerOpen);
  const toggleDesignerFullscreen = useStudioStore((s) => s.toggleDesignerFullscreen);
  const setPanelSize = useStudioStore((s) => s.setPanelSize);
  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const setManualHclOverride = useStudioStore((s) => s.setManualHclOverride);
  const clearManualHclOverride = useStudioStore((s) => s.clearManualHclOverride);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const lastFittedEnvIdRef = useRef<string | null>(null);
  const isProgrammaticFitRef = useRef(false);
  const hasManualViewportRef = useRef(false);
  const fitResetTimerRef = useRef<number | null>(null);
  const lastObservedSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const nodeIdsRef = useRef<string[]>([]);
  const activeSectionRef = useRef(activeSection);
  const activeEnvIdRef = useRef<string | null>(null);
  const hclDragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const nodesInitialized = useNodesInitialized();

  const [selectedIds, setSelectedIds] = useState<{ nodes: string[]; edges: string[] }>({
    nodes: [],
    edges: [],
  });
  const [drawerFile, setDrawerFile] = useState('terraform/main.tf');
  const [canvasNotice, setCanvasNotice] = useState<{
    tone: 'info' | 'error';
    text: string;
  } | null>(null);
  const [previewCanvasWhenOverridden, setPreviewCanvasWhenOverridden] = useState(false);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);

  activeSectionRef.current = activeSection;
  activeEnvIdRef.current = activeEnv?.id ?? null;
  nodeIdsRef.current = activeEnv?.nodes.map((n) => n.id) ?? [];

  const generation = useMemo(() => {
    if (!activeProject || !activeEnv) return null;
    return generateTerraformProject(activeProject, activeEnv);
  }, [activeProject, activeEnv]);

  const runFitView = useCallback(
    (duration = 180) => {
      if (fitResetTimerRef.current !== null) {
        window.clearTimeout(fitResetTimerRef.current);
      }
      isProgrammaticFitRef.current = true;
      void Promise.resolve(fitView({ padding: 0.14, duration })).finally(() => {
        if (fitResetTimerRef.current !== null) {
          window.clearTimeout(fitResetTimerRef.current);
          fitResetTimerRef.current = null;
        }
        isProgrammaticFitRef.current = false;
      });
      fitResetTimerRef.current = window.setTimeout(() => {
        isProgrammaticFitRef.current = false;
        fitResetTimerRef.current = null;
      }, duration + 180);
    },
    [fitView]
  );

  // Clean up programmatic fitView timer on unmount
  useEffect(() => {
    return () => {
      if (fitResetTimerRef.current !== null) {
        window.clearTimeout(fitResetTimerRef.current);
      }
    };
  }, []);

  // Frame initial viewport only once per environment after nodes finish measuring inside a visible container
  useEffect(() => {
    if (activeSection !== 'designer' || !activeEnv || !nodesInitialized) return;
    if (lastFittedEnvIdRef.current !== activeEnv.id) {
      hasManualViewportRef.current = false;
      let innerRaf = 0;
      const outerRaf = requestAnimationFrame(() => {
        innerRaf = requestAnimationFrame(() => {
          const rect = wrapperRef.current?.getBoundingClientRect();
          if (rect && rect.width > 0 && rect.height > 0) {
            lastFittedEnvIdRef.current = activeEnv.id;
            runFitView(150);
          }
        });
      });
      return () => {
        cancelAnimationFrame(outerRaf);
        cancelAnimationFrame(innerRaf);
      };
    }
  }, [activeEnv, activeSection, nodesInitialized, runFitView]);

  // Observe canvas container size changes (sidebar collapse/expand, palette/inspector toggles, HCL resize, fullscreen)
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    let settleTimer: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      const nextHeight = Math.round(entry.contentRect.height);
      if (nextWidth <= 0 || nextHeight <= 0) return;

      const prev = lastObservedSizeRef.current;
      if (
        Math.abs(nextWidth - prev.width) < 1 &&
        Math.abs(nextHeight - prev.height) < 1
      ) {
        return;
      }
      lastObservedSizeRef.current = { width: nextWidth, height: nextHeight };

      // Skip initial mount observation; initial framing runs after nodesInitialized
      if (prev.width === 0 && prev.height === 0) {
        return;
      }

      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
      // Wait for CSS width transitions to finish settling before syncing React Flow dimensions & optional auto-fit
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        window.dispatchEvent(new Event('resize'));
        if (nodeIdsRef.current.length > 0) {
          updateNodeInternals(nodeIdsRef.current);
        }
        requestAnimationFrame(() => {
          if (
            activeSectionRef.current === 'designer' &&
            !hasManualViewportRef.current &&
            activeEnvIdRef.current &&
            lastFittedEnvIdRef.current === activeEnvIdRef.current &&
            nodeIdsRef.current.length > 0
          ) {
            runFitView(140);
          }
        });
      }, 120);
    });

    observer.observe(el);
    return () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
      observer.disconnect();
    };
  }, [runFitView, updateNodeInternals]);

  // Sync React Flow dimensions after returning to Visual Designer or toggling layout panels
  useEffect(() => {
    if (activeSection !== 'designer') return;
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [activeSection, sidebarMode, paletteOpen, inspectorOpen, hclDrawerOpen, designerFullscreen]);

  const rfNodes: Node[] = useMemo(() => {
    if (!activeEnv) return [];
    return activeEnv.nodes.map((n) => {
      const targetZ = n.type === 'groupNode' ? -10 : 10;
      const targetType = resolveReactFlowNodeType(n);
      const nodeObj = n as unknown as Node;
      if (nodeObj.zIndex === targetZ && nodeObj.type === targetType) return nodeObj;
      return { ...nodeObj, type: targetType, zIndex: targetZ };
    });
  }, [activeEnv?.nodes]);

  const rfEdges: Edge[] = useMemo(() => {
    if (!activeEnv) return [];
    return activeEnv.edges.map((e) => {
      const isDep = e.data?.semantics === 'terraform_depends_on';
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        label: e.data?.label ?? (isDep ? 'depends_on' : 'Visual link'),
        animated: isDep,
        style: isDep
          ? { stroke: '#d97706', strokeWidth: 2 }
          : { stroke: '#64748b', strokeWidth: 1.5, strokeDasharray: '5 4' },
        labelStyle: {
          fontSize: 10,
          fontFamily: 'JetBrains Mono, monospace',
          fill: isDep ? '#b45309' : '#94a3b8',
        },
        labelBgStyle: {
          fill: theme === 'dark' ? '#0f172a' : '#ffffff',
          fillOpacity: 0.92,
        },
        markerEnd: isDep
          ? { type: MarkerType.ArrowClosed, color: '#d97706' }
          : undefined,
        data: e.data,
      } as Edge;
    });
  }, [activeEnv?.edges, theme]);

  const onNodesChange: OnNodesChange<Node> = useCallback(
    (changeset) => {
      if (!activeEnv) return;
      const posChanges = changeset.getByType('position');
      const hasDragStop = posChanges.some((c) => c.dragging === false);
      const next = changeset.applyTo(activeEnv.nodes as unknown as Node[]);
      setEnvironmentGraph(
        activeEnv.id,
        next as unknown as CanvasNode[],
        activeEnv.edges,
        hasDragStop
      );
    },
    [activeEnv, setEnvironmentGraph]
  );

  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changeset) => {
      if (!activeEnv) return;
      const hasRemove = changeset.getByType('remove').length > 0;
      const next = changeset.applyTo(activeEnv.edges as unknown as Edge[]);
      setEnvironmentGraph(
        activeEnv.id,
        activeEnv.nodes,
        next as unknown as CanvasEdge[],
        hasRemove
      );
    },
    [activeEnv, setEnvironmentGraph]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!activeEnv || !connection.source || !connection.target) return;
      const res = connectNodes({
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
      });
      if (!res.ok && res.error) {
        setCanvasNotice({ tone: 'error', text: res.error });
        setTimeout(() => setCanvasNotice(null), 3500);
      } else {
        setCanvasNotice(null);
      }
    },
    [activeEnv, connectNodes]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const resourceType = event.dataTransfer.getData('application/tfvs-resource-type');
      if (!resourceType) return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      addResourceNode(resourceType, position);
    },
    [addResourceNode, screenToFlowPosition]
  );

  const handleHclResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    hclDragRef.current = { startY: e.clientY, startHeight: hclHeight };
    const onMove = (ev: PointerEvent) => {
      if (!hclDragRef.current) return;
      const delta = hclDragRef.current.startY - ev.clientY;
      setPanelSize('hclHeight', hclDragRef.current.startHeight + delta);
    };
    const onUp = () => {
      hclDragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Keyboard shortcuts for Undo / Redo / Copy / Paste / Delete / Exit Fullscreen
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && designerFullscreen) {
        toggleDesignerFullscreen();
        return;
      }

      if (activeSection !== 'designer') return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable ||
        target?.closest('.monaco-editor')
      ) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (
        (mod && e.key.toLowerCase() === 'y') ||
        (mod && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        if (selectedIds.nodes.length > 0) {
          copyNodes(selectedIds.nodes);
        }
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        pasteNodes();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.nodes.length > 0 || selectedIds.edges.length > 0) {
          e.preventDefault();
          deleteSelected(selectedIds.nodes, selectedIds.edges);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    activeSection,
    copyNodes,
    deleteSelected,
    designerFullscreen,
    pasteNodes,
    redo,
    selectedIds,
    toggleDesignerFullscreen,
    undo,
  ]);

  if (!activeEnv) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500 dark:text-slate-400">
        Select or create an environment to open the Visual Designer.
      </div>
    );
  }

  const activeFileObj =
    generation?.files.find((f) => f.path === drawerFile) ?? generation?.files[0];
  const hasSelection = Boolean(selectedNodeId || selectedEdgeId);

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col md:flex-row overflow-hidden">
      <ResourcePalette />

      {/* Center Canvas + Integrated Terraform HCL Editor */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact Single-Row IDE Canvas Toolbar */}
        <div
          role="toolbar"
          aria-label="Visual Designer Controls"
          className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800/90 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setPaletteOpen(!paletteOpen)}
              aria-label="Toggle resource palette"
              aria-pressed={paletteOpen}
              title={paletteOpen ? 'Hide Resource Library' : 'Show Resource Library'}
              className={`flex h-7 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                paletteOpen
                  ? 'border-indigo-500/60 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <PanelLeft className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Palette</span>
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

            <button
              type="button"
              onClick={undo}
              disabled={undoStack.length === 0}
              aria-label="Undo canvas change"
              title="Undo (Ctrl+Z)"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={redoStack.length === 0}
              aria-label="Redo canvas change"
              title="Redo (Ctrl+Y)"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

            <button
              type="button"
              onClick={() => copyNodes(selectedIds.nodes)}
              disabled={selectedIds.nodes.length === 0}
              aria-label="Copy selected resources"
              title="Copy selected"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={pasteNodes}
              disabled={clipboardNodes.length === 0}
              aria-label="Paste copied resources"
              title="Paste"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => deleteSelected(selectedIds.nodes, selectedIds.edges)}
              disabled={selectedIds.nodes.length === 0 && selectedIds.edges.length === 0}
              aria-label="Delete selected items"
              title="Delete selected"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

            <button
              type="button"
              onClick={autoLayoutActiveEnv}
              aria-label="Auto-layout canvas nodes"
              title="Auto-Layout canvas nodes"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Layout</span>
            </button>

            <button
              type="button"
              onClick={() => {
                hasManualViewportRef.current = false;
                runFitView(200);
              }}
              data-testid="fit-to-screen-button"
              aria-label="Fit to Screen"
              title="Fit all infrastructure nodes to screen"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Scan className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Fit</span>
            </button>

            <button
              type="button"
              onClick={() => {
                saveWorkspaceSnapshot();
                setCanvasNotice({ tone: 'info', text: 'Saved project & canvas snapshot locally.' });
                setTimeout(() => setCanvasNotice(null), 2400);
              }}
              aria-label="Save project snapshot"
              title="Save project snapshot"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Save</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const res = reloadSavedWorkspace();
                setCanvasNotice({ tone: res.ok ? 'info' : 'error', text: res.message });
                setTimeout(() => setCanvasNotice(null), 2400);
              }}
              aria-label="Reload saved workspace"
              title="Reload last saved snapshot"
              className="flex h-7 items-center gap-1 rounded border border-slate-200 px-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Reload</span>
            </button>
          </div>

          {/* Right Panel Toggles, Connection Mode, Fullscreen */}
          <div className="flex items-center gap-1 shrink-0">
            <div
              role="group"
              aria-label="Connection drawing mode"
              className="hidden sm:flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800"
            >
              <button
                type="button"
                onClick={() => setActiveEdgeSemantics('architectural')}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeEdgeSemantics === 'architectural'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Link
              </button>
              <button
                type="button"
                onClick={() => setActiveEdgeSemantics('terraform_depends_on')}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeEdgeSemantics === 'terraform_depends_on'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                depends_on
              </button>
            </div>

            <button
              type="button"
              onClick={() => setHclDrawerOpen(!hclDrawerOpen)}
              aria-label="Toggle Terraform HCL editor"
              aria-pressed={hclDrawerOpen}
              title={hclDrawerOpen ? 'Hide Terraform HCL Editor' : 'Open Terraform HCL Editor'}
              className={`flex h-7 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                hclDrawerOpen
                  ? 'border-indigo-500/60 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>HCL</span>
            </button>

            <button
              type="button"
              onClick={() => setInspectorOpen(!inspectorOpen)}
              aria-label="Toggle resource inspector"
              aria-pressed={inspectorOpen}
              title={inspectorOpen ? 'Hide Inspector Panel' : 'Show Inspector Panel'}
              className={`flex h-7 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                inspectorOpen
                  ? 'border-indigo-500/60 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <PanelRight className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Inspector</span>
              {!inspectorOpen && hasSelection && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-indigo-500"
                />
              )}
            </button>

            <button
              type="button"
              onClick={toggleDesignerFullscreen}
              data-testid="fullscreen-canvas-button"
              aria-label={designerFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
              aria-pressed={designerFullscreen}
              title={designerFullscreen ? 'Exit Full Screen (Esc)' : 'Full Screen Canvas Mode'}
              className={`flex h-7 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                designerFullscreen
                  ? 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-500'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {designerFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              <span className={designerFullscreen ? 'hidden sm:inline' : 'hidden 2xl:inline'}>
                {designerFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              </span>
            </button>
          </div>
        </div>

        {canvasNotice && (
          <div
            role="status"
            className={`flex items-center gap-2 border-b px-3 py-1.5 text-xs ${
              canvasNotice.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
            }`}
          >
            <span>{canvasNotice.text}</span>
          </div>
        )}

        {/* React Flow Canvas */}
        <div
          ref={wrapperRef}
          data-testid="visual-designer-canvas"
          className="relative min-h-0 min-w-0 w-full flex-1 overflow-hidden bg-slate-50 dark:bg-slate-950"
        >
          <ErrorBoundary areaName="React Flow Canvas">
            <ReactFlow
              className="h-full w-full"
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onDragOver={onDragOver}
              onDrop={onDrop}
              onMoveEnd={(event) => {
                if (event !== null && !isProgrammaticFitRef.current) {
                  hasManualViewportRef.current = true;
                }
              }}
              onNodeClick={(_, node) => setSelectedNodeId(node.id)}
              onEdgeClick={(_, edge) => setSelectedEdgeId(edge.id)}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
              }}
              onSelectionChange={({ nodes, edges }) => {
                const nextNodes = nodes.map((n) => n.id);
                const nextEdges = edges.map((e) => e.id);
                setSelectedIds((prev) => {
                  const sameN =
                    prev.nodes.length === nextNodes.length &&
                    prev.nodes.every((id, idx) => id === nextNodes[idx]);
                  const sameE =
                    prev.edges.length === nextEdges.length &&
                    prev.edges.every((id, idx) => id === nextEdges[idx]);
                  if (sameN && sameE) return prev;
                  return { nodes: nextNodes, edges: nextEdges };
                });
              }}
              deleteKeyCode={null}
              multiSelectionKeyCode="Shift"
              forceColorMode={theme}
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={18}
                size={1}
                color={theme === 'dark' ? '#1e293b' : '#cbd5e1'}
              />
              <Controls position="bottom-left" />
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                style={{ width: 124, height: 80 }}
                nodeColor={(n) =>
                  n.type === 'groupNode'
                    ? 'transparent'
                    : theme === 'dark'
                      ? '#4f46e5'
                      : '#6366f1'
                }
              />
            </ReactFlow>
          </ErrorBoundary>

          {activeEnv.nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
              <div className="pointer-events-auto max-w-sm rounded-lg border border-dashed border-slate-300 bg-white/95 p-5 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900/95">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Empty Environment Canvas
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Drag AWS resources from the Resource Palette or use the quick-add button to start designing {activeEnv.name}.
                </p>
                {!paletteOpen && (
                  <button
                    type="button"
                    onClick={() => setPaletteOpen(true)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    <PanelLeft className="h-3.5 w-3.5" />
                    <span>Open Resource Palette</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Collapsible & Resizable Integrated Terraform HCL Editor */}
        {hclDrawerOpen && generation && (() => {
          const filePath = activeFileObj?.path ?? '';
          const manualOverride = activeEnv.manualHclOverrides[filePath];
          const baseGenerated = activeEnv.manualHclBaseGenerated?.[filePath];
          const hasOverride = typeof manualOverride === 'string';
          const hasConflict =
            hasOverride &&
            typeof baseGenerated === 'string' &&
            baseGenerated !== activeFileObj?.content;
          const displayed =
            hasOverride && !previewCanvasWhenOverridden
              ? manualOverride
              : activeFileObj?.content ?? '';

          return (
            <section
              aria-label="Integrated Terraform HCL Editor"
              data-testid="live-hcl-drawer"
              style={{ height: `${hclHeight}px` }}
              className="relative flex min-h-[140px] max-h-[60vh] shrink-0 flex-col border-t border-slate-200 bg-slate-950 text-slate-100 dark:border-slate-800/90"
            >
              {/* Top Horizontal Resize Handle */}
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize Terraform HCL editor"
                onPointerDown={handleHclResizePointerDown}
                className="h-1.5 w-full cursor-row-resize bg-transparent hover:bg-indigo-500/50 transition-colors shrink-0"
              />

              {/* HCL Panel Header */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-3 py-1.5">
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                  {generation.files.slice(0, 6).map((f) => {
                    const fileOverridden =
                      typeof activeEnv.manualHclOverrides[f.path] === 'string';
                    return (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => {
                          setDrawerFile(f.path);
                          setPreviewCanvasWhenOverridden(false);
                        }}
                        className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                          activeFileObj?.path === f.path
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                        }`}
                      >
                        <span>{f.path.replace('terraform/', '')}</span>
                        {fileOverridden && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-amber-400"
                            title="Manual HCL edit active"
                          />
                        )}
                      </button>
                    );
                  })}

                  {hasOverride && (
                    <div className="ml-2 flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewCanvasWhenOverridden((v) => !v)}
                        className="flex items-center gap-1 rounded border border-amber-500/50 bg-amber-950/60 px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-900/60 whitespace-nowrap"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        <span>
                          {previewCanvasWhenOverridden
                            ? 'Showing Canvas HCL (View Manual)'
                            : hasConflict
                              ? 'Canvas Changed · View Canvas HCL'
                              : 'Manual Edit Active · View Canvas'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearManualHclOverride(filePath);
                          setPreviewCanvasWhenOverridden(false);
                        }}
                        className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700 whitespace-nowrap"
                      >
                        Accept Canvas
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0 border-l border-slate-800 pl-3">
                  <span className="hidden sm:inline font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                    {generation.resourceCount} resources · {generation.dependencyEdgeCount} depends_on
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveSection('code')}
                    className="rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-indigo-300 hover:bg-slate-700 whitespace-nowrap"
                  >
                    Full Code View
                  </button>
                  <button
                    type="button"
                    onClick={() => setHclDrawerOpen(false)}
                    aria-label="Collapse Terraform HCL editor"
                    title="Collapse HCL Editor"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Editable Monaco HCL Body */}
              <div className="min-h-0 flex-1 overflow-hidden">
                <ErrorBoundary areaName="Inline HCL Editor">
                  <Editor
                    height="100%"
                    path={`drawer-${activeEnv.id}/${filePath}`}
                    language="hcl"
                    theme={theme === 'dark' ? 'vs-dark' : 'vs'}
                    value={displayed}
                    onChange={(val) => {
                      if (previewCanvasWhenOverridden || !activeFileObj) return;
                      if (typeof val === 'string' && val !== activeFileObj.content) {
                        setManualHclOverride(
                          filePath,
                          val,
                          activeFileObj.content
                        );
                      } else if (val === activeFileObj.content && hasOverride) {
                        clearManualHclOverride(filePath);
                      }
                    }}
                    options={{
                      readOnly: previewCanvasWhenOverridden,
                      minimap: { enabled: false },
                      fontSize: 12,
                      fontFamily: "'JetBrains Mono', monospace",
                      lineNumbers: 'on',
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      tabSize: 2,
                      wordWrap: 'on',
                      padding: { top: 8, bottom: 8 },
                    }}
                  />
                </ErrorBoundary>
              </div>
            </section>
          );
        })()}
      </div>

      <ResourceInspector />
    </div>
  );
}

export function VisualDesigner() {
  return (
    <ReactFlowProvider>
      <DesignerCanvasInner />
    </ReactFlowProvider>
  );
}
