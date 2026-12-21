import { sanitizeTerraformId } from './aws-catalog';
import { isCidrSubsetOf } from './graph-validation';
import type {
  AwsResourceType,
  ModuleResourceSpec,
  TerraformModule,
} from './types';

export type ModuleInspectorSection =
  | 'General'
  | 'Resource References'
  | 'Configuration'
  | 'Tags';

export type ModuleFieldType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'select'
  | 'resource_ref'
  | 'resource_ref_list'
  | 'tags';

export interface ModuleResourceFieldDef {
  name: string;
  label: string;
  type: ModuleFieldType;
  section: ModuleInspectorSection;
  required?: boolean;
  placeholder?: string;
  tooltip: string;
  options?: Array<{ label: string; value: string }>;
  refResourceTypes?: string[];
  refAttr?: string;
  allowExpression?: boolean;
  validationKind?: 'cidr' | 'identifier' | 'port' | 'az' | 'az_id';
}

export interface ModuleResourceValidationResult {
  valid: boolean;
  fieldErrors: Record<string, string>;
  fieldWarnings: Record<string, string>;
  summaryErrors: string[];
  summaryWarnings: string[];
}

const CIDR_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/([0-9]|[1-2][0-9]|3[0-2])$/;

const TF_EXPR_REGEX =
  /^(\$\{.+\}|(var|local|module|aws_|data\.|length\(|merge\(|concat\(|element\(|lookup\(|file\(|templatefile\(|coalesce\().+)$/;

const TF_ID_REGEX = /^[a-z][a-z0-9_]*$/;

const PRIVATE_KEY_REGEX = /BEGIN\s+(RSA|OPENSSH|DSA|EC|ENCRYPTED)?\s*PRIVATE KEY/i;

export function isTerraformExpression(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return TF_EXPR_REGEX.test(trimmed);
}

export function unwrapInterpolation(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('${') && trimmed.endsWith('}') && !trimmed.slice(2, -1).includes('${')) {
    return trimmed.slice(2, -1).trim();
  }
  return trimmed;
}

export const AWS_AZ_OPTIONS = [
  { label: '-- None / Use AZ ID or Default --', value: '' },
  { label: 'us-east-1a', value: 'us-east-1a' },
  { label: 'us-east-1b', value: 'us-east-1b' },
  { label: 'us-east-1c', value: 'us-east-1c' },
  { label: 'us-east-1d', value: 'us-east-1d' },
  { label: 'us-west-2a', value: 'us-west-2a' },
  { label: 'us-west-2b', value: 'us-west-2b' },
  { label: 'eu-west-1a', value: 'eu-west-1a' },
  { label: 'eu-west-1b', value: 'eu-west-1b' },
  { label: 'ap-southeast-1a', value: 'ap-southeast-1a' },
];

export function createDefaultModuleResourceConfig(
  resourceType: string,
  logicalName: string
): Record<string, unknown> {
  const cleanName = sanitizeTerraformId(logicalName, 'main');
  switch (resourceType as AwsResourceType) {
    case 'aws_vpc':
      return {
        cidr_block: '10.0.0.0/16',
        instance_tenancy: 'default',
        enable_dns_support: true,
        enable_dns_hostnames: true,
        tags: { Name: cleanName },
      };
    case 'aws_subnet':
      return {
        vpc_id: '',
        cidr_block: cleanName.includes('private') ? '10.0.10.0/24' : '10.0.1.0/24',
        availability_zone: 'us-east-1a',
        availability_zone_id: '',
        map_public_ip_on_launch: cleanName.includes('public'),
        tags: { Name: cleanName },
      };
    case 'aws_internet_gateway':
      return {
        vpc_id: '',
        tags: { Name: cleanName },
      };
    case 'aws_nat_gateway':
      return {
        subnet_id: '',
        connectivity_type: 'public',
        allocation_id: '',
        tags: { Name: cleanName },
      };
    case 'aws_route_table':
      return {
        vpc_id: '',
        default_route_cidr: '0.0.0.0/0',
        gateway_ref: '',
        subnet_ref: '',
        tags: { Name: cleanName },
      };
    case 'aws_security_group':
      return {
        name: `${cleanName}-sg`,
        description: 'Allow configured application traffic',
        vpc_id: '',
        ingress_port: 443,
        ingress_protocol: 'tcp',
        ingress_cidr: '10.0.0.0/16',
        egress_all: true,
        tags: { Name: cleanName },
      };
    case 'aws_key_pair':
      return {
        key_name: '${var.environment}-infra-app-key',
        public_key: 'var.public_key',
        tags: { Environment: 'var.environment' },
      };
    case 'aws_vpc_security_group_ingress_rule':
      return {
        security_group_id: 'aws_security_group.my_sg.id',
        description: 'Allow configured inbound TCP traffic',
        ip_protocol: 'tcp',
        from_port: 80,
        to_port: 80,
        cidr_ipv4: '',
        tags: { Environment: 'var.environment' },
      };
    case 'aws_vpc_security_group_egress_rule':
      return {
        security_group_id: 'aws_security_group.my_sg.id',
        description: 'Allow all outbound traffic',
        ip_protocol: '-1',
        cidr_ipv4: '0.0.0.0/0',
        tags: { Environment: 'var.environment' },
      };
    case 'aws_eip':
      return {
        domain: 'vpc',
        tags: { Name: cleanName },
      };
    case 'aws_route_table_association':
      return {
        subnet_id: '',
        route_table_id: '',
      };
    case 'aws_db_subnet_group':
      return {
        name: `${cleanName}-db-subnets`,
        description: 'Private subnets for RDS instance',
        subnet_ids: [],
        tags: { Environment: 'var.environment' },
      };
    case 'aws_s3_bucket_versioning':
      return {
        bucket: 'aws_s3_bucket.this.id',
        status: 'Enabled',
      };
    case 'aws_s3_bucket_server_side_encryption_configuration':
      return {
        bucket: 'aws_s3_bucket.this.id',
        sse_algorithm: 'aws:kms',
      };
    case 'aws_s3_bucket_public_access_block':
      return {
        bucket: 'aws_s3_bucket.this.id',
        block_public_acls: true,
        block_public_policy: true,
        ignore_public_acls: true,
        restrict_public_buckets: true,
      };
    case 'aws_instance':
      return {
        count: 1,
        ami: 'var.ec2_ami_id',
        instance_type: 'var.ec2_instance_type',
        key_name: '',
        subnet_id: '',
        vpc_security_group_ids: [],
        iam_instance_profile: '',
        user_data: '',
        root_volume_size: 30,
        root_volume_type: 'gp3',
        root_encrypted: true,
        monitoring: true,
        tags: { Name: cleanName },
      };
    case 'aws_s3_bucket':
      return {
        bucket: `${cleanName.replace(/_/g, '-')}-bucket`,
        force_destroy: false,
        versioning_enabled: true,
        sse_algorithm: 'aws:kms',
        block_public_access: true,
        tags: { Name: cleanName },
      };
    case 'aws_iam_role':
      return {
        name: `${cleanName.replace(/_/g, '-')}-role`,
        trusted_service: 'ec2.amazonaws.com',
        managed_policy_arn: '',
        max_session_duration: 3600,
        create_instance_profile: true,
        tags: { Name: cleanName },
      };
    case 'aws_lb':
      return {
        name: `${cleanName.replace(/_/g, '-')}-alb`,
        load_balancer_type: 'application',
        internal: false,
        subnets: [],
        security_groups: [],
        enable_deletion_protection: true,
        tags: { Name: cleanName },
      };
    case 'aws_db_instance':
      return {
        identifier: `${cleanName.replace(/_/g, '-')}-db`,
        engine: 'postgres',
        engine_version: '16.3',
        instance_class: 'db.t4g.small',
        allocated_storage: 50,
        db_name: 'appdb',
        username: 'tfadmin',
        subnet_ids: [],
        vpc_security_group_ids: [],
        multi_az: false,
        storage_encrypted: true,
        publicly_accessible: false,
        skip_final_snapshot: false,
        tags: { Name: cleanName },
      };
    default:
      return {
        tags: { Name: cleanName },
      };
  }
}

export function normalizeModuleResourceConfig(
  resourceType: string,
  config: Record<string, unknown>,
  logicalName: string
): Record<string, unknown> {
  const next = structuredClone(config ?? {});

  // Normalize legacy canvas keys if a resource was previously initialized from canvas defaults
  if (resourceType === 'aws_subnet' || resourceType === 'aws_internet_gateway' || resourceType === 'aws_security_group' || resourceType === 'aws_route_table') {
    if ('vpc_ref' in next) {
      const ref = String(next.vpc_ref ?? '').trim();
      if (!next.vpc_id && ref) {
        next.vpc_id = ref.startsWith('aws_vpc.') ? ref : `aws_vpc.${sanitizeTerraformId(ref)}.id`;
      }
      delete next.vpc_ref;
    }
  }

  if (resourceType === 'aws_instance' || resourceType === 'aws_nat_gateway') {
    if ('subnet_ref' in next) {
      const ref = String(next.subnet_ref ?? '').trim();
      if (!next.subnet_id && ref) {
        next.subnet_id = ref.startsWith('aws_subnet.') ? ref : `aws_subnet.${sanitizeTerraformId(ref)}.id`;
      }
      delete next.subnet_ref;
    }
  }

  if (resourceType === 'aws_instance') {
    if ('security_group_refs' in next) {
      const ref = String(next.security_group_refs ?? '').trim();
      if (!next.vpc_security_group_ids && ref) {
        next.vpc_security_group_ids = [
          ref.startsWith('aws_security_group.')
            ? ref
            : `aws_security_group.${sanitizeTerraformId(ref)}.id`,
        ];
      }
      delete next.security_group_refs;
    }
    if ('iam_instance_profile_ref' in next) {
      const ref = String(next.iam_instance_profile_ref ?? '').trim();
      if (!next.iam_instance_profile && ref) {
        next.iam_instance_profile = ref.startsWith('aws_iam_')
          ? ref
          : `aws_iam_instance_profile.${sanitizeTerraformId(ref)}_profile.name`;
      }
      delete next.iam_instance_profile_ref;
    }
  }

  if (resourceType === 'aws_s3_bucket' && 'bucket_name' in next) {
    if (!next.bucket && next.bucket_name) {
      next.bucket = next.bucket_name;
    }
    delete next.bucket_name;
  }

  // Migrate top-level "name" on resources where AWS uses tags.Name (VPC, Subnet, IGW, NAT, Route Table)
  if (
    ['aws_vpc', 'aws_subnet', 'aws_internet_gateway', 'aws_nat_gateway', 'aws_route_table'].includes(
      resourceType
    ) &&
    'name' in next
  ) {
    const rawName = String(next.name ?? '').trim();
    delete next.name;
    if (rawName && typeof next.tags !== 'string') {
      const tagMap =
        next.tags && typeof next.tags === 'object' && !Array.isArray(next.tags)
          ? { ...(next.tags as Record<string, string>) }
          : {};
      if (!tagMap.Name) {
        tagMap.Name = rawName;
      }
      next.tags = tagMap;
    }
  }

  // Ensure subnet always carries expected keys
  if (resourceType === 'aws_subnet') {
    if (next.vpc_id === undefined) next.vpc_id = '';
    if (next.cidr_block === undefined) next.cidr_block = '10.0.1.0/24';
    if (next.availability_zone === undefined) next.availability_zone = '';
    if (next.availability_zone_id === undefined) next.availability_zone_id = '';
    if (next.map_public_ip_on_launch === undefined) {
      next.map_public_ip_on_launch = logicalName.includes('public');
    }
  }

  return next;
}

const COMMON_TAGS_FIELD: ModuleResourceFieldDef = {
  name: 'tags',
  label: 'Resource Tags',
  type: 'tags',
  section: 'Tags',
  tooltip: 'Key-value map or module variable expression (e.g. var.tags).',
  allowExpression: true,
};

export function getModuleResourceFields(resourceType: string): ModuleResourceFieldDef[] {
  switch (resourceType as AwsResourceType) {
    case 'aws_vpc':
      return [
        {
          name: 'cidr_block',
          label: 'IPv4 CIDR Block',
          type: 'text',
          section: 'Configuration',
          required: true,
          placeholder: '10.0.0.0/16 or var.vpc_cidr',
          tooltip: 'IPv4 CIDR block (/16 to /28) or module variable (e.g. var.vpc_cidr).',
          allowExpression: true,
          validationKind: 'cidr',
        },
        {
          name: 'instance_tenancy',
          label: 'Instance Tenancy',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'Default (Shared)', value: 'default' },
            { label: 'Dedicated', value: 'dedicated' },
          ],
          tooltip: 'Tenancy option for instances launched into the VPC.',
        },
        {
          name: 'enable_dns_support',
          label: 'Enable DNS Support',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Enable Amazon-provided DNS resolution inside the VPC.',
          allowExpression: true,
        },
        {
          name: 'enable_dns_hostnames',
          label: 'Enable DNS Hostnames',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Assign public DNS hostnames to instances with public IPs.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_subnet':
      return [
        {
          name: 'vpc_id',
          label: 'VPC Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_vpc'],
          refAttr: 'id',
          placeholder: 'aws_vpc.main.id',
          tooltip: 'Parent VPC reference within this module (e.g. aws_vpc.main.id) or var.vpc_id.',
          allowExpression: true,
        },
        {
          name: 'cidr_block',
          label: 'CIDR Block',
          type: 'text',
          section: 'Configuration',
          required: true,
          placeholder: '10.30.1.0/24 or var.private_subnet_cidr',
          tooltip: 'Subnet IPv4 CIDR (e.g. 10.30.1.0/24) or variable expression.',
          allowExpression: true,
          validationKind: 'cidr',
        },
        {
          name: 'availability_zone',
          label: 'Availability Zone',
          type: 'select',
          section: 'Configuration',
          options: AWS_AZ_OPTIONS,
          tooltip: 'AWS Availability Zone (mutually exclusive with Availability Zone ID).',
          allowExpression: true,
          validationKind: 'az',
        },
        {
          name: 'availability_zone_id',
          label: 'Availability Zone ID',
          type: 'text',
          section: 'Configuration',
          placeholder: 'use1-az1 (optional)',
          tooltip: 'Physical AZ ID (e.g. use1-az1). Leave blank when Availability Zone is selected.',
          allowExpression: true,
          validationKind: 'az_id',
        },
        {
          name: 'map_public_ip_on_launch',
          label: 'Map Public IP on Launch',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Enable auto-assigned public IPv4 addresses for instances in this subnet.',
          allowExpression: true,
        },
        {
          name: 'count',
          label: 'Count Expression (Optional)',
          type: 'text',
          section: 'Configuration',
          placeholder: 'e.g. length(var.private_subnet_cidrs)',
          tooltip: 'Optional Terraform meta-argument count for multi-AZ subnet loops.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_internet_gateway':
      return [
        {
          name: 'vpc_id',
          label: 'Attached VPC Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_vpc'],
          refAttr: 'id',
          placeholder: 'aws_vpc.main.id',
          tooltip: 'VPC attached to this Internet Gateway.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_nat_gateway':
      return [
        {
          name: 'subnet_id',
          label: 'Public Subnet Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_subnet'],
          refAttr: 'id',
          placeholder: 'aws_subnet.public.id',
          tooltip: 'Public subnet where the NAT Gateway is placed.',
          allowExpression: true,
        },
        {
          name: 'connectivity_type',
          label: 'Connectivity Type',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'Public', value: 'public' },
            { label: 'Private', value: 'private' },
          ],
          tooltip: 'Public or private NAT gateway connectivity.',
        },
        {
          name: 'allocation_id',
          label: 'Elastic IP Allocation Ref',
          type: 'text',
          section: 'Resource References',
          placeholder: 'aws_eip.nat.id or var.eip_allocation_id',
          tooltip: 'Required for public NAT Gateways.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_route_table':
      return [
        {
          name: 'vpc_id',
          label: 'VPC Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_vpc'],
          refAttr: 'id',
          placeholder: 'aws_vpc.main.id',
          tooltip: 'Parent VPC owning this route table.',
          allowExpression: true,
        },
        {
          name: 'default_route_cidr',
          label: 'Default Route Destination CIDR',
          type: 'text',
          section: 'Configuration',
          placeholder: '0.0.0.0/0',
          tooltip: 'Destination CIDR for the primary route.',
          allowExpression: true,
          validationKind: 'cidr',
        },
        {
          name: 'gateway_ref',
          label: 'Target Gateway Reference',
          type: 'resource_ref',
          section: 'Resource References',
          refResourceTypes: ['aws_internet_gateway', 'aws_nat_gateway'],
          refAttr: 'id',
          placeholder: 'aws_internet_gateway.igw.id',
          tooltip: 'Internet Gateway or NAT Gateway target for default route.',
          allowExpression: true,
        },
        {
          name: 'subnet_ref',
          label: 'Associated Subnet Reference',
          type: 'resource_ref',
          section: 'Resource References',
          refResourceTypes: ['aws_subnet'],
          refAttr: 'id',
          placeholder: 'aws_subnet.public.id',
          tooltip: 'Optional subnet associated with this route table.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_security_group':
      return [
        {
          name: 'name',
          label: 'Security Group Name',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: 'app-sg or var.name',
          tooltip: 'Security group name or variable expression.',
          allowExpression: true,
        },
        {
          name: 'description',
          label: 'Description',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: 'Managed by Terraform module',
          tooltip: 'AWS Security Group description.',
          allowExpression: true,
        },
        {
          name: 'vpc_id',
          label: 'VPC Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_vpc'],
          refAttr: 'id',
          placeholder: 'aws_vpc.main.id',
          tooltip: 'VPC where this security group resides.',
          allowExpression: true,
        },
        {
          name: 'ingress_port',
          label: 'Ingress Port',
          type: 'number',
          section: 'Configuration',
          placeholder: '443',
          tooltip: 'Allowed TCP/UDP ingress port (0–65535) or var expression.',
          allowExpression: true,
          validationKind: 'port',
        },
        {
          name: 'ingress_protocol',
          label: 'Ingress Protocol',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'TCP', value: 'tcp' },
            { label: 'UDP', value: 'udp' },
            { label: 'ICMP', value: 'icmp' },
            { label: 'All (-1)', value: '-1' },
          ],
          tooltip: 'Protocol for the primary ingress rule.',
        },
        {
          name: 'ingress_cidr',
          label: 'Ingress Source CIDR',
          type: 'text',
          section: 'Configuration',
          placeholder: '10.0.0.0/16',
          tooltip: 'Allowed source IPv4 CIDR or variable expression.',
          allowExpression: true,
          validationKind: 'cidr',
        },
        {
          name: 'egress_all',
          label: 'Allow Outbound Egress (0.0.0.0/0)',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Include standard allow-all outbound egress rule.',
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_key_pair':
      return [
        {
          name: 'key_name',
          label: 'Key Pair Name',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: '${var.environment}-infra-app-key',
          tooltip: 'AWS EC2 key pair name (supports interpolation like "${var.environment}-infra-app-key").',
          allowExpression: true,
        },
        {
          name: 'public_key',
          label: 'Public Key Variable / Material',
          type: 'text',
          section: 'Configuration',
          required: true,
          placeholder: 'var.public_key',
          tooltip: 'Use a Terraform variable (var.public_key) or file() path. Never paste private SSH keys.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_vpc_security_group_ingress_rule':
      return [
        {
          name: 'security_group_id',
          label: 'Security Group Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_security_group'],
          refAttr: 'id',
          placeholder: 'aws_security_group.my_sg.id',
          tooltip: 'Target security group ID reference.',
          allowExpression: true,
        },
        {
          name: 'description',
          label: 'Rule Description',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: 'Allow SSH from corporate CIDR',
          tooltip: 'Describe the purpose of this ingress rule.',
          allowExpression: true,
        },
        {
          name: 'ip_protocol',
          label: 'Protocol',
          type: 'select',
          section: 'Configuration',
          required: true,
          options: [
            { label: 'TCP', value: 'tcp' },
            { label: 'UDP', value: 'udp' },
            { label: 'ICMP', value: 'icmp' },
            { label: 'All (-1)', value: '-1' },
          ],
          tooltip: 'IP protocol for ingress rule.',
        },
        {
          name: 'from_port',
          label: 'From Port',
          type: 'number',
          section: 'Configuration',
          required: true,
          placeholder: '22',
          tooltip: 'Starting port (0–65535) or var.* expression.',
          allowExpression: true,
          validationKind: 'port',
        },
        {
          name: 'to_port',
          label: 'To Port',
          type: 'number',
          section: 'Configuration',
          required: true,
          placeholder: '22',
          tooltip: 'Ending port (0–65535) or var.* expression.',
          allowExpression: true,
          validationKind: 'port',
        },
        {
          name: 'cidr_ipv4',
          label: 'Allowed IPv4 CIDR',
          type: 'text',
          section: 'Configuration',
          required: true,
          placeholder: 'var.ssh_allowed_cidrs or 203.0.113.0/24',
          tooltip: 'Explicit source IPv4 CIDR. Avoid 0.0.0.0/0 for SSH (port 22).',
          allowExpression: true,
          validationKind: 'cidr',
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_vpc_security_group_egress_rule':
      return [
        {
          name: 'security_group_id',
          label: 'Security Group Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_security_group'],
          refAttr: 'id',
          placeholder: 'aws_security_group.my_sg.id',
          tooltip: 'Target security group ID reference.',
          allowExpression: true,
        },
        {
          name: 'description',
          label: 'Rule Description',
          type: 'text',
          section: 'General',
          placeholder: 'Allow outbound traffic',
          tooltip: 'Describe the purpose of this egress rule.',
          allowExpression: true,
        },
        {
          name: 'ip_protocol',
          label: 'Protocol',
          type: 'select',
          section: 'Configuration',
          required: true,
          options: [
            { label: 'All (-1)', value: '-1' },
            { label: 'TCP', value: 'tcp' },
            { label: 'UDP', value: 'udp' },
          ],
          tooltip: 'Outbound IP protocol.',
        },
        {
          name: 'cidr_ipv4',
          label: 'Destination IPv4 CIDR',
          type: 'text',
          section: 'Configuration',
          required: true,
          placeholder: '0.0.0.0/0',
          tooltip: 'Destination IPv4 CIDR for outbound traffic.',
          allowExpression: true,
          validationKind: 'cidr',
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_eip':
      return [
        {
          name: 'domain',
          label: 'EIP Domain',
          type: 'select',
          section: 'Configuration',
          options: [{ label: 'vpc', value: 'vpc' }],
          tooltip: 'Elastic IP domain scope.',
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_route_table_association':
      return [
        {
          name: 'subnet_id',
          label: 'Subnet Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_subnet'],
          refAttr: 'id',
          tooltip: 'Subnet to associate with route table.',
          allowExpression: true,
        },
        {
          name: 'route_table_id',
          label: 'Route Table Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_route_table'],
          refAttr: 'id',
          tooltip: 'Route table ID to associate.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_db_subnet_group':
      return [
        {
          name: 'name',
          label: 'Subnet Group Name',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: '${var.environment}-db-subnets',
          tooltip: 'DB subnet group name.',
          allowExpression: true,
        },
        {
          name: 'description',
          label: 'Description',
          type: 'text',
          section: 'General',
          tooltip: 'DB subnet group description.',
          allowExpression: true,
        },
        {
          name: 'subnet_ids',
          label: 'Private Subnet IDs',
          type: 'resource_ref_list',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_subnet'],
          refAttr: 'id',
          tooltip: 'At least two private subnet IDs across different AZs.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_s3_bucket_versioning':
      return [
        {
          name: 'bucket',
          label: 'Bucket Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_s3_bucket'],
          refAttr: 'id',
          tooltip: 'Parent S3 bucket ID.',
          allowExpression: true,
        },
        {
          name: 'status',
          label: 'Versioning Status',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'Enabled', value: 'Enabled' },
            { label: 'Suspended', value: 'Suspended' },
          ],
          tooltip: 'S3 bucket versioning status.',
          allowExpression: true,
        },
      ];

    case 'aws_s3_bucket_server_side_encryption_configuration':
      return [
        {
          name: 'bucket',
          label: 'Bucket Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_s3_bucket'],
          refAttr: 'id',
          tooltip: 'Parent S3 bucket ID.',
          allowExpression: true,
        },
        {
          name: 'sse_algorithm',
          label: 'Encryption Algorithm',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'aws:kms', value: 'aws:kms' },
            { label: 'AES256', value: 'AES256' },
          ],
          tooltip: 'Default server-side encryption algorithm.',
          allowExpression: true,
        },
      ];

    case 'aws_s3_bucket_public_access_block':
      return [
        {
          name: 'bucket',
          label: 'Bucket Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_s3_bucket'],
          refAttr: 'id',
          tooltip: 'Parent S3 bucket ID.',
          allowExpression: true,
        },
        {
          name: 'block_public_acls',
          label: 'Block Public ACLs',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Block public ACLs for this bucket.',
        },
        {
          name: 'block_public_policy',
          label: 'Block Public Policy',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Block public bucket policies.',
        },
        {
          name: 'ignore_public_acls',
          label: 'Ignore Public ACLs',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Ignore existing public ACLs.',
        },
        {
          name: 'restrict_public_buckets',
          label: 'Restrict Public Buckets',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Restrict access to public buckets.',
        },
      ];

    case 'aws_instance':
      return [
        {
          name: 'count',
          label: 'Instance Count',
          type: 'number',
          section: 'General',
          placeholder: '1 or var.instance_count',
          tooltip: 'Number of EC2 instances to launch (or var.instance_count).',
          allowExpression: true,
        },
        {
          name: 'ami',
          label: 'AMI ID',
          type: 'text',
          section: 'Configuration',
          required: true,
          placeholder: 'var.ec2_ami_id',
          tooltip: 'Amazon Machine Image ID variable (do not hardcode fake AMI IDs).',
          allowExpression: true,
        },
        {
          name: 'instance_type',
          label: 'Instance Type',
          type: 'select',
          section: 'Configuration',
          required: true,
          options: [
            { label: 't3.micro', value: 't3.micro' },
            { label: 't3.small', value: 't3.small' },
            { label: 't3.medium', value: 't3.medium' },
            { label: 't3.large', value: 't3.large' },
            { label: 'm6i.large', value: 'm6i.large' },
            { label: 'm6i.xlarge', value: 'm6i.xlarge' },
          ],
          tooltip: 'EC2 instance hardware class or variable expression (e.g. var.ec2_instance_type).',
          allowExpression: true,
        },
        {
          name: 'subnet_id',
          label: 'Subnet Reference',
          type: 'resource_ref',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_subnet'],
          refAttr: 'id',
          placeholder: 'var.subnet_id or data.aws_subnets.default.ids[0]',
          tooltip: 'Subnet where this instance launches.',
          allowExpression: true,
        },
        {
          name: 'vpc_security_group_ids',
          label: 'Security Group References',
          type: 'resource_ref_list',
          section: 'Resource References',
          refResourceTypes: ['aws_security_group'],
          refAttr: 'id',
          placeholder: 'aws_security_group.my_sg.id',
          tooltip: 'Security groups attached to primary ENI (uses resource ID references).',
          allowExpression: true,
        },
        {
          name: 'key_name',
          label: 'Key Pair Reference',
          type: 'resource_ref',
          section: 'Resource References',
          refResourceTypes: ['aws_key_pair'],
          refAttr: 'key_name',
          placeholder: 'aws_key_pair.my_key.key_name',
          tooltip: 'EC2 SSH key pair resource reference (e.g. aws_key_pair.my_key.key_name).',
          allowExpression: true,
        },
        {
          name: 'iam_instance_profile',
          label: 'IAM Instance Profile Ref',
          type: 'resource_ref',
          section: 'Resource References',
          refResourceTypes: ['aws_iam_role'],
          refAttr: 'name',
          placeholder: 'Optional IAM profile or role ref',
          tooltip: 'Optional IAM instance profile attached to EC2.',
          allowExpression: true,
        },
        {
          name: 'user_data',
          label: 'User Data Script',
          type: 'text',
          section: 'Configuration',
          placeholder: 'file("${path.module}/install-nginx.sh")',
          tooltip: 'Module-relative script expression such as file("${path.module}/install-nginx.sh").',
          allowExpression: true,
        },
        {
          name: 'root_volume_size',
          label: 'Root Volume Size (GiB)',
          type: 'number',
          section: 'Configuration',
          placeholder: '30 or var.root_volume_size',
          tooltip: 'Root EBS volume size in GiB.',
          allowExpression: true,
        },
        {
          name: 'root_volume_type',
          label: 'Root Volume Type',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'gp3', value: 'gp3' },
            { label: 'gp2', value: 'gp2' },
            { label: 'io2', value: 'io2' },
          ],
          tooltip: 'Root EBS volume type (or var.root_volume_type).',
          allowExpression: true,
        },
        {
          name: 'root_encrypted',
          label: 'Encrypt Root EBS Volume',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Enforce EBS encryption at rest inside root_block_device.',
          allowExpression: true,
        },
        {
          name: 'monitoring',
          label: 'Detailed CloudWatch Monitoring',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Enable 1-minute CloudWatch metrics.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_s3_bucket':
      return [
        {
          name: 'bucket',
          label: 'Bucket Name',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: 'app-artifacts-bucket or var.bucket_name',
          tooltip: 'Globally unique S3 bucket name or variable expression.',
          allowExpression: true,
        },
        {
          name: 'sse_algorithm',
          label: 'Encryption Algorithm',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'aws:kms (SSE-KMS)', value: 'aws:kms' },
            { label: 'AES256 (SSE-S3)', value: 'AES256' },
          ],
          tooltip: 'Server-side encryption algorithm.',
          allowExpression: true,
        },
        {
          name: 'versioning_enabled',
          label: 'Object Versioning',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Enable bucket object versioning.',
          allowExpression: true,
        },
        {
          name: 'block_public_access',
          label: 'Block All Public Access',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Enforce S3 public access block.',
        },
        {
          name: 'force_destroy',
          label: 'Allow Force Destroy',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Allow destroying non-empty bucket.',
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_iam_role':
      return [
        {
          name: 'name',
          label: 'Role Name',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: 'app-execution-role',
          tooltip: 'IAM role name.',
          allowExpression: true,
        },
        {
          name: 'trusted_service',
          label: 'Trusted Service Principal',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'ec2.amazonaws.com', value: 'ec2.amazonaws.com' },
            { label: 'ecs-tasks.amazonaws.com', value: 'ecs-tasks.amazonaws.com' },
            { label: 'lambda.amazonaws.com', value: 'lambda.amazonaws.com' },
            { label: 'rds.amazonaws.com', value: 'rds.amazonaws.com' },
          ],
          tooltip: 'AWS service authorized to assume this role.',
        },
        {
          name: 'managed_policy_arn',
          label: 'Managed Policy ARN',
          type: 'text',
          section: 'Configuration',
          placeholder: 'arn:aws:iam::aws:policy/...',
          tooltip: 'Optional AWS managed policy ARN.',
          allowExpression: true,
        },
        {
          name: 'max_session_duration',
          label: 'Max Session Duration (sec)',
          type: 'number',
          section: 'Configuration',
          placeholder: '3600',
          tooltip: 'Between 3600 and 43200 seconds.',
        },
        {
          name: 'create_instance_profile',
          label: 'Create Instance Profile',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Generate accompanying aws_iam_instance_profile.',
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_lb':
      return [
        {
          name: 'name',
          label: 'Load Balancer Name',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: 'ingress-alb or var.name',
          tooltip: 'Load balancer name.',
          allowExpression: true,
        },
        {
          name: 'load_balancer_type',
          label: 'LB Type',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'Application (ALB)', value: 'application' },
            { label: 'Network (NLB)', value: 'network' },
          ],
          tooltip: 'Layer 7 or Layer 4 load balancer.',
        },
        {
          name: 'subnets',
          label: 'Subnet References',
          type: 'resource_ref_list',
          section: 'Resource References',
          required: true,
          refResourceTypes: ['aws_subnet'],
          refAttr: 'id',
          placeholder: 'aws_subnet.public.id or var.subnet_ids',
          tooltip: 'Subnets attached to the load balancer.',
          allowExpression: true,
        },
        {
          name: 'security_groups',
          label: 'Security Group References',
          type: 'resource_ref_list',
          section: 'Resource References',
          refResourceTypes: ['aws_security_group'],
          refAttr: 'id',
          placeholder: 'aws_security_group.web.id or var.security_group_ids',
          tooltip: 'Security groups attached to ALB.',
          allowExpression: true,
        },
        {
          name: 'internal',
          label: 'Internal Load Balancer',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Deploy as internal-only load balancer.',
          allowExpression: true,
        },
        {
          name: 'enable_deletion_protection',
          label: 'Deletion Protection',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Protect load balancer from accidental deletion.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    case 'aws_db_instance':
      return [
        {
          name: 'identifier',
          label: 'DB Identifier',
          type: 'text',
          section: 'General',
          required: true,
          placeholder: 'app-postgres or var.identifier',
          tooltip: 'Unique RDS instance identifier.',
          allowExpression: true,
        },
        {
          name: 'engine',
          label: 'Database Engine',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'PostgreSQL', value: 'postgres' },
            { label: 'MySQL', value: 'mysql' },
            { label: 'MariaDB', value: 'mariadb' },
          ],
          tooltip: 'Relational database engine.',
        },
        {
          name: 'instance_class',
          label: 'DB Instance Class',
          type: 'select',
          section: 'Configuration',
          options: [
            { label: 'db.t4g.micro', value: 'db.t4g.micro' },
            { label: 'db.t4g.small', value: 'db.t4g.small' },
            { label: 'db.t4g.medium', value: 'db.t4g.medium' },
            { label: 'db.m6g.large', value: 'db.m6g.large' },
          ],
          tooltip: 'Compute and memory class.',
          allowExpression: true,
        },
        {
          name: 'subnet_ids',
          label: 'Private Subnet References',
          type: 'resource_ref_list',
          section: 'Resource References',
          refResourceTypes: ['aws_subnet'],
          refAttr: 'id',
          placeholder: 'aws_subnet.private.id or var.subnet_ids',
          tooltip: 'Private subnets used for DB subnet group.',
          allowExpression: true,
        },
        {
          name: 'vpc_security_group_ids',
          label: 'Security Group References',
          type: 'resource_ref_list',
          section: 'Resource References',
          refResourceTypes: ['aws_security_group'],
          refAttr: 'id',
          placeholder: 'aws_security_group.db.id or var.security_group_ids',
          tooltip: 'Security groups attached to RDS.',
          allowExpression: true,
        },
        {
          name: 'multi_az',
          label: 'Multi-AZ Deployment',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Provision standby replica across multiple AZs.',
          allowExpression: true,
        },
        {
          name: 'storage_encrypted',
          label: 'Encrypt Storage',
          type: 'boolean',
          section: 'Configuration',
          tooltip: 'Encrypt DB storage and snapshots at rest.',
          allowExpression: true,
        },
        COMMON_TAGS_FIELD,
      ];

    default:
      return [COMMON_TAGS_FIELD];
  }
}

export interface ModuleReferenceCandidate {
  expression: string;
  label: string;
  sourceKind: 'resource' | 'variable';
}

export function getCompatibleModuleReferences(
  mod: TerraformModule,
  currentResourceId: string,
  refResourceTypes: string[] = [],
  refAttr = 'id'
): ModuleReferenceCandidate[] {
  const candidates: ModuleReferenceCandidate[] = [];

  for (const r of mod.resources) {
    if (r.id === currentResourceId) continue;
    if (refResourceTypes.length === 0 || refResourceTypes.includes(r.resourceType)) {
      const cleanLogical = sanitizeTerraformId(r.logicalName, 'this');
      const expr = `${r.resourceType}.${cleanLogical}.${refAttr}`;
      candidates.push({
        expression: expr,
        label: `${expr} (${r.displayName})`,
        sourceKind: 'resource',
      });
    }
  }

  for (const v of mod.variables) {
    if (
      v.type === 'string' ||
      v.type === 'list(string)'
    ) {
      candidates.push({
        expression: `var.${v.name}`,
        label: `var.${v.name} (module variable · ${v.type})`,
        sourceKind: 'variable',
      });
    }
  }

  return candidates;
}

export function validateModuleResource(
  res: ModuleResourceSpec,
  mod: TerraformModule
): ModuleResourceValidationResult {
  const fieldErrors: Record<string, string> = {};
  const fieldWarnings: Record<string, string> = {};
  const summaryErrors: string[] = [];
  const summaryWarnings: string[] = [];

  const cleanLogical = res.logicalName.trim();
  if (!cleanLogical || !TF_ID_REGEX.test(cleanLogical)) {
    const msg = 'Resource name must start with a lowercase letter and use only lowercase letters, numbers, and underscores.';
    fieldErrors.logicalName = msg;
    summaryErrors.push(msg);
  } else {
    const dup = mod.resources.some(
      (other) =>
        other.id !== res.id &&
        other.resourceType === res.resourceType &&
        other.logicalName === cleanLogical
    );
    if (dup) {
      const msg = `Duplicate Terraform address ${res.resourceType}.${cleanLogical} in this module.`;
      fieldErrors.logicalName = msg;
      summaryErrors.push(msg);
    }
  }

  const fields = getModuleResourceFields(res.resourceType);
  const cfg = normalizeModuleResourceConfig(res.resourceType, res.config, res.logicalName);

  for (const field of fields) {
    const rawVal = cfg[field.name];
    const strVal =
      typeof rawVal === 'string'
        ? unwrapInterpolation(rawVal)
        : Array.isArray(rawVal)
          ? rawVal.join(',')
          : rawVal === undefined || rawVal === null
            ? ''
            : String(rawVal);

    if (field.required) {
      const isEmpty =
        rawVal === undefined ||
        rawVal === null ||
        (typeof rawVal === 'string' && rawVal.trim() === '') ||
        (Array.isArray(rawVal) && rawVal.length === 0);
      if (isEmpty) {
        const msg = `${field.label} is required.`;
        fieldErrors[field.name] = msg;
        summaryErrors.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
        continue;
      }
    }

    if (!strVal) continue;

    // Validate expressions referencing resources in this module
    if (field.type === 'resource_ref' && strVal.startsWith('aws_')) {
      const parts = strVal.split('.');
      if (parts.length >= 2) {
        const [refType, refLogical] = parts;
        const exists = mod.resources.some(
          (r) =>
            r.id !== res.id &&
            r.resourceType === refType &&
            sanitizeTerraformId(r.logicalName, 'this') === refLogical
        );
        if (!exists) {
          const msg = `Referenced resource "${refType}.${refLogical}" was not found in this module.`;
          fieldErrors[field.name] = msg;
          summaryErrors.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
        }
      }
    }

    if (field.validationKind === 'cidr') {
      if (!isTerraformExpression(rawVal) && !CIDR_REGEX.test(strVal)) {
        const msg = 'Must be a valid IPv4 CIDR block (e.g. 10.30.1.0/24) or var.* expression.';
        fieldErrors[field.name] = msg;
        summaryErrors.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
      }
    }

    if (field.validationKind === 'port' && !isTerraformExpression(rawVal)) {
      const port = Number(strVal);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        const msg = 'Port must be an integer between 0 and 65535.';
        fieldErrors[field.name] = msg;
        summaryErrors.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
      }
    }
  }

  // Skip required-field checks for Terraform data sources (`data "aws_vpc" "default"`)
  if (res.isDataSource) {
    return {
      valid: true,
      fieldErrors: {},
      fieldWarnings: {},
      summaryErrors: [],
      summaryWarnings: [],
    };
  }

  // Key Pair security check: NEVER store private SSH keys in Terraform or browser storage
  if (res.resourceType === 'aws_key_pair') {
    const pubKey = String(cfg.public_key ?? '');
    if (PRIVATE_KEY_REGEX.test(pubKey)) {
      const msg = 'Security block: Private SSH key detected. Provide only a public key variable (var.public_key) or public key material.';
      fieldErrors.public_key = msg;
      summaryErrors.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
    }
  }

  // Security Group Ingress Rule SSH exposure check
  if (res.resourceType === 'aws_vpc_security_group_ingress_rule') {
    const fromPort = Number(cfg.from_port);
    const toPort = Number(cfg.to_port);
    const cidr = unwrapInterpolation(String(cfg.cidr_ipv4 ?? '')).trim();
    const includesSsh =
      (!Number.isNaN(fromPort) && !Number.isNaN(toPort) && fromPort <= 22 && toPort >= 22) ||
      String(cfg.from_port) === '22' ||
      res.logicalName.toLowerCase().includes('ssh');
    if (includesSsh && cidr === '0.0.0.0/0') {
      const msg = 'Security warning: SSH (port 22) is open to 0.0.0.0/0. Restrict to an explicit corporate CIDR or VPN range.';
      fieldWarnings.cidr_ipv4 = msg;
      summaryWarnings.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
    }
  }

  // Standalone Security Group SSH warning
  if (res.resourceType === 'aws_security_group') {
    const port = Number(cfg.ingress_port);
    const cidr = unwrapInterpolation(String(cfg.ingress_cidr ?? '')).trim();
    if (port === 22 && cidr === '0.0.0.0/0') {
      const msg = 'Security warning: SSH (port 22) is open to 0.0.0.0/0. Restrict to an explicit CIDR block.';
      fieldWarnings.ingress_cidr = msg;
      summaryWarnings.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
    }
  }

  // Subnet-specific rules: AZ vs AZ ID mutual exclusion, and VPC CIDR containment
  if (res.resourceType === 'aws_subnet') {
    const az = String(cfg.availability_zone ?? '').trim();
    const azId = String(cfg.availability_zone_id ?? '').trim();
    if (az && azId) {
      const msg = 'Specify either Availability Zone or Availability Zone ID, not both.';
      fieldErrors.availability_zone_id = msg;
      summaryErrors.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
    }

    const vpcExpr = unwrapInterpolation(String(cfg.vpc_id ?? ''));
    const subnetCidrStr = unwrapInterpolation(String(cfg.cidr_block ?? ''));
    if (vpcExpr.startsWith('aws_vpc.') && CIDR_REGEX.test(subnetCidrStr)) {
      const vpcLogical = vpcExpr.split('.')[1];
      const vpcRes = mod.resources.find(
        (r) =>
          r.resourceType === 'aws_vpc' &&
          sanitizeTerraformId(r.logicalName, 'main') === vpcLogical
      );
      if (vpcRes) {
        const vpcCidrStr = unwrapInterpolation(String(vpcRes.config.cidr_block ?? ''));
        if (CIDR_REGEX.test(vpcCidrStr) && !isCidrSubsetOf(subnetCidrStr, vpcCidrStr)) {
          const msg = `Subnet CIDR ${subnetCidrStr} is outside parent VPC CIDR ${vpcCidrStr}.`;
          fieldWarnings.cidr_block = msg;
          summaryWarnings.push(`${res.resourceType}.${res.logicalName}: ${msg}`);
        }
      }
    }
  }

  return {
    valid: summaryErrors.length === 0,
    fieldErrors,
    fieldWarnings,
    summaryErrors,
    summaryWarnings,
  };
}

function formatModuleHclAttrValue(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    // Pure interpolation "${var.foo}" unwraps to var.foo, while "${var.env}-app" remains quoted interpolation
    if (trimmed.startsWith('${') && trimmed.endsWith('}') && !trimmed.slice(2, -1).includes('${')) {
      return trimmed.slice(2, -1).trim();
    }
    if (/^(var|local|module|aws_|data\.|length\(|merge\(|concat\(|element\(|lookup\(|file\(|templatefile\(|coalesce\()/.test(trimmed)) {
      return trimmed;
    }
    if (trimmed.includes('${')) {
      return JSON.stringify(val);
    }
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return `[${val.map((item) => formatModuleHclAttrValue(item)).join(', ')}]`;
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>).filter(
      ([k]) => Boolean(k.trim())
    );
    if (entries.length === 0) return '{}';
    const lines = entries.map(([k, v]) => `    ${k} = ${formatModuleHclAttrValue(v)}`);
    return `{\n${lines.join('\n')}\n  }`;
  }
  return JSON.stringify(String(val));
}

export function renderModuleResourceHcl(res: ModuleResourceSpec): string {
  const logical = sanitizeTerraformId(res.logicalName, 'this');

  // Data source rendering (e.g. data "aws_vpc" "default" / data "aws_subnets" "default")
  if (res.isDataSource) {
    if (res.resourceType === 'aws_vpc') {
      return `# Explicit lookup — assumes a default VPC exists in this AWS account/region.\ndata "aws_vpc" "${logical}" {\n  default = true\n}`;
    }
    if (res.resourceType === 'aws_subnets') {
      const vpcRef = formatModuleHclAttrValue(res.config.vpc_id ?? 'data.aws_vpc.default.id');
      return `data "aws_subnets" "${logical}" {\n  filter {\n    name   = "vpc-id"\n    values = [${vpcRef}]\n  }\n}`;
    }
    const dataLines = Object.entries(res.config ?? {}).map(
      ([k, v]) => `  ${k} = ${formatModuleHclAttrValue(v)}`
    );
    return `data "${res.resourceType}" "${logical}" {\n${dataLines.join('\n')}\n}`;
  }

  const cfg = normalizeModuleResourceConfig(res.resourceType, res.config, logical);

  // Special clean rendering for aws_instance with nested root_block_device block
  if (res.resourceType === 'aws_instance') {
    const lines: string[] = [];
    const countVal = cfg.count;
    if (countVal !== undefined && countVal !== '' && countVal !== null) {
      lines.push(`  count                  = ${formatModuleHclAttrValue(countVal)}`);
    }
    if (cfg.ami !== undefined) {
      lines.push(`  ami                    = ${formatModuleHclAttrValue(cfg.ami)}`);
    }
    if (cfg.instance_type !== undefined) {
      lines.push(`  instance_type          = ${formatModuleHclAttrValue(cfg.instance_type)}`);
    }
    if (typeof cfg.key_name === 'string' && cfg.key_name.trim() !== '') {
      lines.push(`  key_name               = ${formatModuleHclAttrValue(cfg.key_name)}`);
    }
    if (typeof cfg.subnet_id === 'string' && cfg.subnet_id.trim() !== '') {
      lines.push(`  subnet_id              = ${formatModuleHclAttrValue(cfg.subnet_id)}`);
    }
    if (Array.isArray(cfg.vpc_security_group_ids) && cfg.vpc_security_group_ids.length > 0) {
      lines.push(`  vpc_security_group_ids = ${formatModuleHclAttrValue(cfg.vpc_security_group_ids)}`);
    } else if (typeof cfg.vpc_security_group_ids === 'string' && cfg.vpc_security_group_ids.trim() !== '') {
      lines.push(`  vpc_security_group_ids = ${formatModuleHclAttrValue(cfg.vpc_security_group_ids)}`);
    }
    if (typeof cfg.iam_instance_profile === 'string' && cfg.iam_instance_profile.trim() !== '') {
      lines.push(`  iam_instance_profile   = ${formatModuleHclAttrValue(cfg.iam_instance_profile)}`);
    }
    if (cfg.monitoring !== undefined) {
      lines.push(`  monitoring             = ${formatModuleHclAttrValue(cfg.monitoring)}`);
    }
    if (typeof cfg.user_data === 'string' && cfg.user_data.trim() !== '') {
      lines.push('');
      lines.push(`  user_data = ${formatModuleHclAttrValue(cfg.user_data)}`);
    }
    const hasRootBlock =
      cfg.root_volume_size !== undefined ||
      cfg.root_volume_type !== undefined ||
      cfg.root_encrypted !== undefined;
    if (hasRootBlock) {
      lines.push('');
      lines.push('  root_block_device {');
      if (cfg.root_volume_size !== undefined) {
        lines.push(`    volume_size = ${formatModuleHclAttrValue(cfg.root_volume_size)}`);
      }
      if (cfg.root_volume_type !== undefined) {
        lines.push(`    volume_type = ${formatModuleHclAttrValue(cfg.root_volume_type)}`);
      }
      if (cfg.root_encrypted !== undefined) {
        lines.push(`    encrypted   = ${formatModuleHclAttrValue(cfg.root_encrypted)}`);
      }
      lines.push('  }');
    }
    if ('tags' in cfg && cfg.tags !== undefined) {
      const tagsVal = cfg.tags;
      if (
        (typeof tagsVal === 'string' && tagsVal.trim() !== '') ||
        (tagsVal && typeof tagsVal === 'object' && !Array.isArray(tagsVal) && Object.keys(tagsVal as Record<string, unknown>).length > 0)
      ) {
        lines.push('');
        lines.push(`  tags = ${formatModuleHclAttrValue(tagsVal)}`);
      }
    }
    return `resource "aws_instance" "${logical}" {\n${lines.join('\n')}\n}`;
  }

  // Special clean rendering for aws_s3_bucket_versioning
  if (res.resourceType === 'aws_s3_bucket_versioning') {
    return `resource "aws_s3_bucket_versioning" "${logical}" {\n  bucket = ${formatModuleHclAttrValue(cfg.bucket)}\n\n  versioning_configuration {\n    status = ${formatModuleHclAttrValue(cfg.status ?? 'Enabled')}\n  }\n}`;
  }

  // Special clean rendering for aws_s3_bucket_server_side_encryption_configuration
  if (res.resourceType === 'aws_s3_bucket_server_side_encryption_configuration') {
    return `resource "aws_s3_bucket_server_side_encryption_configuration" "${logical}" {\n  bucket = ${formatModuleHclAttrValue(cfg.bucket)}\n\n  rule {\n    apply_server_side_encryption_by_default {\n      sse_algorithm = ${formatModuleHclAttrValue(cfg.sse_algorithm ?? 'aws:kms')}\n    }\n  }\n}`;
  }

  // Special clean rendering for aws_security_group when companion rule resources exist (omit legacy inline fields if absent)
  const lines: string[] = [];
  const entries = Object.entries(cfg);

  const countVal = cfg.count;
  if (typeof countVal === 'string' && countVal.trim() !== '') {
    lines.push(`  count = ${formatModuleHclAttrValue(countVal)}`);
  } else if (typeof countVal === 'number') {
    lines.push(`  count = ${countVal}`);
  }

  for (const [key, value] of entries) {
    if (key === 'count') continue;
    if (
      res.resourceType === 'aws_security_group' &&
      (key === 'ingress_port' || key === 'ingress_protocol' || key === 'ingress_cidr' || key === 'egress_all') &&
      res.componentId
    ) {
      continue;
    }
    if (
      typeof value === 'string' &&
      value.trim() === '' &&
      [
        'availability_zone',
        'availability_zone_id',
        'key_name',
        'allocation_id',
        'iam_instance_profile',
        'managed_policy_arn',
        'gateway_ref',
        'subnet_ref',
        'user_data',
      ].includes(key)
    ) {
      continue;
    }
    if (key === 'tags') continue;
    lines.push(`  ${key} = ${formatModuleHclAttrValue(value)}`);
  }

  if ('tags' in cfg && cfg.tags !== undefined) {
    const tagsVal = cfg.tags;
    if (typeof tagsVal === 'string' && tagsVal.trim() !== '') {
      lines.push(`  tags = ${formatModuleHclAttrValue(tagsVal)}`);
    } else if (
      tagsVal &&
      typeof tagsVal === 'object' &&
      !Array.isArray(tagsVal) &&
      Object.keys(tagsVal as Record<string, unknown>).length > 0
    ) {
      lines.push(`  tags = ${formatModuleHclAttrValue(tagsVal)}`);
    }
  }

  return `resource "${res.resourceType}" "${logical}" {\n${lines.join('\n')}\n}`;
}

export function propagateModuleResourceRename(
  mod: TerraformModule,
  resourceId: string,
  oldLogical: string,
  newLogical: string
): Pick<TerraformModule, 'resources' | 'outputs'> {
  const cleanOld = sanitizeTerraformId(oldLogical, 'this');
  const cleanNew = sanitizeTerraformId(newLogical, 'this');
  if (!cleanOld || !cleanNew || cleanOld === cleanNew) {
    return { resources: mod.resources, outputs: mod.outputs };
  }

  const target = mod.resources.find((r) => r.id === resourceId);
  if (!target) {
    return { resources: mod.resources, outputs: mod.outputs };
  }

  const prefixOld = `${target.resourceType}.${cleanOld}`;
  const prefixNew = `${target.resourceType}.${cleanNew}`;
  const escaped = prefixOld.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const refRegex = new RegExp(`${escaped}(?=[.\\[\\s]|$)`, 'g');

  const rewriteValue = (val: unknown): unknown => {
    if (typeof val === 'string') {
      return val.replace(refRegex, prefixNew);
    }
    if (Array.isArray(val)) {
      return val.map(rewriteValue);
    }
    if (val && typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        out[k] = rewriteValue(v);
      }
      return out;
    }
    return val;
  };

  return {
    resources: mod.resources.map((r) =>
      r.id === resourceId
        ? r
        : {
            ...r,
            config: rewriteValue(r.config) as Record<string, unknown>,
          }
    ),
    outputs: mod.outputs.map((o) => ({
      ...o,
      valueExpr: o.valueExpr.replace(refRegex, prefixNew),
    })),
  };
}
