export type CloudProvider = 'aws' | 'azure' | 'gcp';

export type NavSection =
  | 'overview'
  | 'projects'
  | 'designer'
  | 'modules'
  | 'library'
  | 'connections'
  | 'discovery'
  | 'code'
  | 'executions'
  | 'state'
  | 'drift'
  | 'cost'
  | 'policies'
  | 'team'
  | 'audit'
  | 'settings';

export type AwsResourceType =
  | 'aws_vpc'
  | 'aws_subnet'
  | 'aws_internet_gateway'
  | 'aws_nat_gateway'
  | 'aws_eip'
  | 'aws_route_table'
  | 'aws_route_table_association'
  | 'aws_security_group'
  | 'aws_vpc_security_group_ingress_rule'
  | 'aws_vpc_security_group_egress_rule'
  | 'aws_key_pair'
  | 'aws_instance'
  | 'aws_s3_bucket'
  | 'aws_s3_bucket_versioning'
  | 'aws_s3_bucket_server_side_encryption_configuration'
  | 'aws_s3_bucket_public_access_block'
  | 'aws_iam_role'
  | 'aws_lb'
  | 'aws_db_subnet_group'
  | 'aws_db_instance';

export type ModuleNetworkMode = 'existing_vpc' | 'default_vpc';

export type ResourceCategory =
  | 'Networking'
  | 'Compute'
  | 'Storage'
  | 'Security & IAM'
  | 'Database';

export type EdgeSemantics = 'architectural' | 'terraform_depends_on';

export interface ResourceNodeData extends Record<string, unknown> {
  kind: 'resource';
  provider: CloudProvider;
  resourceType: AwsResourceType | string;
  logicalName: string;
  displayName: string;
  config: Record<string, unknown>;
  validationErrors: string[];
  dependencyCount: number;
  environmentTag?: string;
}

export interface GroupNodeData extends Record<string, unknown> {
  kind: 'group';
  title: string;
  subtitle?: string;
  tone: 'slate' | 'blue' | 'emerald' | 'amber';
}

export interface AnnotationNodeData extends Record<string, unknown> {
  kind: 'annotation';
  text: string;
  updatedAt?: string;
}

export type CanvasNodeData = ResourceNodeData | GroupNodeData | AnnotationNodeData;

export interface CanvasNode {
  id: string;
  type: 'resourceNode' | 'groupNode' | 'annotationNode';
  position: { x: number; y: number };
  style?: { width?: number; height?: number };
  parentId?: string;
  extent?: 'parent';
  data: CanvasNodeData;
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  data: {
    semantics: EdgeSemantics;
    label?: string;
  };
}

// ============================================================
// Enterprise Module Management, Environment & Git Branch Types
// ============================================================

export type EnvTier = 'dev' | 'staging' | 'production' | 'custom';

export type WorkspaceRole = 'Viewer' | 'Designer' | 'Operator' | 'Approver' | 'Admin';

export type ModuleVariableType =
  | 'string'
  | 'number'
  | 'bool'
  | 'list(string)'
  | 'map(string)'
  | 'object';

export interface ModuleVariableDef {
  name: string;
  type: ModuleVariableType | string;
  description: string;
  required: boolean;
  defaultValue?: unknown;
  sensitive?: boolean;
  validationRegex?: string;
  validationMessage?: string;
}

export interface ModuleOutputDef {
  name: string;
  type: ModuleVariableType | string;
  description: string;
  valueExpr: string;
  sensitive?: boolean;
}

export interface ModuleResourceSpec {
  id: string;
  resourceType: AwsResourceType | string;
  logicalName: string;
  displayName: string;
  config: Record<string, unknown>;
  /** Target .tf file inside modules/<slug>/ (e.g. 'key_pair.tf', 'security_group.tf', 'ec2.tf') */
  fileGroup?: string;
  /** Emits a Terraform `data "<type>" "<name>"` block instead of `resource` */
  isDataSource?: boolean;
  /** Optional origin component template ID (e.g. 'ec2-app') */
  componentId?: string;
}

export interface ModuleVersionSnapshot {
  version: string;
  createdAt: string;
  changelog: string;
  variables: ModuleVariableDef[];
  outputs: ModuleOutputDef[];
  resources: ModuleResourceSpec[];
}

export type ModuleCategory =
  | 'vpc'
  | 'ec2'
  | 'rds'
  | 'security_group'
  | 's3'
  | 'subnet'
  | 'alb'
  | 'custom';

export interface TerraformModule {
  id: string;
  slug: string;
  name: string;
  category: ModuleCategory;
  provider: CloudProvider;
  description: string;
  currentVersion: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  resources: ModuleResourceSpec[];
  variables: ModuleVariableDef[];
  outputs: ModuleOutputDef[];
  versions: ModuleVersionSnapshot[];
  /** Marks a cohesive multi-resource infrastructure component module (e.g. ec2-app) */
  isComponentModule?: boolean;
  componentTemplateId?: string;
  networkMode?: ModuleNetworkMode;
  /** Additional non-HCL files bundled in modules/<slug>/ (e.g. install-nginx.sh) */
  auxiliaryFiles?: Record<string, string>;
  /** User manual HCL overrides preserved across visual configuration edits */
  manualHclOverrides?: Record<string, string>;
  /** Generated baseline HCL at the time a manual override was saved (for conflict detection) */
  manualHclBaseGenerated?: Record<string, string>;
}

export interface ModuleOutputConnection {
  sourceInstanceId: string;
  sourceModuleCallName: string;
  sourceOutputName: string;
  indexOrKey?: string;
  expression: string;
}

export interface ModuleInstance {
  id: string;
  moduleId: string;
  moduleSlug: string;
  moduleVersion: string;
  callName: string;
  displayName: string;
  inputValues: Record<string, unknown>;
  inputConnections: Record<string, ModuleOutputConnection>;
  dependsOnCalls?: string[];
}

export interface ApprovalPolicy {
  requireConfirmation: boolean;
  requirePlanApproval: boolean;
  requireTwoPersonApproval: boolean;
  protectedBranchesOnly: boolean;
  allowApplyInDemo: boolean;
}

export interface ExecutionAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: WorkspaceRole;
  action: 'plan_preview' | 'approval_requested' | 'approval_granted' | 'apply_blocked' | 'env_updated';
  environmentId: string;
  environmentTier: EnvTier;
  branch: string;
  summary: string;
  approvedBy?: string[];
}

export type GitProviderMode = 'local_demo' | 'github_connected';

export interface GitRepositoryInfo {
  id: number;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  htmlUrl: string;
  permissions?: {
    admin?: boolean;
    push?: boolean;
    pull?: boolean;
  };
}

export interface GitBranchInfo {
  name: string;
  sha: string;
  shortSha: string;
  protected: boolean;
  commitMessage: string;
  authorName: string;
  authorDate: string;
  aheadBy?: number;
  behindBy?: number;
  isDefault?: boolean;
}

export interface BranchWorkspaceSnapshot {
  branchName: string;
  commitSha: string;
  commitMessage: string;
  committedAt: string;
  authorName: string;
  projects: Project[];
  environments: Environment[];
  modules: TerraformModule[];
}

export interface Environment {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  tier: EnvTier;
  mappedBranch: string;
  provider: CloudProvider;
  region: string;
  secondaryRegion?: string;
  terraformVersion: string;
  stateBackendType: 'local_preview' | 's3' | 'azurerm' | 'gcs';
  stateBucketHint?: string;
  stateKeyPrefix?: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  moduleInstances: ModuleInstance[];
  tfvarsValues: Record<string, unknown>;
  approvalPolicy: ApprovalPolicy;
  executionHistory: ExecutionAuditEntry[];
  manualHclOverrides: Record<string, string>;
  manualHclBaseGenerated?: Record<string, string>;
  lastSavedAt: string;
  isDemo: boolean;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  primaryProvider: CloudProvider;
  owner: string;
  createdAt: string;
  isDemo: boolean;
}

export interface GeneratedHclFile {
  path: string;
  content: string;
  description: string;
  isReadOnly?: boolean;
}

export interface ValidationIssue {
  nodeId: string;
  logicalName: string;
  resourceType: string;
  severity: 'error' | 'warning';
  message: string;
  field?: string;
}

export interface HclGenerationResult {
  files: GeneratedHclFile[];
  issues: ValidationIssue[];
  resourceCount: number;
  dependencyEdgeCount: number;
  architecturalEdgeCount: number;
}

export interface FieldOption {
  label: string;
  value: string;
}

export interface InspectorFieldSchema {
  name: string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'select' | 'textarea' | 'tags' | 'resource_ref';
  required?: boolean;
  placeholder?: string;
  tooltip: string;
  options?: FieldOption[];
  refResourceTypes?: string[];
  section?: 'General' | 'Configuration' | 'Networking & Security' | 'Metadata';
}

export interface ProviderResourceDefinition {
  provider: CloudProvider;
  type: string;
  label: string;
  shortLabel: string;
  category: ResourceCategory;
  description: string;
  terraformDocSlug: string;
  supportsBulkImportInPhase3: boolean;
  estimatedMonthlyUsdHint: string | null;
  defaultConfig: () => Record<string, unknown>;
  fields: InspectorFieldSchema[];
  validateConfig: (config: Record<string, unknown>) => {
    valid: boolean;
    errors: Record<string, string>;
  };
  summarize: (config: Record<string, unknown>) => string[];
}

export interface ProviderAdapter {
  provider: CloudProvider;
  displayName: string;
  status: 'active' | 'planned';
  terraformProviderSource: string;
  terraformProviderVersion: string;
  resources: ProviderResourceDefinition[];
}
