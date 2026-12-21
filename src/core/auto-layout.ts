import type { CanvasNode } from './types';

const LAYER_ORDER: Record<string, number> = {
  aws_vpc: 0,
  aws_internet_gateway: 1,
  aws_subnet: 1,
  aws_nat_gateway: 2,
  aws_route_table: 2,
  aws_security_group: 2,
  aws_iam_role: 2,
  aws_lb: 3,
  aws_instance: 3,
  aws_db_instance: 4,
  aws_s3_bucket: 4,
};

/**
 * Deterministic column-layered auto-layout for infrastructure nodes.
 * Preserves group and annotation nodes while organizing resource nodes cleanly
 * by architectural tier without overlaps.
 */
export function computeAutoLayout(nodes: CanvasNode[]): CanvasNode[] {
  const columns = new Map<number, CanvasNode[]>();
  const nonResourceNodes: CanvasNode[] = [];

  for (const node of nodes) {
    if (node.data.kind !== 'resource') {
      nonResourceNodes.push(node);
      continue;
    }
    const layer = LAYER_ORDER[node.data.resourceType] ?? 3;
    const list = columns.get(layer) ?? [];
    list.push(node);
    columns.set(layer, list);
  }

  const colWidth = 310;
  const rowHeight = 165;
  const startX = 60;
  const startY = 80;

  const positionedResources: CanvasNode[] = [];
  const sortedLayers = Array.from(columns.keys()).sort((a, b) => a - b);

  sortedLayers.forEach((layerIdx, colIndex) => {
    const colNodes = columns.get(layerIdx) ?? [];
    colNodes.sort((a, b) => {
      const aName = a.data.kind === 'resource' ? a.data.logicalName : a.id;
      const bName = b.data.kind === 'resource' ? b.data.logicalName : b.id;
      return aName.localeCompare(bName);
    });

    colNodes.forEach((node, rowIdx) => {
      positionedResources.push({
        ...node,
        position: {
          x: startX + colIndex * colWidth,
          y: startY + rowIdx * rowHeight,
        },
      });
    });
  });

  return [...nonResourceNodes, ...positionedResources];
}
