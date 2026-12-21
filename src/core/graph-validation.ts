import { getResourceDefinition, sanitizeTerraformId } from './aws-catalog';
import type {
  CanvasEdge,
  CanvasNode,
  EdgeSemantics,
  ResourceNodeData,
  ValidationIssue,
} from './types';

export interface ParsedCidr {
  network: number;
  mask: number;
  prefix: number;
  start: number;
  end: number;
}

/**
 * Parse an IPv4 CIDR string (e.g. "10.0.1.0/24") into unsigned 32-bit range integers.
 * Returns null if syntax is invalid.
 */
export function parseIpv4Cidr(cidr: string): ParsedCidr | null {
  const match = cidr
    .trim()
    .match(
      /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/([0-9]|[1-2][0-9]|3[0-2])$/
    );
  if (!match) return null;

  const octets = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
  ];
  if (octets.some((o) => o < 0 || o > 255)) return null;

  const prefix = Number(match[5]);
  const ip =
    (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>>
      0);
  const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  const start = (ip & mask) >>> 0;
  const hostBits = 32 - prefix;
  const size = hostBits === 32 ? 0xffffffff : (1 << hostBits) - 1;
  const end = (start + size) >>> 0;

  return { network: start, mask, prefix, start, end };
}

export function isCidrSubsetOf(childCidr: string, parentCidr: string): boolean {
  const child = parseIpv4Cidr(childCidr);
  const parent = parseIpv4Cidr(parentCidr);
  if (!child || !parent) return false;
  return child.prefix >= parent.prefix && child.start >= parent.start && child.end <= parent.end;
}

export function doCidrsOverlap(cidrA: string, cidrB: string): boolean {
  const a = parseIpv4Cidr(cidrA);
  const b = parseIpv4Cidr(cidrB);
  if (!a || !b) return false;
  return a.start <= b.end && b.start <= a.end;
}

export function detectDependencyCycles(
  resourceNodes: Array<CanvasNode & { data: ResourceNodeData }>,
  depEdges: CanvasEdge[]
): Set<string> {
  const adj = new Map<string, string[]>();
  for (const n of resourceNodes) {
    adj.set(n.id, []);
  }
  for (const e of depEdges) {
    if (e.source === e.target) {
      adj.get(e.source)?.push(e.target);
    } else if (adj.has(e.source) && adj.has(e.target)) {
      adj.get(e.source)!.push(e.target);
    }
  }

  const visited = new Set<string>();
  const stack = new Set<string>();
  const cyclic = new Set<string>();

  function dfs(nodeId: string): boolean {
    visited.add(nodeId);
    stack.add(nodeId);
    for (const next of adj.get(nodeId) ?? []) {
      if (next === nodeId) {
        cyclic.add(nodeId);
        return true;
      }
      if (!visited.has(next)) {
        if (dfs(next)) {
          cyclic.add(nodeId);
          return true;
        }
      } else if (stack.has(next)) {
        cyclic.add(nodeId);
        cyclic.add(next);
        return true;
      }
    }
    stack.delete(nodeId);
    return false;
  }

  for (const n of resourceNodes) {
    if (!visited.has(n.id)) {
      dfs(n.id);
    }
  }
  return cyclic;
}

/**
 * Validate all resource nodes, graph dependencies, references, and CIDR containment/overlap.
 */
export function validateInfrastructureGraph(
  nodes: CanvasNode[],
  edges: CanvasEdge[]
): ValidationIssue[] {
  const resourceNodes = nodes.filter(
    (n): n is CanvasNode & { data: ResourceNodeData } => n.data?.kind === 'resource'
  );
  const depEdges = edges.filter((e) => e.data?.semantics === 'terraform_depends_on');

  const byId = new Map<string, CanvasNode & { data: ResourceNodeData }>();
  const byLogicalName = new Map<string, CanvasNode & { data: ResourceNodeData }>();
  for (const node of resourceNodes) {
    byId.set(node.id, node);
    byLogicalName.set(node.data.logicalName, node);
  }

  const issues: ValidationIssue[] = [];

  // 1. Self-loops & dependency cycles
  for (const edge of depEdges) {
    if (edge.source === edge.target) {
      const node = byId.get(edge.source);
      if (node) {
        issues.push({
          nodeId: node.id,
          logicalName: node.data.logicalName,
          resourceType: node.data.resourceType,
          severity: 'error',
          message: 'Resource cannot have a depends_on dependency on itself.',
        });
      }
    }
    const srcNode = nodes.find((n) => n.id === edge.source);
    const tgtNode = nodes.find((n) => n.id === edge.target);
    if (
      (srcNode && srcNode.data.kind !== 'resource') ||
      (tgtNode && tgtNode.data.kind !== 'resource')
    ) {
      const offending = srcNode?.data.kind === 'resource' ? srcNode : tgtNode;
      if (offending && offending.data.kind === 'resource') {
        issues.push({
          nodeId: offending.id,
          logicalName: offending.data.logicalName,
          resourceType: offending.data.resourceType,
          severity: 'error',
          message: 'Terraform depends_on edges can only connect Terraform resource nodes.',
        });
      }
    }
  }

  const cyclicNodes = detectDependencyCycles(resourceNodes, depEdges);
  for (const nodeId of cyclicNodes) {
    const node = byId.get(nodeId);
    if (node) {
      issues.push({
        nodeId: node.id,
        logicalName: node.data.logicalName,
        resourceType: node.data.resourceType,
        severity: 'error',
        message: 'Circular Terraform depends_on cycle detected between connected resources.',
      });
    }
  }

  // 2. Duplicate resource addresses + Zod schema checks + Reference checks
  const seenAddresses = new Map<string, string>();
  const subnetsByVpc = new Map<
    string,
    Array<{ node: CanvasNode & { data: ResourceNodeData }; cidr: string }>
  >();

  for (const node of resourceNodes) {
    const def = getResourceDefinition(node.data.resourceType);
    const addr = `${node.data.resourceType}.${sanitizeTerraformId(node.data.logicalName)}`;
    if (seenAddresses.has(addr)) {
      issues.push({
        nodeId: node.id,
        logicalName: node.data.logicalName,
        resourceType: node.data.resourceType,
        severity: 'error',
        message: `Duplicate Terraform resource address "${addr}". Rename logical identifier.`,
      });
    } else {
      seenAddresses.set(addr, node.id);
    }

    if (!def) {
      issues.push({
        nodeId: node.id,
        logicalName: node.data.logicalName,
        resourceType: node.data.resourceType,
        severity: 'warning',
        message: `Resource type "${node.data.resourceType}" uses a planned adapter and emits stub HCL.`,
      });
      continue;
    }

    const res = def.validateConfig(node.data.config);
    if (!res.valid) {
      for (const [field, msg] of Object.entries(res.errors)) {
        issues.push({
          nodeId: node.id,
          logicalName: node.data.logicalName,
          resourceType: node.data.resourceType,
          severity: 'error',
          field,
          message: msg,
        });
      }
    }

    // Validate all resource_ref fields point to an existing resource of the expected type
    for (const field of def.fields) {
      if (field.type !== 'resource_ref') continue;
      const rawVal = String(node.data.config[field.name] ?? '').trim();
      if (!rawVal) continue;
      const target = byLogicalName.get(rawVal);
      if (!target) {
        issues.push({
          nodeId: node.id,
          logicalName: node.data.logicalName,
          resourceType: node.data.resourceType,
          severity: 'error',
          field: field.name,
          message: `${field.label} references missing resource "${rawVal}". Reconnect or select a valid target.`,
        });
      } else if (
        field.refResourceTypes &&
        !field.refResourceTypes.includes(target.data.resourceType)
      ) {
        issues.push({
          nodeId: node.id,
          logicalName: node.data.logicalName,
          resourceType: node.data.resourceType,
          severity: 'error',
          field: field.name,
          message: `${field.label} cannot reference ${target.data.resourceType}.${rawVal}.`,
        });
      }
    }

    const cfg = node.data.config;

    // 3. Subnet CIDR containment inside parent VPC + collect for overlap checks
    if (node.data.resourceType === 'aws_subnet') {
      const vpcRef = String(cfg.vpc_ref ?? '').trim();
      const subnetCidr = String(cfg.cidr_block ?? '').trim();
      const parentVpc = vpcRef ? byLogicalName.get(vpcRef) : undefined;
      if (parentVpc && parentVpc.data.resourceType === 'aws_vpc') {
        const vpcCidr = String(parentVpc.data.config.cidr_block ?? '').trim();
        if (parseIpv4Cidr(subnetCidr) && parseIpv4Cidr(vpcCidr)) {
          if (!isCidrSubsetOf(subnetCidr, vpcCidr)) {
            issues.push({
              nodeId: node.id,
              logicalName: node.data.logicalName,
              resourceType: node.data.resourceType,
              severity: 'error',
              field: 'cidr_block',
              message: `Subnet CIDR ${subnetCidr} falls outside parent VPC (${vpcRef}) CIDR ${vpcCidr}.`,
            });
          }
          const list = subnetsByVpc.get(vpcRef) ?? [];
          list.push({ node, cidr: subnetCidr });
          subnetsByVpc.set(vpcRef, list);
        }
      }
    }

    // 4. Cross-VPC consistency checks for Route Tables & Compute/DB/LB
    if (node.data.resourceType === 'aws_route_table') {
      const rtVpc = String(cfg.vpc_ref ?? '').trim();
      const gwRef = String(cfg.gateway_ref ?? '').trim();
      const gw = gwRef ? byLogicalName.get(gwRef) : undefined;
      if (rtVpc && gw && gw.data.resourceType === 'aws_internet_gateway') {
        const gwVpc = String(gw.data.config.vpc_ref ?? '').trim();
        if (gwVpc && gwVpc !== rtVpc) {
          issues.push({
            nodeId: node.id,
            logicalName: node.data.logicalName,
            resourceType: node.data.resourceType,
            severity: 'error',
            field: 'gateway_ref',
            message: `Internet Gateway "${gwRef}" is attached to VPC "${gwVpc}", not "${rtVpc}".`,
          });
        }
      }
      const subRef = String(cfg.subnet_ref ?? '').trim();
      const sub = subRef ? byLogicalName.get(subRef) : undefined;
      if (rtVpc && sub && sub.data.resourceType === 'aws_subnet') {
        const subVpc = String(sub.data.config.vpc_ref ?? '').trim();
        if (subVpc && subVpc !== rtVpc) {
          issues.push({
            nodeId: node.id,
            logicalName: node.data.logicalName,
            resourceType: node.data.resourceType,
            severity: 'error',
            field: 'subnet_ref',
            message: `Subnet "${subRef}" belongs to VPC "${subVpc}", not "${rtVpc}".`,
          });
        }
      }
    }

    if (
      node.data.resourceType === 'aws_instance' ||
      node.data.resourceType === 'aws_lb' ||
      node.data.resourceType === 'aws_db_instance'
    ) {
      const subRef = String(cfg.subnet_ref ?? cfg.subnet_refs ?? '').trim();
      const sgRef = String(cfg.security_group_refs ?? '').trim();
      const subNode = subRef ? byLogicalName.get(subRef) : undefined;
      const sgNode = sgRef ? byLogicalName.get(sgRef) : undefined;
      if (subNode && sgNode) {
        const subVpc = String(subNode.data.config.vpc_ref ?? '').trim();
        const sgVpc = String(sgNode.data.config.vpc_ref ?? '').trim();
        if (subVpc && sgVpc && subVpc !== sgVpc) {
          issues.push({
            nodeId: node.id,
            logicalName: node.data.logicalName,
            resourceType: node.data.resourceType,
            severity: 'error',
            field: 'security_group_refs',
            message: `Security Group "${sgRef}" is in VPC "${sgVpc}", which differs from Subnet "${subRef}" VPC "${subVpc}".`,
          });
        }
      }
    }

    // 5. Security & best-practice warnings
    if (
      node.data.resourceType === 'aws_security_group' &&
      cfg.ingress_cidr === '0.0.0.0/0' &&
      Number(cfg.ingress_port) !== 443 &&
      Number(cfg.ingress_port) !== 80
    ) {
      issues.push({
        nodeId: node.id,
        logicalName: node.data.logicalName,
        resourceType: node.data.resourceType,
        severity: 'warning',
        field: 'ingress_cidr',
        message: `Port ${cfg.ingress_port} is open to 0.0.0.0/0. Restrict source CIDR before apply.`,
      });
    }
    if (node.data.resourceType === 'aws_s3_bucket' && cfg.block_public_access === false) {
      issues.push({
        nodeId: node.id,
        logicalName: node.data.logicalName,
        resourceType: node.data.resourceType,
        severity: 'warning',
        field: 'block_public_access',
        message: 'Public access block is disabled on S3 bucket.',
      });
    }
    if (node.data.resourceType === 'aws_db_instance' && cfg.publicly_accessible === true) {
      issues.push({
        nodeId: node.id,
        logicalName: node.data.logicalName,
        resourceType: node.data.resourceType,
        severity: 'warning',
        field: 'publicly_accessible',
        message: 'RDS instance is marked publicly accessible.',
      });
    }
    if (node.data.resourceType === 'aws_instance' && cfg.root_encrypted === false) {
      issues.push({
        nodeId: node.id,
        logicalName: node.data.logicalName,
        resourceType: node.data.resourceType,
        severity: 'warning',
        field: 'root_encrypted',
        message: 'EC2 root EBS volume encryption is disabled.',
      });
    }
  }

  // 6. Overlapping Subnet CIDRs within the same VPC
  for (const [vpcRef, entries] of subnetsByVpc.entries()) {
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        if (doCidrsOverlap(entries[i].cidr, entries[j].cidr)) {
          issues.push({
            nodeId: entries[j].node.id,
            logicalName: entries[j].node.data.logicalName,
            resourceType: entries[j].node.data.resourceType,
            severity: 'error',
            field: 'cidr_block',
            message: `CIDR ${entries[j].cidr} overlaps with sibling subnet "${entries[i].node.data.logicalName}" (${entries[i].cidr}) in VPC "${vpcRef}".`,
          });
        }
      }
    }
  }

  return issues;
}

export interface EdgeConnectionWiringResult {
  allowed: boolean;
  reason?: string;
  targetNodeId?: string;
  patchConfig?: Record<string, unknown>;
  edgeLabel: string;
}

interface WiringRule {
  parentType: string;
  childType: string;
  childField: string;
  edgeLabel: string;
}

const WIRING_RULES: WiringRule[] = [
  { parentType: 'aws_vpc', childType: 'aws_subnet', childField: 'vpc_ref', edgeLabel: 'vpc_id' },
  {
    parentType: 'aws_vpc',
    childType: 'aws_internet_gateway',
    childField: 'vpc_ref',
    edgeLabel: 'vpc_id',
  },
  { parentType: 'aws_vpc', childType: 'aws_route_table', childField: 'vpc_ref', edgeLabel: 'vpc_id' },
  {
    parentType: 'aws_vpc',
    childType: 'aws_security_group',
    childField: 'vpc_ref',
    edgeLabel: 'vpc_id',
  },
  {
    parentType: 'aws_internet_gateway',
    childType: 'aws_route_table',
    childField: 'gateway_ref',
    edgeLabel: 'gateway_id',
  },
  {
    parentType: 'aws_nat_gateway',
    childType: 'aws_route_table',
    childField: 'gateway_ref',
    edgeLabel: 'nat_gateway_id',
  },
  {
    parentType: 'aws_subnet',
    childType: 'aws_route_table',
    childField: 'subnet_ref',
    edgeLabel: 'subnet_assoc',
  },
  {
    parentType: 'aws_subnet',
    childType: 'aws_nat_gateway',
    childField: 'subnet_ref',
    edgeLabel: 'subnet_id',
  },
  {
    parentType: 'aws_subnet',
    childType: 'aws_instance',
    childField: 'subnet_ref',
    edgeLabel: 'subnet_id',
  },
  {
    parentType: 'aws_security_group',
    childType: 'aws_instance',
    childField: 'security_group_refs',
    edgeLabel: 'security_group',
  },
  {
    parentType: 'aws_iam_role',
    childType: 'aws_instance',
    childField: 'iam_instance_profile_ref',
    edgeLabel: 'instance_profile',
  },
  { parentType: 'aws_subnet', childType: 'aws_lb', childField: 'subnet_refs', edgeLabel: 'subnets' },
  {
    parentType: 'aws_security_group',
    childType: 'aws_lb',
    childField: 'security_group_refs',
    edgeLabel: 'security_group',
  },
  {
    parentType: 'aws_subnet',
    childType: 'aws_db_instance',
    childField: 'subnet_refs',
    edgeLabel: 'db_subnets',
  },
  {
    parentType: 'aws_security_group',
    childType: 'aws_db_instance',
    childField: 'security_group_refs',
    edgeLabel: 'security_group',
  },
];

/**
 * Resolves Terraform reference bindings when two canvas nodes are connected.
 * Works regardless of whether the user dragged from parent->child or child->parent.
 */
export function resolveEdgeConnectionWiring(
  sourceNode: CanvasNode | undefined,
  targetNode: CanvasNode | undefined,
  semantics: EdgeSemantics
): EdgeConnectionWiringResult {
  if (!sourceNode || !targetNode) {
    return { allowed: false, reason: 'Both source and target nodes must exist.', edgeLabel: 'Visual link' };
  }
  if (sourceNode.id === targetNode.id) {
    return { allowed: false, reason: 'A node cannot connect to itself.', edgeLabel: 'Visual link' };
  }
  if (
    semantics === 'terraform_depends_on' &&
    (sourceNode.data.kind !== 'resource' || targetNode.data.kind !== 'resource')
  ) {
    return {
      allowed: false,
      reason: 'Terraform depends_on connections can only link AWS resource nodes.',
      edgeLabel: 'depends_on',
    };
  }

  if (sourceNode.data.kind !== 'resource' || targetNode.data.kind !== 'resource') {
    return { allowed: true, edgeLabel: 'Visual link' };
  }

  const srcData = sourceNode.data;
  const tgtData = targetNode.data;

  // Check parent=source, child=target
  const forward = WIRING_RULES.find(
    (r) => r.parentType === srcData.resourceType && r.childType === tgtData.resourceType
  );
  if (forward) {
    return {
      allowed: true,
      targetNodeId: targetNode.id,
      patchConfig: { [forward.childField]: srcData.logicalName },
      edgeLabel: semantics === 'terraform_depends_on' ? 'depends_on' : forward.edgeLabel,
    };
  }

  // Check parent=target, child=source (user dragged from Subnet to VPC, etc.)
  const reverse = WIRING_RULES.find(
    (r) => r.parentType === tgtData.resourceType && r.childType === srcData.resourceType
  );
  if (reverse) {
    return {
      allowed: true,
      targetNodeId: sourceNode.id,
      patchConfig: { [reverse.childField]: tgtData.logicalName },
      edgeLabel: semantics === 'terraform_depends_on' ? 'depends_on' : reverse.edgeLabel,
    };
  }

  return {
    allowed: true,
    edgeLabel: semantics === 'terraform_depends_on' ? 'depends_on' : 'Visual link',
  };
}

/**
 * Propagate logicalName renames into any sibling nodes referencing oldLogicalName.
 */
export function propagateLogicalNameChange(
  nodes: CanvasNode[],
  renamedNodeId: string,
  oldLogicalName: string,
  newLogicalName: string
): CanvasNode[] {
  if (!oldLogicalName || oldLogicalName === newLogicalName) return nodes;
  const refFields = [
    'vpc_ref',
    'subnet_ref',
    'subnet_refs',
    'gateway_ref',
    'security_group_refs',
    'iam_instance_profile_ref',
  ];

  return nodes.map((n) => {
    if (n.id === renamedNodeId || n.data.kind !== 'resource') return n;
    let changed = false;
    const nextConfig = { ...n.data.config };
    for (const field of refFields) {
      if (nextConfig[field] === oldLogicalName) {
        nextConfig[field] = newLogicalName;
        changed = true;
      }
    }
    if (!changed) return n;
    return {
      ...n,
      data: {
        ...n.data,
        config: nextConfig,
      },
    };
  });
}
