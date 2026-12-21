import { z } from 'zod';
import type {
  AwsResourceType,
  CloudProvider,
  InspectorFieldSchema,
  ProviderAdapter,
  ProviderResourceDefinition,
} from './types';

const cidrRegex =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/([0-9]|[1-2][0-9]|3[0-2])$/;

const tfIdentifierRegex = /^[a-z][a-z0-9_-]*$/;

const tagsSchema = z.record(z.string(), z.string()).default({});

function zodValidate(
  schema: z.ZodTypeAny,
  config: Record<string, unknown>
): { valid: boolean; errors: Record<string, string> } {
  const parsed = schema.safeParse(config);
  if (parsed.success) {
    return { valid: true, errors: {} };
  }
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.join('.') || '_form';
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return { valid: false, errors };
}

export const awsVpcSchema = z.object({
  name: z
    .string()
    .min(2, 'VPC name must be at least 2 characters')
    .regex(tfIdentifierRegex, 'Use lowercase letters, numbers, hyphens, or underscores'),
  cidr_block: z.string().regex(cidrRegex, 'Must be a valid IPv4 CIDR block (e.g. 10.0.0.0/16)'),
  enable_dns_support: z.boolean(),
  enable_dns_hostnames: z.boolean(),
  instance_tenancy: z.enum(['default', 'dedicated']),
  tags: tagsSchema,
});

export const awsSubnetSchema = z.object({
  name: z
    .string()
    .min(2, 'Subnet name must be at least 2 characters')
    .regex(tfIdentifierRegex, 'Use lowercase letters, numbers, hyphens, or underscores'),
  vpc_ref: z.string().min(1, 'Select or reference a parent AWS VPC'),
  cidr_block: z.string().regex(cidrRegex, 'Must be a valid IPv4 subnet CIDR (e.g. 10.0.1.0/24)'),
  availability_zone: z.string().min(2, 'Availability zone is required (e.g. us-east-1a)'),
  map_public_ip_on_launch: z.boolean(),
  tags: tagsSchema,
});

export const awsIgwSchema = z.object({
  name: z
    .string()
    .min(2, 'Internet Gateway name is required')
    .regex(tfIdentifierRegex, 'Use lowercase letters, numbers, hyphens, or underscores'),
  vpc_ref: z.string().min(1, 'Attach this Internet Gateway to an AWS VPC'),
  tags: tagsSchema,
});

export const awsNatSchema = z.object({
  name: z
    .string()
    .min(2, 'NAT Gateway name is required')
    .regex(tfIdentifierRegex, 'Use lowercase letters, numbers, hyphens, or underscores'),
  subnet_ref: z.string().min(1, 'NAT Gateway requires a public subnet reference'),
  connectivity_type: z.enum(['public', 'private']),
  allocate_eip: z.boolean(),
  tags: tagsSchema,
});

export const awsRouteTableSchema = z.object({
  name: z
    .string()
    .min(2, 'Route Table name is required')
    .regex(tfIdentifierRegex, 'Use lowercase letters, numbers, hyphens, or underscores'),
  vpc_ref: z.string().min(1, 'Route Table must belong to a VPC'),
  default_route_cidr: z.string().regex(cidrRegex, 'Valid destination CIDR required (e.g. 0.0.0.0/0)'),
  gateway_ref: z.string().optional().default(''),
  subnet_ref: z.string().optional().default(''),
  tags: tagsSchema,
});

export const awsSecurityGroupSchema = z.object({
  name: z
    .string()
    .min(2, 'Security group name is required')
    .regex(tfIdentifierRegex, 'Use lowercase letters, numbers, hyphens, or underscores'),
  description: z.string().min(3, 'Description is required by AWS EC2 API'),
  vpc_ref: z.string().min(1, 'Security group must reference a VPC'),
  ingress_port: z.coerce.number().int().min(0).max(65535),
  ingress_protocol: z.enum(['tcp', 'udp', 'icmp', '-1']),
  ingress_cidr: z.string().regex(cidrRegex, 'Valid ingress CIDR required (e.g. 10.0.0.0/16)'),
  egress_all: z.boolean(),
  tags: tagsSchema,
});

export const awsInstanceSchema = z.object({
  name: z
    .string()
    .min(2, 'Instance name is required')
    .regex(tfIdentifierRegex, 'Use lowercase letters, numbers, hyphens, or underscores'),
  ami: z.string().min(5, 'AMI ID or SSM parameter path required (e.g. ami-0c55b159cbfafe1f0)'),
  instance_type: z.enum([
    't3.micro',
    't3.small',
    't3.medium',
    't3.large',
    'm6i.large',
    'm6i.xlarge',
    'c6i.large',
  ]),
  subnet_ref: z.string().min(1, 'EC2 instance must be placed in a subnet'),
  security_group_refs: z.string().optional().default(''),
  key_name: z.string().optional().default(''),
  iam_instance_profile_ref: z.string().optional().default(''),
  root_volume_size: z.coerce.number().int().min(8).max(16384),
  root_volume_type: z.enum(['gp3', 'gp2', 'io2']),
  root_encrypted: z.boolean(),
  monitoring: z.boolean(),
  tags: tagsSchema,
});

export const awsS3BucketSchema = z.object({
  bucket_name: z
    .string()
    .min(3, 'Bucket name must be at least 3 characters')
    .max(63, 'Bucket name cannot exceed 63 characters')
    .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, 'Lowercase letters, numbers, dots, and hyphens only'),
  versioning_enabled: z.boolean(),
  sse_algorithm: z.enum(['AES256', 'aws:kms']),
  block_public_access: z.boolean(),
  force_destroy: z.boolean(),
  tags: tagsSchema,
});

export const awsIamRoleSchema = z.object({
  name: z
    .string()
    .min(2, 'IAM role name is required')
    .regex(/^[a-zA-Z0-9+=,.@_-]+$/, 'Invalid IAM role name characters'),
  trusted_service: z.enum([
    'ec2.amazonaws.com',
    'ecs-tasks.amazonaws.com',
    'lambda.amazonaws.com',
    'rds.amazonaws.com',
  ]),
  managed_policy_arn: z.string().optional().default(''),
  max_session_duration: z.coerce.number().int().min(3600).max(43200),
  create_instance_profile: z.boolean(),
  tags: tagsSchema,
});

export const awsLbSchema = z.object({
  name: z
    .string()
    .min(2, 'Load balancer name is required')
    .max(32, 'ALB name cannot exceed 32 characters')
    .regex(/^[a-z0-9-]+$/, 'Lowercase alphanumeric and hyphens only'),
  load_balancer_type: z.enum(['application', 'network']),
  internal: z.boolean(),
  subnet_refs: z.string().min(1, 'At least two subnets in different AZs recommended'),
  security_group_refs: z.string().optional().default(''),
  enable_deletion_protection: z.boolean(),
  listener_port: z.coerce.number().int().min(1).max(65535),
  listener_protocol: z.enum(['HTTP', 'HTTPS', 'TCP']),
  tags: tagsSchema,
});

export const awsDbInstanceSchema = z.object({
  identifier: z
    .string()
    .min(2, 'DB identifier is required')
    .max(63)
    .regex(/^[a-z][a-z0-9-]*$/, 'Must start with lowercase letter; lowercase and hyphens only'),
  engine: z.enum(['postgres', 'mysql', 'mariadb']),
  engine_version: z.string().min(1, 'Engine version required'),
  instance_class: z.enum([
    'db.t4g.micro',
    'db.t4g.small',
    'db.t4g.medium',
    'db.m6g.large',
    'db.r6g.large',
  ]),
  allocated_storage: z.coerce.number().int().min(20).max(65536),
  db_name: z.string().min(1, 'Initial database name required'),
  username: z.string().min(2, 'Master username required'),
  subnet_refs: z.string().min(1, 'Subnet group requires subnet references'),
  security_group_refs: z.string().optional().default(''),
  multi_az: z.boolean(),
  storage_encrypted: z.boolean(),
  publicly_accessible: z.boolean(),
  skip_final_snapshot: z.boolean(),
  tags: tagsSchema,
});

const commonTagsField: InspectorFieldSchema = {
  name: 'tags',
  label: 'Resource Tags',
  type: 'tags',
  tooltip: 'Key-value tags merged with provider default_tags.',
  section: 'Metadata',
};

export const AWS_RESOURCE_CATALOG: Record<string, ProviderResourceDefinition> = {
  aws_vpc: {
    provider: 'aws',
    type: 'aws_vpc',
    label: 'VPC',
    shortLabel: 'VPC',
    category: 'Networking',
    description: 'Isolated virtual private cloud network with DNS and CIDR allocation.',
    terraformDocSlug: 'vpc',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '$0.00 / mo (VPC base resource)',
    defaultConfig: () => ({
      name: 'primary-vpc',
      cidr_block: '10.0.0.0/16',
      enable_dns_support: true,
      enable_dns_hostnames: true,
      instance_tenancy: 'default',
      tags: { Tier: 'Network' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Resource Name',
        type: 'text',
        required: true,
        placeholder: 'primary-vpc',
        tooltip: 'Used for the Name tag and Terraform logical resource identifier.',
        section: 'General',
      },
      {
        name: 'cidr_block',
        label: 'IPv4 CIDR Block',
        type: 'text',
        required: true,
        placeholder: '10.0.0.0/16',
        tooltip: 'Primary IPv4 CIDR block for the VPC (/16 to /28).',
        section: 'Networking & Security',
      },
      {
        name: 'instance_tenancy',
        label: 'Instance Tenancy',
        type: 'select',
        required: true,
        tooltip: 'Tenancy option for instances launched into the VPC.',
        options: [
          { label: 'Default (Shared)', value: 'default' },
          { label: 'Dedicated', value: 'dedicated' },
        ],
        section: 'Configuration',
      },
      {
        name: 'enable_dns_support',
        label: 'Enable DNS Support',
        type: 'boolean',
        tooltip: 'Enable Amazon-provided DNS resolution inside this VPC.',
        section: 'Networking & Security',
      },
      {
        name: 'enable_dns_hostnames',
        label: 'Enable DNS Hostnames',
        type: 'boolean',
        tooltip: 'Assign public DNS hostnames to instances with public IPs.',
        section: 'Networking & Security',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsVpcSchema, c),
    summarize: (c) => [
      String(c.cidr_block || '10.0.0.0/16'),
      c.enable_dns_hostnames ? 'DNS Hostnames On' : 'DNS Hostnames Off',
    ],
  },

  aws_subnet: {
    provider: 'aws',
    type: 'aws_subnet',
    label: 'Subnet',
    shortLabel: 'Subnet',
    category: 'Networking',
    description: 'Availability Zone-scoped IP range inside an AWS VPC.',
    terraformDocSlug: 'subnet',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '$0.00 / mo',
    defaultConfig: () => ({
      name: 'public-subnet-a',
      vpc_ref: '',
      cidr_block: '10.0.1.0/24',
      availability_zone: 'us-east-1a',
      map_public_ip_on_launch: true,
      tags: { Tier: 'Public' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Subnet Name',
        type: 'text',
        required: true,
        placeholder: 'public-subnet-a',
        tooltip: 'Logical name and Name tag for this subnet.',
        section: 'General',
      },
      {
        name: 'vpc_ref',
        label: 'Parent VPC',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_vpc'],
        placeholder: 'Select VPC node',
        tooltip: 'Generates aws_vpc.<logical_name>.id reference.',
        section: 'Networking & Security',
      },
      {
        name: 'cidr_block',
        label: 'Subnet CIDR Block',
        type: 'text',
        required: true,
        placeholder: '10.0.1.0/24',
        tooltip: 'Must be a valid subset of the parent VPC CIDR block.',
        section: 'Networking & Security',
      },
      {
        name: 'availability_zone',
        label: 'Availability Zone',
        type: 'select',
        required: true,
        tooltip: 'AWS Availability Zone for fault isolation.',
        options: [
          { label: 'us-east-1a', value: 'us-east-1a' },
          { label: 'us-east-1b', value: 'us-east-1b' },
          { label: 'us-east-1c', value: 'us-east-1c' },
          { label: 'us-west-2a', value: 'us-west-2a' },
          { label: 'us-west-2b', value: 'us-west-2b' },
          { label: 'eu-west-1a', value: 'eu-west-1a' },
        ],
        section: 'Configuration',
      },
      {
        name: 'map_public_ip_on_launch',
        label: 'Auto-assign Public IPv4',
        type: 'boolean',
        tooltip: 'Enable for public subnets; keep disabled for private/database subnets.',
        section: 'Networking & Security',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsSubnetSchema, c),
    summarize: (c) => [
      String(c.cidr_block || '10.0.1.0/24'),
      String(c.availability_zone || 'us-east-1a'),
      c.map_public_ip_on_launch ? 'Public IP' : 'Private',
    ],
  },

  aws_internet_gateway: {
    provider: 'aws',
    type: 'aws_internet_gateway',
    label: 'Internet Gateway',
    shortLabel: 'IGW',
    category: 'Networking',
    description: 'Horizontally scaled VPC component enabling internet ingress/egress.',
    terraformDocSlug: 'internet_gateway',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '$0.00 / mo (data transfer billed separately)',
    defaultConfig: () => ({
      name: 'primary-igw',
      vpc_ref: '',
      tags: { Tier: 'Edge' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Gateway Name',
        type: 'text',
        required: true,
        placeholder: 'primary-igw',
        tooltip: 'Name tag and Terraform identifier for the Internet Gateway.',
        section: 'General',
      },
      {
        name: 'vpc_ref',
        label: 'Attached VPC',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_vpc'],
        placeholder: 'Select VPC node',
        tooltip: 'VPC to attach this Internet Gateway to.',
        section: 'Networking & Security',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsIgwSchema, c),
    summarize: (c) => [c.vpc_ref ? `VPC: ${c.vpc_ref}` : 'Unattached VPC'],
  },

  aws_nat_gateway: {
    provider: 'aws',
    type: 'aws_nat_gateway',
    label: 'NAT Gateway',
    shortLabel: 'NAT GW',
    category: 'Networking',
    description: 'Managed Network Address Translation service for private subnet outbound traffic.',
    terraformDocSlug: 'nat_gateway',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '~$32.85 / mo + data processing',
    defaultConfig: () => ({
      name: 'primary-nat',
      subnet_ref: '',
      connectivity_type: 'public',
      allocate_eip: true,
      tags: { Tier: 'Network' },
    }),
    fields: [
      {
        name: 'name',
        label: 'NAT Gateway Name',
        type: 'text',
        required: true,
        placeholder: 'primary-nat',
        tooltip: 'Logical name for NAT Gateway and optional Elastic IP.',
        section: 'General',
      },
      {
        name: 'subnet_ref',
        label: 'Public Subnet',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_subnet'],
        placeholder: 'Select Public Subnet',
        tooltip: 'Subnet where the NAT Gateway resides.',
        section: 'Networking & Security',
      },
      {
        name: 'connectivity_type',
        label: 'Connectivity Type',
        type: 'select',
        required: true,
        tooltip: 'Public NAT gateways require an Elastic IP allocation.',
        options: [
          { label: 'Public', value: 'public' },
          { label: 'Private', value: 'private' },
        ],
        section: 'Configuration',
      },
      {
        name: 'allocate_eip',
        label: 'Provision Dedicated Elastic IP',
        type: 'boolean',
        tooltip: 'Generates an accompanying aws_eip resource in Terraform.',
        section: 'Configuration',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsNatSchema, c),
    summarize: (c) => [
      String(c.connectivity_type || 'public').toUpperCase(),
      c.allocate_eip ? 'Auto EIP' : 'No EIP',
    ],
  },

  aws_route_table: {
    provider: 'aws',
    type: 'aws_route_table',
    label: 'Route Table',
    shortLabel: 'Route Table',
    category: 'Networking',
    description: 'Controls packet routing rules and subnet associations within a VPC.',
    terraformDocSlug: 'route_table',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '$0.00 / mo',
    defaultConfig: () => ({
      name: 'public-rt',
      vpc_ref: '',
      default_route_cidr: '0.0.0.0/0',
      gateway_ref: '',
      subnet_ref: '',
      tags: { Tier: 'Network' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Route Table Name',
        type: 'text',
        required: true,
        placeholder: 'public-rt',
        tooltip: 'Terraform identifier and Name tag.',
        section: 'General',
      },
      {
        name: 'vpc_ref',
        label: 'Parent VPC',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_vpc'],
        tooltip: 'VPC owning this route table.',
        section: 'Networking & Security',
      },
      {
        name: 'default_route_cidr',
        label: 'Route Destination CIDR',
        type: 'text',
        required: true,
        placeholder: '0.0.0.0/0',
        tooltip: 'Destination CIDR block for the primary route.',
        section: 'Networking & Security',
      },
      {
        name: 'gateway_ref',
        label: 'Target Gateway (IGW / NAT)',
        type: 'resource_ref',
        refResourceTypes: ['aws_internet_gateway', 'aws_nat_gateway'],
        tooltip: 'Target gateway resource for the default route.',
        section: 'Networking & Security',
      },
      {
        name: 'subnet_ref',
        label: 'Associated Subnet',
        type: 'resource_ref',
        refResourceTypes: ['aws_subnet'],
        tooltip: 'Generates aws_route_table_association when selected.',
        section: 'Networking & Security',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsRouteTableSchema, c),
    summarize: (c) => [
      String(c.default_route_cidr || '0.0.0.0/0'),
      c.gateway_ref ? `Via ${c.gateway_ref}` : 'Local routes only',
    ],
  },

  aws_security_group: {
    provider: 'aws',
    type: 'aws_security_group',
    label: 'Security Group',
    shortLabel: 'Security Group',
    category: 'Security & IAM',
    description: 'Stateful virtual firewall controlling inbound and outbound traffic.',
    terraformDocSlug: 'security_group',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '$0.00 / mo',
    defaultConfig: () => ({
      name: 'app-sg',
      description: 'Application tier security group',
      vpc_ref: '',
      ingress_port: 443,
      ingress_protocol: 'tcp',
      ingress_cidr: '10.0.0.0/16',
      egress_all: true,
      tags: { Tier: 'Security' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Security Group Name',
        type: 'text',
        required: true,
        placeholder: 'app-sg',
        tooltip: 'Name of the security group.',
        section: 'General',
      },
      {
        name: 'description',
        label: 'Description',
        type: 'text',
        required: true,
        placeholder: 'Managed by Terraform Visual Studio',
        tooltip: 'Immutable description required by AWS.',
        section: 'General',
      },
      {
        name: 'vpc_ref',
        label: 'VPC',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_vpc'],
        tooltip: 'VPC where this security group is enforced.',
        section: 'Networking & Security',
      },
      {
        name: 'ingress_port',
        label: 'Ingress Port',
        type: 'number',
        required: true,
        tooltip: 'Primary inbound TCP/UDP port (e.g. 443, 80, 5432).',
        section: 'Networking & Security',
      },
      {
        name: 'ingress_protocol',
        label: 'Ingress Protocol',
        type: 'select',
        required: true,
        tooltip: 'Protocol for the primary ingress rule.',
        options: [
          { label: 'TCP', value: 'tcp' },
          { label: 'UDP', value: 'udp' },
          { label: 'ICMP', value: 'icmp' },
          { label: 'All (-1)', value: '-1' },
        ],
        section: 'Networking & Security',
      },
      {
        name: 'ingress_cidr',
        label: 'Ingress Source CIDR',
        type: 'text',
        required: true,
        placeholder: '10.0.0.0/16',
        tooltip: 'Restrict CIDR blocks rather than using 0.0.0.0/0 on sensitive ports.',
        section: 'Networking & Security',
      },
      {
        name: 'egress_all',
        label: 'Allow All Outbound Egress',
        type: 'boolean',
        tooltip: 'Permits outbound traffic to 0.0.0.0/0 on all ports.',
        section: 'Networking & Security',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsSecurityGroupSchema, c),
    summarize: (c) => [
      `${String(c.ingress_protocol || 'tcp').toUpperCase()}:${c.ingress_port ?? 443}`,
      String(c.ingress_cidr || '10.0.0.0/16'),
    ],
  },

  aws_instance: {
    provider: 'aws',
    type: 'aws_instance',
    label: 'EC2 Instance',
    shortLabel: 'EC2',
    category: 'Compute',
    description: 'Virtual compute server in AWS EC2 with EBS storage and IAM profile.',
    terraformDocSlug: 'instance',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '~$15–$70 / mo (varies by instance type)',
    defaultConfig: () => ({
      name: 'web-server',
      ami: 'ami-0c55b159cbfafe1f0',
      instance_type: 't3.medium',
      subnet_ref: '',
      security_group_refs: '',
      key_name: '',
      iam_instance_profile_ref: '',
      root_volume_size: 30,
      root_volume_type: 'gp3',
      root_encrypted: true,
      monitoring: true,
      tags: { Role: 'AppServer' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Instance Name',
        type: 'text',
        required: true,
        placeholder: 'web-server',
        tooltip: 'Resource logical identifier and EC2 Name tag.',
        section: 'General',
      },
      {
        name: 'ami',
        label: 'AMI ID',
        type: 'text',
        required: true,
        placeholder: 'ami-0c55b159cbfafe1f0',
        tooltip: 'Amazon Machine Image ID valid in the target AWS region.',
        section: 'Configuration',
      },
      {
        name: 'instance_type',
        label: 'Instance Type',
        type: 'select',
        required: true,
        tooltip: 'EC2 instance hardware profile.',
        options: [
          { label: 't3.micro (2 vCPU · 1 GiB)', value: 't3.micro' },
          { label: 't3.small (2 vCPU · 2 GiB)', value: 't3.small' },
          { label: 't3.medium (2 vCPU · 4 GiB)', value: 't3.medium' },
          { label: 't3.large (2 vCPU · 8 GiB)', value: 't3.large' },
          { label: 'm6i.large (2 vCPU · 8 GiB)', value: 'm6i.large' },
          { label: 'm6i.xlarge (4 vCPU · 16 GiB)', value: 'm6i.xlarge' },
          { label: 'c6i.large (2 vCPU · 4 GiB)', value: 'c6i.large' },
        ],
        section: 'Configuration',
      },
      {
        name: 'subnet_ref',
        label: 'Subnet',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_subnet'],
        tooltip: 'Subnet where this EC2 instance launches.',
        section: 'Networking & Security',
      },
      {
        name: 'security_group_refs',
        label: 'Security Group',
        type: 'resource_ref',
        refResourceTypes: ['aws_security_group'],
        tooltip: 'Security group controlling instance traffic.',
        section: 'Networking & Security',
      },
      {
        name: 'iam_instance_profile_ref',
        label: 'IAM Role / Profile',
        type: 'resource_ref',
        refResourceTypes: ['aws_iam_role'],
        tooltip: 'IAM role attached via aws_iam_instance_profile.',
        section: 'Networking & Security',
      },
      {
        name: 'key_name',
        label: 'EC2 Key Pair',
        type: 'text',
        placeholder: 'optional-ssh-key',
        tooltip: 'Optional EC2 SSH key pair name (prefer SSM Session Manager).',
        section: 'Networking & Security',
      },
      {
        name: 'root_volume_size',
        label: 'Root Volume Size (GiB)',
        type: 'number',
        required: true,
        tooltip: 'EBS root block device size in GiB.',
        section: 'Configuration',
      },
      {
        name: 'root_volume_type',
        label: 'Root Volume Type',
        type: 'select',
        required: true,
        tooltip: 'EBS storage class (gp3 recommended).',
        options: [
          { label: 'gp3 (General Purpose SSD)', value: 'gp3' },
          { label: 'gp2 (Previous Gen SSD)', value: 'gp2' },
          { label: 'io2 (Provisioned IOPS)', value: 'io2' },
        ],
        section: 'Configuration',
      },
      {
        name: 'root_encrypted',
        label: 'Encrypt Root Volume',
        type: 'boolean',
        tooltip: 'Enforce EBS encryption at rest.',
        section: 'Networking & Security',
      },
      {
        name: 'monitoring',
        label: 'Detailed CloudWatch Monitoring',
        type: 'boolean',
        tooltip: 'Enable 1-minute granularity CloudWatch metrics.',
        section: 'Configuration',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsInstanceSchema, c),
    summarize: (c) => [
      String(c.instance_type || 't3.medium'),
      `${c.root_volume_size ?? 30} GiB ${c.root_volume_type || 'gp3'}`,
    ],
  },

  aws_s3_bucket: {
    provider: 'aws',
    type: 'aws_s3_bucket',
    label: 'S3 Bucket',
    shortLabel: 'S3 Bucket',
    category: 'Storage',
    description: 'Object storage bucket with versioning, SSE encryption, and public access block.',
    terraformDocSlug: 's3_bucket',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '~$0.023 / GB-month',
    defaultConfig: () => ({
      bucket_name: 'acme-platform-artifacts-prod',
      versioning_enabled: true,
      sse_algorithm: 'AES256',
      block_public_access: true,
      force_destroy: false,
      tags: { Classification: 'Internal' },
    }),
    fields: [
      {
        name: 'bucket_name',
        label: 'Global Bucket Name',
        type: 'text',
        required: true,
        placeholder: 'acme-platform-artifacts-prod',
        tooltip: 'Globally unique DNS-compliant S3 bucket name.',
        section: 'General',
      },
      {
        name: 'sse_algorithm',
        label: 'Server-Side Encryption',
        type: 'select',
        required: true,
        tooltip: 'Default encryption algorithm for stored objects.',
        options: [
          { label: 'AES256 (SSE-S3)', value: 'AES256' },
          { label: 'aws:kms (SSE-KMS)', value: 'aws:kms' },
        ],
        section: 'Networking & Security',
      },
      {
        name: 'versioning_enabled',
        label: 'Object Versioning',
        type: 'boolean',
        tooltip: 'Retain historical object versions for recovery.',
        section: 'Configuration',
      },
      {
        name: 'block_public_access',
        label: 'Block All Public Access',
        type: 'boolean',
        tooltip: 'Attaches aws_s3_bucket_public_access_block with all 4 flags enabled.',
        section: 'Networking & Security',
      },
      {
        name: 'force_destroy',
        label: 'Allow Force Destroy',
        type: 'boolean',
        tooltip: 'Permit destroying non-empty buckets during terraform destroy.',
        section: 'Configuration',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsS3BucketSchema, c),
    summarize: (c) => [
      String(c.sse_algorithm || 'AES256'),
      c.block_public_access ? 'Private' : 'Public Check',
    ],
  },

  aws_iam_role: {
    provider: 'aws',
    type: 'aws_iam_role',
    label: 'IAM Role',
    shortLabel: 'IAM Role',
    category: 'Security & IAM',
    description: 'Least-privilege IAM role and trust policy for AWS compute or services.',
    terraformDocSlug: 'iam_role',
    supportsBulkImportInPhase3: true,
    estimatedMonthlyUsdHint: '$0.00 / mo',
    defaultConfig: () => ({
      name: 'app-execution-role',
      trusted_service: 'ec2.amazonaws.com',
      managed_policy_arn: 'arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore',
      max_session_duration: 3600,
      create_instance_profile: true,
      tags: { Security: 'LeastPrivilege' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Role Name',
        type: 'text',
        required: true,
        placeholder: 'app-execution-role',
        tooltip: 'IAM Role name within the AWS account.',
        section: 'General',
      },
      {
        name: 'trusted_service',
        label: 'Trusted Service Principal',
        type: 'select',
        required: true,
        tooltip: 'AWS service authorized to call sts:AssumeRole.',
        options: [
          { label: 'EC2 (ec2.amazonaws.com)', value: 'ec2.amazonaws.com' },
          { label: 'ECS Tasks (ecs-tasks.amazonaws.com)', value: 'ecs-tasks.amazonaws.com' },
          { label: 'Lambda (lambda.amazonaws.com)', value: 'lambda.amazonaws.com' },
          { label: 'RDS (rds.amazonaws.com)', value: 'rds.amazonaws.com' },
        ],
        section: 'Networking & Security',
      },
      {
        name: 'managed_policy_arn',
        label: 'Managed Policy ARN',
        type: 'text',
        placeholder: 'arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore',
        tooltip: 'Optional AWS managed policy ARN to attach.',
        section: 'Networking & Security',
      },
      {
        name: 'max_session_duration',
        label: 'Max Session Duration (sec)',
        type: 'number',
        required: true,
        tooltip: 'Between 3600 (1 hour) and 43200 (12 hours).',
        section: 'Configuration',
      },
      {
        name: 'create_instance_profile',
        label: 'Create EC2 Instance Profile',
        type: 'boolean',
        tooltip: 'Generates aws_iam_instance_profile for EC2 attachment.',
        section: 'Configuration',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsIamRoleSchema, c),
    summarize: (c) => [
      String(c.trusted_service || 'ec2.amazonaws.com').replace('.amazonaws.com', ''),
      c.create_instance_profile ? 'Instance Profile' : 'Service Role',
    ],
  },

  aws_lb: {
    provider: 'aws',
    type: 'aws_lb',
    label: 'Load Balancer',
    shortLabel: 'ALB / NLB',
    category: 'Networking',
    description: 'Elastic Load Balancing v2 (Application or Network Load Balancer).',
    terraformDocSlug: 'lb',
    supportsBulkImportInPhase3: false,
    estimatedMonthlyUsdHint: '~$16.20 / mo + LCU usage',
    defaultConfig: () => ({
      name: 'web-alb',
      load_balancer_type: 'application',
      internal: false,
      subnet_refs: '',
      security_group_refs: '',
      enable_deletion_protection: true,
      listener_port: 443,
      listener_protocol: 'HTTPS',
      tags: { Tier: 'Ingress' },
    }),
    fields: [
      {
        name: 'name',
        label: 'Load Balancer Name',
        type: 'text',
        required: true,
        placeholder: 'web-alb',
        tooltip: 'Max 32 characters; lowercase letters, numbers, and hyphens.',
        section: 'General',
      },
      {
        name: 'load_balancer_type',
        label: 'LB Type',
        type: 'select',
        required: true,
        tooltip: 'Layer 7 (Application) or Layer 4 (Network).',
        options: [
          { label: 'Application (ALB)', value: 'application' },
          { label: 'Network (NLB)', value: 'network' },
        ],
        section: 'Configuration',
      },
      {
        name: 'internal',
        label: 'Internal Only',
        type: 'boolean',
        tooltip: 'Disable internet-facing public endpoint.',
        section: 'Networking & Security',
      },
      {
        name: 'subnet_refs',
        label: 'Primary Subnet',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_subnet'],
        tooltip: 'Subnet where ALB nodes are provisioned.',
        section: 'Networking & Security',
      },
      {
        name: 'security_group_refs',
        label: 'Security Group',
        type: 'resource_ref',
        refResourceTypes: ['aws_security_group'],
        tooltip: 'Required for Application Load Balancers.',
        section: 'Networking & Security',
      },
      {
        name: 'listener_port',
        label: 'Listener Port',
        type: 'number',
        required: true,
        tooltip: 'Frontend listener port (e.g. 443 or 80).',
        section: 'Configuration',
      },
      {
        name: 'listener_protocol',
        label: 'Listener Protocol',
        type: 'select',
        required: true,
        tooltip: 'Frontend protocol for the default listener.',
        options: [
          { label: 'HTTPS', value: 'HTTPS' },
          { label: 'HTTP', value: 'HTTP' },
          { label: 'TCP', value: 'TCP' },
        ],
        section: 'Configuration',
      },
      {
        name: 'enable_deletion_protection',
        label: 'Deletion Protection',
        type: 'boolean',
        tooltip: 'Prevent accidental load balancer destruction.',
        section: 'Networking & Security',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsLbSchema, c),
    summarize: (c) => [
      String(c.load_balancer_type || 'application').toUpperCase(),
      `${c.listener_protocol || 'HTTPS'}:${c.listener_port ?? 443}`,
    ],
  },

  aws_db_instance: {
    provider: 'aws',
    type: 'aws_db_instance',
    label: 'RDS Instance',
    shortLabel: 'RDS DB',
    category: 'Database',
    description: 'Managed relational database instance with encryption and Multi-AZ support.',
    terraformDocSlug: 'db_instance',
    supportsBulkImportInPhase3: false,
    estimatedMonthlyUsdHint: '~$26–$180 / mo (varies by class & Multi-AZ)',
    defaultConfig: () => ({
      identifier: 'app-postgres-db',
      engine: 'postgres',
      engine_version: '16.3',
      instance_class: 'db.t4g.medium',
      allocated_storage: 100,
      db_name: 'appdb',
      username: 'tfadmin',
      subnet_refs: '',
      security_group_refs: '',
      multi_az: true,
      storage_encrypted: true,
      publicly_accessible: false,
      skip_final_snapshot: false,
      tags: { Tier: 'Data' },
    }),
    fields: [
      {
        name: 'identifier',
        label: 'DB Identifier',
        type: 'text',
        required: true,
        placeholder: 'app-postgres-db',
        tooltip: 'Unique RDS instance identifier in the region.',
        section: 'General',
      },
      {
        name: 'engine',
        label: 'Database Engine',
        type: 'select',
        required: true,
        tooltip: 'Relational database engine.',
        options: [
          { label: 'PostgreSQL', value: 'postgres' },
          { label: 'MySQL', value: 'mysql' },
          { label: 'MariaDB', value: 'mariadb' },
        ],
        section: 'Configuration',
      },
      {
        name: 'engine_version',
        label: 'Engine Version',
        type: 'text',
        required: true,
        placeholder: '16.3',
        tooltip: 'Major or minor engine version string.',
        section: 'Configuration',
      },
      {
        name: 'instance_class',
        label: 'DB Instance Class',
        type: 'select',
        required: true,
        tooltip: 'Compute and memory capacity class.',
        options: [
          { label: 'db.t4g.micro (2 vCPU · 1 GiB)', value: 'db.t4g.micro' },
          { label: 'db.t4g.small (2 vCPU · 2 GiB)', value: 'db.t4g.small' },
          { label: 'db.t4g.medium (2 vCPU · 4 GiB)', value: 'db.t4g.medium' },
          { label: 'db.m6g.large (2 vCPU · 8 GiB)', value: 'db.m6g.large' },
          { label: 'db.r6g.large (2 vCPU · 16 GiB)', value: 'db.r6g.large' },
        ],
        section: 'Configuration',
      },
      {
        name: 'allocated_storage',
        label: 'Storage (GiB)',
        type: 'number',
        required: true,
        tooltip: 'Minimum 20 GiB for gp3/gp2 RDS volumes.',
        section: 'Configuration',
      },
      {
        name: 'db_name',
        label: 'Initial Database Name',
        type: 'text',
        required: true,
        placeholder: 'appdb',
        tooltip: 'Database schema created at provisioning time.',
        section: 'Configuration',
      },
      {
        name: 'username',
        label: 'Master Username',
        type: 'text',
        required: true,
        placeholder: 'tfadmin',
        tooltip: 'Master user (password managed via Secrets Manager / TF var, never hardcoded).',
        section: 'Networking & Security',
      },
      {
        name: 'subnet_refs',
        label: 'Private Subnet',
        type: 'resource_ref',
        required: true,
        refResourceTypes: ['aws_subnet'],
        tooltip: 'Generates an aws_db_subnet_group referencing selected subnets.',
        section: 'Networking & Security',
      },
      {
        name: 'security_group_refs',
        label: 'Security Group',
        type: 'resource_ref',
        refResourceTypes: ['aws_security_group'],
        tooltip: 'VPC Security Group controlling database port access.',
        section: 'Networking & Security',
      },
      {
        name: 'multi_az',
        label: 'Multi-AZ High Availability',
        type: 'boolean',
        tooltip: 'Provisions synchronous standby replica in a second Availability Zone.',
        section: 'Configuration',
      },
      {
        name: 'storage_encrypted',
        label: 'Storage Encryption (KMS)',
        type: 'boolean',
        tooltip: 'Encrypt RDS storage and snapshots at rest.',
        section: 'Networking & Security',
      },
      {
        name: 'publicly_accessible',
        label: 'Publicly Accessible',
        type: 'boolean',
        tooltip: 'Keep disabled for production databases.',
        section: 'Networking & Security',
      },
      {
        name: 'skip_final_snapshot',
        label: 'Skip Final Snapshot on Destroy',
        type: 'boolean',
        tooltip: 'Keep disabled in production to prevent data loss.',
        section: 'Configuration',
      },
      commonTagsField,
    ],
    validateConfig: (c) => zodValidate(awsDbInstanceSchema, c),
    summarize: (c) => [
      `${c.engine || 'postgres'} ${c.engine_version || '16.3'}`,
      `${c.instance_class || 'db.t4g.medium'} · ${c.allocated_storage ?? 100}G`,
    ],
  },
};

export const PROVIDER_ADAPTERS: Record<CloudProvider, ProviderAdapter> = {
  aws: {
    provider: 'aws',
    displayName: 'Amazon Web Services',
    status: 'active',
    terraformProviderSource: 'hashicorp/aws',
    terraformProviderVersion: '~> 5.70',
    resources: Object.values(AWS_RESOURCE_CATALOG),
  },
  azure: {
    provider: 'azure',
    displayName: 'Microsoft Azure',
    status: 'planned',
    terraformProviderSource: 'hashicorp/azurerm',
    terraformProviderVersion: '~> 4.0',
    resources: [],
  },
  gcp: {
    provider: 'gcp',
    displayName: 'Google Cloud Platform',
    status: 'planned',
    terraformProviderSource: 'hashicorp/google',
    terraformProviderVersion: '~> 6.0',
    resources: [],
  },
};

export const PLANNED_MULTICLOUD_ADAPTERS = [
  {
    provider: 'azure' as CloudProvider,
    label: 'Azure Virtual Network',
    type: 'azurerm_virtual_network',
    category: 'Networking',
    phase: 'Phase 4 Adapter',
  },
  {
    provider: 'azure' as CloudProvider,
    label: 'Azure Linux VM',
    type: 'azurerm_linux_virtual_machine',
    category: 'Compute',
    phase: 'Phase 4 Adapter',
  },
  {
    provider: 'azure' as CloudProvider,
    label: 'Azure Storage Account',
    type: 'azurerm_storage_account',
    category: 'Storage',
    phase: 'Phase 4 Adapter',
  },
  {
    provider: 'gcp' as CloudProvider,
    label: 'GCP VPC Network',
    type: 'google_compute_network',
    category: 'Networking',
    phase: 'Phase 4 Adapter',
  },
  {
    provider: 'gcp' as CloudProvider,
    label: 'GCP Compute Instance',
    type: 'google_compute_instance',
    category: 'Compute',
    phase: 'Phase 4 Adapter',
  },
  {
    provider: 'gcp' as CloudProvider,
    label: 'GCP Cloud Storage Bucket',
    type: 'google_storage_bucket',
    category: 'Storage',
    phase: 'Phase 4 Adapter',
  },
];

export function getResourceDefinition(
  resourceType: string
): ProviderResourceDefinition | undefined {
  return AWS_RESOURCE_CATALOG[resourceType as AwsResourceType];
}

export function sanitizeTerraformId(input: string, fallback = 'resource'): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[^a-z]+/, '');
  return cleaned || fallback;
}
