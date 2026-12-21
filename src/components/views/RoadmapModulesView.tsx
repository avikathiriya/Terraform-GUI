import React from 'react';
import {
  ArrowRight,
  Lock,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type { NavSection } from '../../core/types';
import { useStudioStore } from '../../store/useStudioStore';

interface ModuleSpec {
  title: string;
  phase: 'Phase 2' | 'Phase 3' | 'Phase 4';
  summary: string;
  architectureGuarantees: string[];
  prerequisites: string;
}

const MODULE_SPECS: Record<string, ModuleSpec> = {
  connections: {
    title: 'Cloud Connections',
    phase: 'Phase 3',
    summary:
      'Connect AWS accounts via short-lived STS AssumeRole with External ID, separating read-only discovery roles from deployment roles. Azure Entra ID and GCP Workload Identity Federation adapters follow in Phase 4.',
    architectureGuarantees: [
      'Zero long-lived IAM access keys or cloud secrets stored in browser storage',
      'Dedicated read-only discovery IAM role isolated from deployment IAM role',
      'Server-side STS credential minting with session expiration tracking',
    ],
    prerequisites: 'Requires Backend API + PostgreSQL/Prisma + AWS STS integration.',
  },
  discovery: {
    title: 'Infrastructure Discovery & Import',
    phase: 'Phase 3',
    summary:
      'Scan existing AWS regions in read-only mode, detect Terraform bulk import support per resource type, generate import blocks, and require an approved Terraform plan before mutating state.',
    architectureGuarantees: [
      'Never auto-imports every discovered resource or auto-applies configuration',
      'Detects per-resource Terraform import block vs manual ID import support',
      'Sensitive state file inspection redacted by backend authorization rules',
    ],
    prerequisites: 'Requires Cloud Connections and isolated Terraform worker runner.',
  },
  executions: {
    title: 'Execution History & Plan Review',
    phase: 'Phase 2',
    summary:
      'Queue immutable configuration snapshots to containerized Terraform workers (init, fmt, validate, plan, show -json, apply, destroy) with Server-Sent Events live log streaming and mandatory plan approval.',
    architectureGuarantees: [
      'Fixed Terraform binary paths and strict argument allowlists (zero raw shell interpolation)',
      'Saved plan cryptographic verification between approval and terraform apply',
      'Explicit environment name confirmation and policy approval for terraform destroy',
    ],
    prerequisites: 'Requires Express/BullMQ job queue, Redis, and isolated Terraform worker container.',
  },
  state: {
    title: 'State Management',
    phase: 'Phase 3',
    summary:
      'Manage isolated remote state backends (AWS S3 with lockfile/DynamoDB, Azure Blob, GCS) with strict one-backend-per-root-module separation, state locking, and encrypted backups.',
    architectureGuarantees: [
      'Separate Terraform root modules when multi-cloud workloads require separate backends',
      'Automatic redaction of sensitive outputs and secrets in state snapshots',
      'Version history and state recovery workflow without public bucket exposure',
    ],
    prerequisites: 'Requires backend StateService and encrypted object storage access.',
  },
  drift: {
    title: 'Drift Detection',
    phase: 'Phase 4',
    summary:
      'Run manual or scheduled refresh-only Terraform plans to compare desired HCL topology against live cloud resources and surface severity-ranked drift reports without auto-remediation.',
    architectureGuarantees: [
      'Never auto-remediates infrastructure drift silently',
      'Requires human review and approved plan before corrective apply',
      'Tracks historical drift timelines per environment',
    ],
    prerequisites: 'Requires Execution Engine and Cloud Connections.',
  },
  cost: {
    title: 'Cost Estimation',
    phase: 'Phase 4',
    summary:
      'Estimate monthly cloud spend per resource and environment using verified AWS/Azure/GCP pricing catalogs and explicit usage assumptions.',
    architectureGuarantees: [
      'Clearly labels all figures as estimates with stated regional assumptions',
      'Reports unavailable pricing data explicitly instead of fabricating costs',
      'Per-resource pricing hints are already visible inside the Phase 1 Resource Inspector',
    ],
    prerequisites: 'Requires AWS Price List API / Infracost worker integration.',
  },
  policies: {
    title: 'Security & Policies',
    phase: 'Phase 4',
    summary:
      'Evaluate Terraform plan JSON against configurable governance rules for public S3 exposure, unencrypted EBS/RDS storage, 0.0.0.0/0 security groups, missing tags, and destructive changes.',
    architectureGuarantees: [
      'Evaluated against parsed Terraform plan JSON independently from UI rendering',
      'Stores policy pass/fail decisions in immutable audit records',
      'Basic client-side security warnings are active now in Overview & Visual Designer',
    ],
    prerequisites: 'Requires Phase 2 Plan JSON parser and OPA/Rego or policy engine.',
  },
  team: {
    title: 'Team & Access (RBAC)',
    phase: 'Phase 4',
    summary:
      'Multi-tenant organization isolation, role-based access control (Viewer, Designer, Operator, Approver, Admin), and backend-enforced plan approval gates.',
    architectureGuarantees: [
      'Authorization enforced server-side on every API route and approval action',
      'Strict tenant isolation across organizations, projects, and state files',
      'Phase 1 operates in single-user local workspace mode',
    ],
    prerequisites: 'Requires AuthenticationService, OrganizationService, and PostgreSQL RBAC tables.',
  },
  audit: {
    title: 'Audit Logs',
    phase: 'Phase 4',
    summary:
      'Tamper-evident audit trail for graph mutations, plan approvals, applies, destroys, state access, and policy overrides without ever logging cloud secrets.',
    architectureGuarantees: [
      'Secret scrubbing on all request/response and worker log pipelines',
      'Links every apply operation to the exact approved plan snapshot and approver',
      'Local workspace actions are tracked in the Overview Activity Timeline',
    ],
    prerequisites: 'Requires backend AuditService and persistent PostgreSQL storage.',
  },
};

export function RoadmapModulesView({ section }: { section: NavSection }) {
  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const spec = MODULE_SPECS[section];

  if (!spec) return null;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-mono font-medium text-indigo-600 dark:text-indigo-400">
              {spec.phase} Architecture Module
            </div>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {spec.title}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('designer')}
            className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <span>Return to Visual Designer</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {spec.summary}
          </p>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <Lock className="h-4 w-4 text-slate-500" />
              <span>Not Active in Phase 1 Frontend MVP</span>
            </div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              {spec.prerequisites} No fake cloud credentials, mock Terraform runs, or simulated applies are presented as real operations.
            </p>
          </div>

          <div>
            <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Enforced Engineering Guarantees</span>
            </h2>
            <ul className="mt-2.5 space-y-2">
              {spec.architectureGuarantees.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"
                >
                  <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
