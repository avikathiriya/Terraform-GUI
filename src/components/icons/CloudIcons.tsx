import React from 'react';
import {
  Database,
  Globe,
  HardDrive,
  KeyRound,
  Network,
  Route,
  Server,
  Shield,
  Split,
  Waypoints,
} from 'lucide-react';
import type { CloudProvider } from '../../core/types';

export function CloudProviderBadgeIcon({
  provider,
  className = 'w-4 h-4',
}: {
  provider: CloudProvider;
  className?: string;
}) {
  if (provider === 'aws') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-label="AWS" fill="none">
        <rect
          x="2"
          y="3"
          width="20"
          height="18"
          rx="4"
          className="fill-amber-500/15 stroke-amber-600 dark:stroke-amber-400"
          strokeWidth="1.5"
        />
        <path
          d="M6.5 14.5C9.5 17 14.5 17 17.5 14.5"
          className="stroke-amber-600 dark:stroke-amber-400"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M15.8 14.3L18 14.3L17.4 16.4"
          className="stroke-amber-600 dark:stroke-amber-400"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x="12"
          y="11.5"
          textAnchor="middle"
          className="fill-slate-800 dark:fill-amber-200"
          fontSize="6.5"
          fontWeight="700"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          AWS
        </text>
      </svg>
    );
  }
  if (provider === 'azure') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-label="Azure" fill="none">
        <rect
          x="2"
          y="3"
          width="20"
          height="18"
          rx="4"
          className="fill-sky-500/15 stroke-sky-600 dark:stroke-sky-400"
          strokeWidth="1.5"
        />
        <path
          d="M11 6.5L6.5 17H10L12.3 11.4L14.8 17H17.5L13.2 6.5H11Z"
          className="fill-sky-600 dark:fill-sky-400"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} aria-label="GCP" fill="none">
      <rect
        x="2"
        y="3"
        width="20"
        height="18"
        rx="4"
        className="fill-blue-500/15 stroke-blue-600 dark:stroke-blue-400"
        strokeWidth="1.5"
      />
      <circle
        cx="12"
        cy="12"
        r="4.2"
        className="stroke-blue-600 dark:stroke-blue-400"
        strokeWidth="1.8"
      />
      <circle cx="12" cy="12" r="1.5" className="fill-emerald-600 dark:fill-emerald-400" />
    </svg>
  );
}

export function AwsResourceIcon({
  resourceType,
  className = 'w-4 h-4',
}: {
  resourceType: string;
  className?: string;
}) {
  switch (resourceType) {
    case 'aws_vpc':
      return <Network className={`${className} text-indigo-600 dark:text-indigo-400`} />;
    case 'aws_subnet':
      return <Split className={`${className} text-sky-600 dark:text-sky-400`} />;
    case 'aws_internet_gateway':
      return <Globe className={`${className} text-teal-600 dark:text-teal-400`} />;
    case 'aws_nat_gateway':
      return <Waypoints className={`${className} text-cyan-600 dark:text-cyan-400`} />;
    case 'aws_route_table':
      return <Route className={`${className} text-slate-600 dark:text-slate-300`} />;
    case 'aws_security_group':
      return <Shield className={`${className} text-rose-600 dark:text-rose-400`} />;
    case 'aws_instance':
      return <Server className={`${className} text-amber-600 dark:text-amber-400`} />;
    case 'aws_s3_bucket':
      return <HardDrive className={`${className} text-emerald-600 dark:text-emerald-400`} />;
    case 'aws_iam_role':
      return <KeyRound className={`${className} text-red-600 dark:text-red-400`} />;
    case 'aws_lb':
      return <Waypoints className={`${className} text-indigo-600 dark:text-indigo-400`} />;
    case 'aws_db_instance':
      return <Database className={`${className} text-blue-600 dark:text-blue-400`} />;
    default:
      return <Server className={`${className} text-slate-500`} />;
  }
}
