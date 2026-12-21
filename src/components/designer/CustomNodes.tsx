import React from 'react';
import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react';
import { AlertCircle, CheckCircle2, Link2, StickyNote } from 'lucide-react';
import { getResourceDefinition } from '../../core/aws-catalog';
import type {
  AnnotationNodeData,
  GroupNodeData,
  ResourceNodeData,
} from '../../core/types';
import { AwsResourceIcon, CloudProviderBadgeIcon } from '../icons/CloudIcons';

interface TelemetryRow {
  label: string;
  value: string;
  warning?: boolean;
}

function getTypeAccentClass(resourceType: string): string {
  switch (resourceType) {
    case 'aws_vpc':
    case 'aws_subnet':
    case 'aws_internet_gateway':
    case 'aws_route_table':
    case 'aws_nat_gateway':
    case 'aws_lb':
      return 'border-t-2 border-t-sky-500';
    case 'aws_security_group':
    case 'aws_iam_role':
      return 'border-t-2 border-t-amber-500';
    case 'aws_s3_bucket':
      return 'border-t-2 border-t-emerald-500';
    case 'aws_instance':
      return 'border-t-2 border-t-indigo-500';
    case 'aws_db_instance':
      return 'border-t-2 border-t-violet-500';
    default:
      return '';
  }
}

function getTypedTelemetry(nodeData: ResourceNodeData): TelemetryRow[] {
  const cfg = nodeData.config;
  switch (nodeData.resourceType) {
    case 'aws_vpc':
      return [
        { label: 'CIDR', value: String(cfg.cidr_block || 'Unset'), warning: !cfg.cidr_block },
        {
          label: 'DNS',
          value: cfg.enable_dns_hostnames ? 'Support + Hostnames' : 'Basic DNS',
        },
      ];
    case 'aws_subnet':
      return [
        { label: 'CIDR', value: String(cfg.cidr_block || 'Unset'), warning: !cfg.cidr_block },
        {
          label: 'VPC',
          value: cfg.vpc_ref ? `aws_vpc.${cfg.vpc_ref}` : 'Unbound VPC',
          warning: !cfg.vpc_ref,
        },
        {
          label: 'Mode',
          value: `${cfg.availability_zone || 'AZ'} · ${
            cfg.map_public_ip_on_launch ? 'Public' : 'Private'
          }`,
        },
      ];
    case 'aws_internet_gateway':
      return [
        {
          label: 'VPC',
          value: cfg.vpc_ref ? `aws_vpc.${cfg.vpc_ref}` : 'Unattached VPC',
          warning: !cfg.vpc_ref,
        },
      ];
    case 'aws_route_table':
      return [
        {
          label: 'VPC',
          value: cfg.vpc_ref ? `aws_vpc.${cfg.vpc_ref}` : 'Unbound VPC',
          warning: !cfg.vpc_ref,
        },
        {
          label: 'Route',
          value: `${cfg.default_route_cidr || '0.0.0.0/0'} → ${
            cfg.gateway_ref || 'local'
          }`,
        },
      ];
    case 'aws_security_group':
      return [
        {
          label: 'Rule',
          value: `${String(cfg.ingress_protocol || 'tcp').toUpperCase()}:${cfg.ingress_port ?? 443} ← ${cfg.ingress_cidr || 'Unset'}`,
        },
        {
          label: 'VPC',
          value: cfg.vpc_ref ? `aws_vpc.${cfg.vpc_ref}` : 'Unbound VPC',
          warning: !cfg.vpc_ref,
        },
      ];
    case 'aws_instance':
      return [
        {
          label: 'Spec',
          value: `${cfg.instance_type || 't3.medium'} · ${cfg.root_volume_size ?? 30}G ${cfg.root_volume_type || 'gp3'}`,
        },
        {
          label: 'Subnet',
          value: cfg.subnet_ref ? `aws_subnet.${cfg.subnet_ref}` : 'Unbound Subnet',
          warning: !cfg.subnet_ref,
        },
      ];
    case 'aws_s3_bucket':
      return [
        {
          label: 'Bucket',
          value: String(cfg.bucket_name || 'unnamed-bucket'),
        },
        {
          label: 'Guard',
          value: `${cfg.sse_algorithm || 'AES256'} · ${
            cfg.block_public_access !== false ? 'Private' : 'Public Check'
          }`,
        },
      ];
    default: {
      const def = getResourceDefinition(nodeData.resourceType);
      return (def ? def.summarize(cfg) : []).map((line, i) => ({
        label: i === 0 ? 'Spec' : 'Ref',
        value: line,
      }));
    }
  }
}

function ResourceNodeShell({ data, selected }: NodeProps) {
  const nodeData = data as unknown as ResourceNodeData;
  const telemetry = getTypedTelemetry(nodeData);
  const errorCount = nodeData.validationErrors?.length ?? 0;

  return (
    <div
      data-testid={`canvas-resource-${nodeData.logicalName}`}
      data-resource-type={nodeData.resourceType}
      className={`min-w-[240px] max-w-[275px] rounded-lg border bg-white text-left transition-shadow dark:bg-slate-900 ${getTypeAccentClass(
        nodeData.resourceType
      )} ${
        selected
          ? 'border-indigo-600 ring-2 ring-indigo-500/25 shadow-md dark:border-indigo-400'
          : errorCount > 0
            ? 'border-red-400 shadow-sm dark:border-red-500/70'
            : 'border-slate-200 shadow-sm hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400 dark:!border-slate-900 dark:!bg-slate-500"
      />
      <Handle
        type="target"
        position={Position.Top}
        id="top-target"
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400 dark:!border-slate-900 dark:!bg-slate-500"
      />

      {/* Node Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
            <AwsResourceIcon resourceType={nodeData.resourceType} className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {nodeData.displayName}
            </div>
            <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {nodeData.resourceType}.{nodeData.logicalName}
            </div>
          </div>
        </div>
        <CloudProviderBadgeIcon provider={nodeData.provider} className="h-4 w-4 shrink-0" />
      </div>

      {/* Resource-Specific Telemetry */}
      <div className="px-3 py-2 space-y-1">
        {telemetry.length > 0 ? (
          telemetry.map((row, i) => (
            <div
              key={`${row.label}-${i}`}
              className="flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="shrink-0 font-medium text-slate-400 dark:text-slate-500">
                {row.label}
              </span>
              <span
                className={`truncate font-mono ${
                  row.warning
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {row.value}
              </span>
            </div>
          ))
        ) : (
          <div className="text-[11px] text-slate-400">Click to inspect properties</div>
        )}
      </div>

      {/* Footer Status: Validation + Dependencies */}
      <div className="flex items-center justify-between border-t border-slate-100 px-3 py-1.5 text-[11px] dark:border-slate-800">
        <span
          className={`flex items-center gap-1 font-medium ${
            errorCount > 0
              ? 'text-red-600 dark:text-red-400'
              : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {errorCount > 0 ? (
            <>
              <AlertCircle className="h-3 w-3 shrink-0" />
              <span>
                {errorCount} {errorCount === 1 ? 'issue' : 'issues'}
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span>Valid</span>
            </>
          )}
        </span>

        <span className="flex items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
          <Link2 className="h-3 w-3 shrink-0" />
          <span>{nodeData.dependencyCount} depends_on</span>
        </span>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-indigo-500 dark:!border-slate-900"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom-source"
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-indigo-500 dark:!border-slate-900"
      />
    </div>
  );
}

export function VpcNode(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function SubnetNode(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function SecurityGroupNode(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function Ec2Node(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function S3Node(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function IgwNode(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function RouteTableNode(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function ResourceNode(props: NodeProps) {
  return <ResourceNodeShell {...props} />;
}

export function GroupNode({ data, selected }: NodeProps) {
  const groupData = data as unknown as GroupNodeData;
  const toneClasses: Record<GroupNodeData['tone'], string> = {
    blue: 'border-sky-300/80 bg-sky-50/35 dark:border-sky-700/60 dark:bg-sky-950/15',
    emerald:
      'border-emerald-300/80 bg-emerald-50/35 dark:border-emerald-700/60 dark:bg-emerald-950/15',
    amber: 'border-amber-300/80 bg-amber-50/35 dark:border-amber-700/60 dark:bg-amber-950/15',
    slate: 'border-slate-300 bg-slate-100/40 dark:border-slate-700 dark:bg-slate-800/20',
  };

  return (
    <div
      className={`h-full w-full rounded-xl border border-dashed p-3 ${
        toneClasses[groupData.tone ?? 'slate']
      } ${selected ? 'ring-2 ring-indigo-500/40' : ''}`}
    >
      <NodeResizer
        minWidth={260}
        minHeight={180}
        isVisible={selected}
        lineClassName="!border-indigo-500"
        handleClassName="!h-2.5 !w-2.5 !rounded-sm !bg-indigo-600 !border-white"
      />
      <div className="pointer-events-none select-none">
        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          {groupData.title}
        </div>
        {groupData.subtitle && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {groupData.subtitle}
          </div>
        )}
      </div>
    </div>
  );
}

export function AnnotationNode({ data, selected }: NodeProps) {
  const anno = data as unknown as AnnotationNodeData;
  return (
    <div
      className={`max-w-[270px] rounded-lg border bg-amber-50/90 p-3 text-left shadow-sm dark:bg-amber-950/40 ${
        selected
          ? 'border-amber-500 ring-2 ring-amber-500/30'
          : 'border-amber-200 dark:border-amber-800/60'
      }`}
    >
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
        <StickyNote className="h-3.5 w-3.5" />
        <span>Architecture Note</span>
      </div>
      <p className="text-xs leading-relaxed text-amber-950 dark:text-amber-100">
        {anno.text}
      </p>
    </div>
  );
}
