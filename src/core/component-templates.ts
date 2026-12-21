import { sanitizeTerraformId } from './aws-catalog';
import type {
  AwsResourceType,
  Environment,
  ModuleCategory,
  ModuleNetworkMode,
  ModuleOutputDef,
  ModuleResourceSpec,
  ModuleVariableDef,
  TerraformModule,
} from './types';

export const DEFAULT_INSTALL_NGINX_SH = `#!/usr/bin/env bash
set -euo pipefail

# Bootstrap Nginx safely without embedded credentials or secrets.
if command -v apt-get >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y nginx
  systemctl enable --now nginx
elif command -v dnf >/dev/null 2>&1; then
  dnf install -y nginx
  systemctl enable --now nginx
elif command -v yum >/dev/null 2>&1; then
  amazon-linux-extras install -y nginx1 || yum install -y nginx
  systemctl enable --now nginx
fi

cat <<'EOF' > /usr/share/nginx/html/index.html
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Terraform Visual Studio App</title></head>
  <body><h1>EC2 application node provisioned with Terraform.</h1></body>
</html>
EOF
`;

export interface ComponentOptionalResourceDef {
  id: string;
  label: string;
  resourceType: AwsResourceType | string;
  fileGroup: string;
  description: string;
  defaultEnabled: boolean;
  required?: boolean;
}

export interface ComponentTemplateDef {
  id: 'ec2-app' | 'vpc-network' | 'rds-db' | 's3-storage';
  slug: string;
  name: string;
  shortLabel: string;
  category: ModuleCategory;
  description: string;
  keywords: string[];
  supportsNetworkMode: boolean;
  recommended: boolean;
  resources: ComponentOptionalResourceDef[];
  auxiliaryFiles?: Record<string, string>;
}

export interface IndividualResourceCatalogItem {
  resourceType: AwsResourceType;
  label: string;
  fileGroup: string;
  category: 'Compute' | 'Networking' | 'Security' | 'Storage' | 'Database' | 'IAM';
  description: string;
  keywords: string[];
}

export const COMPONENT_TEMPLATES: ComponentTemplateDef[] = [
  {
    id: 'ec2-app',
    slug: 'ec2-app',
    name: 'EC2 Application Component',
    shortLabel: 'EC2 App',
    category: 'ec2',
    description:
      'Complete reusable EC2 application module combining Key Pair, Security Group, explicit SSH/HTTP/egress rules, EC2 compute instance(s), encrypted root volume, and nginx bootstrap script.',
    keywords: ['ec2', 'instance', 'compute', 'server', 'nginx', 'ssh', 'key pair', 'security group', 'app'],
    supportsNetworkMode: true,
    recommended: true,
    resources: [
      {
        id: 'key_pair',
        label: 'AWS Key Pair (public key only)',
        resourceType: 'aws_key_pair',
        fileGroup: 'key_pair.tf',
        description: 'Registers SSH public key via var.public_key. Never embeds private keys.',
        defaultEnabled: true,
      },
      {
        id: 'security_group',
        label: 'Security Group',
        resourceType: 'aws_security_group',
        fileGroup: 'security_group.tf',
        description: 'Dedicated security group scoped to the selected VPC.',
        defaultEnabled: true,
      },
      {
        id: 'ssh_ingress',
        label: 'SSH Ingress Rule (port 22)',
        resourceType: 'aws_vpc_security_group_ingress_rule',
        fileGroup: 'security_group.tf',
        description: 'Explicit CIDR required via var.ssh_allowed_cidrs (warns on 0.0.0.0/0).',
        defaultEnabled: true,
      },
      {
        id: 'http_ingress',
        label: 'HTTP Ingress Rule (port 80)',
        resourceType: 'aws_vpc_security_group_ingress_rule',
        fileGroup: 'security_group.tf',
        description: 'Inbound web traffic rule bound to var.http_allowed_cidrs.',
        defaultEnabled: true,
      },
      {
        id: 'egress_all',
        label: 'Outbound Egress Rule (all)',
        resourceType: 'aws_vpc_security_group_egress_rule',
        fileGroup: 'security_group.tf',
        description: 'Allows outbound package updates and AWS API calls.',
        defaultEnabled: true,
      },
      {
        id: 'ec2_instance',
        label: 'EC2 Instance (my_instance)',
        resourceType: 'aws_instance',
        fileGroup: 'ec2.tf',
        description: 'Compute instance(s) using var.ec2_ami_id, encrypted gp3 root volume, and monitoring.',
        defaultEnabled: true,
        required: true,
      },
      {
        id: 'user_data_script',
        label: 'Bootstrap Script (install-nginx.sh)',
        resourceType: 'script',
        fileGroup: 'install-nginx.sh',
        description: 'Attaches file("${path.module}/install-nginx.sh") to user_data.',
        defaultEnabled: true,
      },
    ],
    auxiliaryFiles: {
      'install-nginx.sh': DEFAULT_INSTALL_NGINX_SH,
    },
  },
  {
    id: 'vpc-network',
    slug: 'vpc-network',
    name: 'VPC Network Component',
    shortLabel: 'VPC Network',
    category: 'vpc',
    description:
      'Reusable VPC foundation bundling aws_vpc, public/private subnets, Internet Gateway, and route table associations inside one module folder.',
    keywords: ['vpc', 'network', 'subnet', 'igw', 'internet gateway', 'route table', 'cidr'],
    supportsNetworkMode: false,
    recommended: false,
    resources: [
      {
        id: 'vpc',
        label: 'VPC',
        resourceType: 'aws_vpc',
        fileGroup: 'vpc.tf',
        description: 'Primary VPC with DNS support and hostnames enabled.',
        defaultEnabled: true,
        required: true,
      },
      {
        id: 'public_subnet',
        label: 'Public Subnet',
        resourceType: 'aws_subnet',
        fileGroup: 'subnets.tf',
        description: 'Public subnet with optional auto-assigned public IP.',
        defaultEnabled: true,
      },
      {
        id: 'private_subnet',
        label: 'Private Subnet',
        resourceType: 'aws_subnet',
        fileGroup: 'subnets.tf',
        description: 'Private workload subnet for application servers and databases.',
        defaultEnabled: true,
      },
      {
        id: 'igw',
        label: 'Internet Gateway',
        resourceType: 'aws_internet_gateway',
        fileGroup: 'routing.tf',
        description: 'VPC internet gateway for public subnet egress.',
        defaultEnabled: true,
      },
      {
        id: 'public_rt',
        label: 'Public Route Table & Association',
        resourceType: 'aws_route_table',
        fileGroup: 'routing.tf',
        description: 'Routes 0.0.0.0/0 to the Internet Gateway.',
        defaultEnabled: true,
      },
    ],
  },
  {
    id: 'rds-db',
    slug: 'rds-db',
    name: 'RDS Database Component',
    shortLabel: 'RDS Database',
    category: 'rds',
    description:
      'Private RDS database component bundling a dedicated DB Security Group, DB Subnet Group, and encrypted PostgreSQL instance.',
    keywords: ['rds', 'database', 'postgres', 'mysql', 'db', 'subnet group', 'storage'],
    supportsNetworkMode: false,
    recommended: false,
    resources: [
      {
        id: 'db_sg',
        label: 'Database Security Group',
        resourceType: 'aws_security_group',
        fileGroup: 'security_group.tf',
        description: 'Restricts database port 5432 access to application VPC/SG CIDRs.',
        defaultEnabled: true,
      },
      {
        id: 'db_subnet_group',
        label: 'DB Subnet Group',
        resourceType: 'aws_db_subnet_group',
        fileGroup: 'subnet_group.tf',
        description: 'Multi-AZ subnet group consuming var.private_subnet_ids.',
        defaultEnabled: true,
        required: true,
      },
      {
        id: 'db_instance',
        label: 'RDS DB Instance',
        resourceType: 'aws_db_instance',
        fileGroup: 'rds.tf',
        description: 'Encrypted private RDS instance with configurable engine and class.',
        defaultEnabled: true,
        required: true,
      },
    ],
  },
  {
    id: 's3-storage',
    slug: 's3-storage',
    name: 'S3 Storage Component',
    shortLabel: 'S3 Storage',
    category: 's3',
    description:
      'Hardened S3 storage component combining bucket, versioning, KMS/AES256 encryption configuration, and full public access block.',
    keywords: ['s3', 'bucket', 'storage', 'versioning', 'encryption', 'kms', 'public access'],
    supportsNetworkMode: false,
    recommended: false,
    resources: [
      {
        id: 'bucket',
        label: 'S3 Bucket',
        resourceType: 'aws_s3_bucket',
        fileGroup: 's3.tf',
        description: 'Primary bucket resource driven by var.bucket_name.',
        defaultEnabled: true,
        required: true,
      },
      {
        id: 'versioning',
        label: 'Bucket Versioning',
        resourceType: 'aws_s3_bucket_versioning',
        fileGroup: 's3.tf',
        description: 'Enables object versioning for rollback and audit protection.',
        defaultEnabled: true,
      },
      {
        id: 'encryption',
        label: 'Server-Side Encryption',
        resourceType: 'aws_s3_bucket_server_side_encryption_configuration',
        fileGroup: 's3.tf',
        description: 'Default SSE using aws:kms or AES256.',
        defaultEnabled: true,
      },
      {
        id: 'public_access_block',
        label: 'Public Access Block',
        resourceType: 'aws_s3_bucket_public_access_block',
        fileGroup: 's3.tf',
        description: 'Blocks all public ACLs and bucket policies by default.',
        defaultEnabled: true,
      },
    ],
  },
];

export const INDIVIDUAL_RESOURCE_ITEMS: IndividualResourceCatalogItem[] = [
  {
    resourceType: 'aws_instance',
    label: 'EC2 Instance',
    fileGroup: 'ec2.tf',
    category: 'Compute',
    description: 'Single aws_instance resource block.',
    keywords: ['ec2', 'instance', 'compute', 'vm', 'server'],
  },
  {
    resourceType: 'aws_key_pair',
    label: 'EC2 Key Pair',
    fileGroup: 'key_pair.tf',
    category: 'Security',
    description: 'Registers an SSH public key in AWS.',
    keywords: ['key', 'ssh', 'ec2', 'key pair', 'public key'],
  },
  {
    resourceType: 'aws_security_group',
    label: 'Security Group',
    fileGroup: 'security_group.tf',
    category: 'Security',
    description: 'Stateful VPC security group container.',
    keywords: ['sg', 'security group', 'firewall', 'ec2', 'vpc'],
  },
  {
    resourceType: 'aws_vpc_security_group_ingress_rule',
    label: 'SG Ingress Rule',
    fileGroup: 'security_group.tf',
    category: 'Security',
    description: 'Standalone inbound rule for a security group.',
    keywords: ['ingress', 'rule', 'ssh', 'http', 'security group', 'ec2', 'port'],
  },
  {
    resourceType: 'aws_vpc_security_group_egress_rule',
    label: 'SG Egress Rule',
    fileGroup: 'security_group.tf',
    category: 'Security',
    description: 'Standalone outbound rule for a security group.',
    keywords: ['egress', 'rule', 'outbound', 'security group', 'ec2'],
  },
  {
    resourceType: 'aws_vpc',
    label: 'VPC',
    fileGroup: 'vpc.tf',
    category: 'Networking',
    description: 'Isolated Amazon Virtual Private Cloud.',
    keywords: ['vpc', 'network', 'cidr'],
  },
  {
    resourceType: 'aws_subnet',
    label: 'Subnet',
    fileGroup: 'subnets.tf',
    category: 'Networking',
    description: 'Public or private subnet within a VPC.',
    keywords: ['subnet', 'vpc', 'az', 'network'],
  },
  {
    resourceType: 'aws_internet_gateway',
    label: 'Internet Gateway',
    fileGroup: 'routing.tf',
    category: 'Networking',
    description: 'Attaches internet access to a VPC.',
    keywords: ['igw', 'internet', 'gateway', 'vpc'],
  },
  {
    resourceType: 'aws_route_table',
    label: 'Route Table',
    fileGroup: 'routing.tf',
    category: 'Networking',
    description: 'Controls subnet routing destinations.',
    keywords: ['route', 'table', 'routing', 'vpc'],
  },
  {
    resourceType: 'aws_route_table_association',
    label: 'Route Table Association',
    fileGroup: 'routing.tf',
    category: 'Networking',
    description: 'Binds a subnet to a route table.',
    keywords: ['route', 'association', 'subnet'],
  },
  {
    resourceType: 'aws_eip',
    label: 'Elastic IP',
    fileGroup: 'ec2.tf',
    category: 'Networking',
    description: 'Static IPv4 address for EC2 or NAT.',
    keywords: ['eip', 'elastic ip', 'ec2', 'nat'],
  },
  {
    resourceType: 'aws_s3_bucket',
    label: 'S3 Bucket',
    fileGroup: 's3.tf',
    category: 'Storage',
    description: 'Object storage bucket.',
    keywords: ['s3', 'bucket', 'storage'],
  },
  {
    resourceType: 'aws_s3_bucket_versioning',
    label: 'S3 Versioning',
    fileGroup: 's3.tf',
    category: 'Storage',
    description: 'Bucket versioning configuration block.',
    keywords: ['s3', 'versioning', 'storage'],
  },
  {
    resourceType: 'aws_s3_bucket_server_side_encryption_configuration',
    label: 'S3 Encryption',
    fileGroup: 's3.tf',
    category: 'Storage',
    description: 'Default SSE-KMS or AES256 encryption.',
    keywords: ['s3', 'encryption', 'kms', 'security'],
  },
  {
    resourceType: 'aws_s3_bucket_public_access_block',
    label: 'S3 Public Access Block',
    fileGroup: 's3.tf',
    category: 'Storage',
    description: 'Hardens bucket against accidental public exposure.',
    keywords: ['s3', 'public', 'block', 'security'],
  },
  {
    resourceType: 'aws_db_subnet_group',
    label: 'DB Subnet Group',
    fileGroup: 'subnet_group.tf',
    category: 'Database',
    description: 'Groups private subnets for RDS.',
    keywords: ['rds', 'db', 'subnet group', 'database'],
  },
  {
    resourceType: 'aws_db_instance',
    label: 'RDS Instance',
    fileGroup: 'rds.tf',
    category: 'Database',
    description: 'Managed relational database instance.',
    keywords: ['rds', 'postgres', 'mysql', 'database'],
  },
  {
    resourceType: 'aws_iam_role',
    label: 'IAM Role',
    fileGroup: 'iam.tf',
    category: 'IAM',
    description: 'Assumable AWS IAM execution role.',
    keywords: ['iam', 'role', 'ec2', 'profile', 'security'],
  },
  {
    resourceType: 'aws_lb',
    label: 'Application Load Balancer',
    fileGroup: 'alb.tf',
    category: 'Networking',
    description: 'HTTP/HTTPS load balancer.',
    keywords: ['alb', 'elb', 'load balancer', 'ec2', 'http'],
  },
];

export interface BuildComponentOptions {
  networkMode?: ModuleNetworkMode;
  enabledResourceIds?: string[];
  slug?: string;
  name?: string;
}

export interface BuiltComponentModule {
  templateId: ComponentTemplateDef['id'];
  slug: string;
  name: string;
  category: ModuleCategory;
  description: string;
  networkMode: ModuleNetworkMode;
  resources: ModuleResourceSpec[];
  variables: ModuleVariableDef[];
  outputs: ModuleOutputDef[];
  auxiliaryFiles: Record<string, string>;
}

function buildEc2AppVariables(
  enabled: Set<string>,
  networkMode: ModuleNetworkMode
): ModuleVariableDef[] {
  const vars: ModuleVariableDef[] = [
    {
      name: 'environment',
      type: 'string',
      description: 'Target deployment environment (dev, staging, prod)',
      required: true,
    },
  ];
  if (enabled.has('key_pair')) {
    vars.push({
      name: 'public_key',
      type: 'string',
      description: 'SSH public key material (e.g. ssh-ed25519 AAAA...). Never supply a private key.',
      required: true,
      sensitive: false,
    });
  }
  if (networkMode === 'existing_vpc') {
    if (enabled.has('security_group')) {
      vars.push({
        name: 'vpc_id',
        type: 'string',
        description: 'Existing VPC ID where the security group and EC2 resources are deployed',
        required: true,
      });
    }
    vars.push({
      name: 'subnet_id',
      type: 'string',
      description: 'Target subnet ID inside the existing VPC',
      required: true,
    });
  }
  vars.push(
    {
      name: 'ec2_ami_id',
      type: 'string',
      description: 'Valid regional AWS AMI ID for EC2 instances (no hardcoded fake IDs)',
      required: true,
    },
    {
      name: 'ec2_instance_type',
      type: 'string',
      description: 'EC2 instance type sizing',
      required: false,
      defaultValue: 't3.micro',
    },
    {
      name: 'instance_count',
      type: 'number',
      description: 'Number of EC2 instances to provision',
      required: false,
      defaultValue: 1,
    }
  );
  if (enabled.has('ssh_ingress')) {
    vars.push({
      name: 'ssh_allowed_cidrs',
      type: 'string',
      description: 'Explicit IPv4 CIDR permitted for SSH (port 22), e.g. 203.0.113.10/32. Avoid 0.0.0.0/0.',
      required: true,
    });
  }
  if (enabled.has('http_ingress')) {
    vars.push({
      name: 'http_allowed_cidrs',
      type: 'string',
      description: 'IPv4 CIDR permitted for HTTP (port 80)',
      required: false,
      defaultValue: '0.0.0.0/0',
    });
  }
  vars.push(
    {
      name: 'root_volume_size',
      type: 'number',
      description: 'Root EBS volume size in GiB',
      required: false,
      defaultValue: 20,
    },
    {
      name: 'root_volume_type',
      type: 'string',
      description: 'Root EBS volume type (gp3, gp2, io2)',
      required: false,
      defaultValue: 'gp3',
    }
  );
  return vars;
}

function buildEc2AppResources(
  enabled: Set<string>,
  networkMode: ModuleNetworkMode
): ModuleResourceSpec[] {
  const resources: ModuleResourceSpec[] = [];
  const vpcRef = networkMode === 'default_vpc' ? 'data.aws_vpc.default.id' : 'var.vpc_id';
  const subnetRef =
    networkMode === 'default_vpc' ? 'data.aws_subnets.default.ids[0]' : 'var.subnet_id';

  if (networkMode === 'default_vpc') {
    resources.push(
      {
        id: 'comp-ec2-data-vpc',
        resourceType: 'aws_vpc',
        logicalName: 'default',
        displayName: 'Default VPC Lookup',
        fileGroup: 'main.tf',
        isDataSource: true,
        componentId: 'ec2-app',
        config: { default: true },
      },
      {
        id: 'comp-ec2-data-subnets',
        resourceType: 'aws_subnets',
        logicalName: 'default',
        displayName: 'Default Subnets Lookup',
        fileGroup: 'main.tf',
        isDataSource: true,
        componentId: 'ec2-app',
        config: { vpc_id: 'data.aws_vpc.default.id' },
      }
    );
  }

  if (enabled.has('key_pair')) {
    resources.push({
      id: 'comp-ec2-key-pair',
      resourceType: 'aws_key_pair',
      logicalName: 'my_key',
      displayName: 'EC2 Key Pair',
      fileGroup: 'key_pair.tf',
      componentId: 'ec2-app',
      config: {
        key_name: '${var.environment}-infra-app-key',
        public_key: 'var.public_key',
        tags: {
          Environment: 'var.environment',
          ManagedBy: 'TerraformVisualStudio',
        },
      },
    });
  }

  if (enabled.has('security_group')) {
    resources.push({
      id: 'comp-ec2-sg',
      resourceType: 'aws_security_group',
      logicalName: 'my_sg',
      displayName: 'App Security Group',
      fileGroup: 'security_group.tf',
      componentId: 'ec2-app',
      config: {
        name: '${var.environment}-app-sg',
        description: 'Security group for EC2 application component',
        vpc_id: vpcRef,
        tags: {
          Name: '${var.environment}-app-sg',
          Environment: 'var.environment',
          ManagedBy: 'TerraformVisualStudio',
        },
      },
    });

    if (enabled.has('ssh_ingress')) {
      resources.push({
        id: 'comp-ec2-sg-ssh',
        resourceType: 'aws_vpc_security_group_ingress_rule',
        logicalName: 'ssh',
        displayName: 'SSH Ingress (22)',
        fileGroup: 'security_group.tf',
        componentId: 'ec2-app',
        config: {
          security_group_id: 'aws_security_group.my_sg.id',
          description: 'Allow SSH only from explicitly approved CIDR',
          ip_protocol: 'tcp',
          from_port: 22,
          to_port: 22,
          cidr_ipv4: 'var.ssh_allowed_cidrs',
          tags: { Environment: 'var.environment' },
        },
      });
    }

    if (enabled.has('http_ingress')) {
      resources.push({
        id: 'comp-ec2-sg-http',
        resourceType: 'aws_vpc_security_group_ingress_rule',
        logicalName: 'http',
        displayName: 'HTTP Ingress (80)',
        fileGroup: 'security_group.tf',
        componentId: 'ec2-app',
        config: {
          security_group_id: 'aws_security_group.my_sg.id',
          description: 'Allow inbound HTTP web traffic',
          ip_protocol: 'tcp',
          from_port: 80,
          to_port: 80,
          cidr_ipv4: 'var.http_allowed_cidrs',
          tags: { Environment: 'var.environment' },
        },
      });
    }

    if (enabled.has('egress_all')) {
      resources.push({
        id: 'comp-ec2-sg-egress',
        resourceType: 'aws_vpc_security_group_egress_rule',
        logicalName: 'all',
        displayName: 'Egress All',
        fileGroup: 'security_group.tf',
        componentId: 'ec2-app',
        config: {
          security_group_id: 'aws_security_group.my_sg.id',
          description: 'Allow outbound traffic for updates and AWS APIs',
          ip_protocol: '-1',
          cidr_ipv4: '0.0.0.0/0',
          tags: { Environment: 'var.environment' },
        },
      });
    }
  }

  resources.push({
    id: 'comp-ec2-instance',
    resourceType: 'aws_instance',
    logicalName: 'my_instance',
    displayName: 'EC2 App Instance',
    fileGroup: 'ec2.tf',
    componentId: 'ec2-app',
    config: {
      count: 'var.instance_count',
      ami: 'var.ec2_ami_id',
      instance_type: 'var.ec2_instance_type',
      key_name: enabled.has('key_pair') ? 'aws_key_pair.my_key.key_name' : '',
      subnet_id: subnetRef,
      vpc_security_group_ids: enabled.has('security_group')
        ? ['aws_security_group.my_sg.id']
        : [],
      user_data: enabled.has('user_data_script')
        ? 'file("${path.module}/install-nginx.sh")'
        : '',
      root_volume_size: 'var.root_volume_size',
      root_volume_type: 'var.root_volume_type',
      root_encrypted: true,
      monitoring: true,
      tags: {
        Name: '${var.environment}-app',
        Environment: 'var.environment',
        ManagedBy: 'TerraformVisualStudio',
      },
    },
  });

  return resources;
}

function buildEc2AppOutputs(enabled: Set<string>): ModuleOutputDef[] {
  const outputs: ModuleOutputDef[] = [
    {
      name: 'instance_ids',
      type: 'list(string)',
      description: 'IDs of the provisioned EC2 application instances',
      valueExpr: 'aws_instance.my_instance[*].id',
    },
    {
      name: 'private_ips',
      type: 'list(string)',
      description: 'Private IP addresses of the EC2 instances',
      valueExpr: 'aws_instance.my_instance[*].private_ip',
    },
  ];
  if (enabled.has('security_group')) {
    outputs.push({
      name: 'security_group_id',
      type: 'string',
      description: 'Security group ID attached to the EC2 instances',
      valueExpr: 'aws_security_group.my_sg.id',
    });
  }
  if (enabled.has('key_pair')) {
    outputs.push({
      name: 'key_pair_name',
      type: 'string',
      description: 'Registered AWS EC2 key pair name',
      valueExpr: 'aws_key_pair.my_key.key_name',
    });
  }
  return outputs;
}

export function buildComponentFromTemplate(
  templateId: ComponentTemplateDef['id'],
  options: BuildComponentOptions = {}
): BuiltComponentModule {
  const tpl = COMPONENT_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) {
    throw new Error(`Unknown component template "${templateId}"`);
  }
  const networkMode: ModuleNetworkMode = options.networkMode ?? 'existing_vpc';
  const enabled = new Set(
    options.enabledResourceIds ??
      tpl.resources.filter((r) => r.defaultEnabled).map((r) => r.id)
  );
  for (const r of tpl.resources) {
    if (r.required) enabled.add(r.id);
  }

  if (templateId === 'ec2-app') {
    const auxiliaryFiles: Record<string, string> = {};
    if (enabled.has('user_data_script')) {
      auxiliaryFiles['install-nginx.sh'] = DEFAULT_INSTALL_NGINX_SH;
    }
    return {
      templateId,
      slug: sanitizeTerraformId(options.slug ?? tpl.slug, tpl.slug).replace(/_/g, '-'),
      name: options.name ?? tpl.name,
      category: tpl.category,
      description: tpl.description,
      networkMode,
      resources: buildEc2AppResources(enabled, networkMode),
      variables: buildEc2AppVariables(enabled, networkMode),
      outputs: buildEc2AppOutputs(enabled),
      auxiliaryFiles,
    };
  }

  if (templateId === 'vpc-network') {
    const resources: ModuleResourceSpec[] = [
      {
        id: 'comp-vpc-main',
        resourceType: 'aws_vpc',
        logicalName: 'main',
        displayName: 'Primary VPC',
        fileGroup: 'vpc.tf',
        componentId: 'vpc-network',
        config: {
          cidr_block: 'var.vpc_cidr',
          instance_tenancy: 'default',
          enable_dns_support: true,
          enable_dns_hostnames: true,
          tags: { Name: '${var.environment}-vpc', Environment: 'var.environment' },
        },
      },
    ];
    if (enabled.has('public_subnet')) {
      resources.push({
        id: 'comp-vpc-pub-subnet',
        resourceType: 'aws_subnet',
        logicalName: 'public_a',
        displayName: 'Public Subnet A',
        fileGroup: 'subnets.tf',
        componentId: 'vpc-network',
        config: {
          vpc_id: 'aws_vpc.main.id',
          cidr_block: 'var.public_subnet_cidr',
          availability_zone: 'var.availability_zone',
          map_public_ip_on_launch: true,
          tags: { Name: '${var.environment}-public-a', Environment: 'var.environment' },
        },
      });
    }
    if (enabled.has('private_subnet')) {
      resources.push({
        id: 'comp-vpc-priv-subnet',
        resourceType: 'aws_subnet',
        logicalName: 'private_a',
        displayName: 'Private Subnet A',
        fileGroup: 'subnets.tf',
        componentId: 'vpc-network',
        config: {
          vpc_id: 'aws_vpc.main.id',
          cidr_block: 'var.private_subnet_cidr',
          availability_zone: 'var.availability_zone',
          map_public_ip_on_launch: false,
          tags: { Name: '${var.environment}-private-a', Environment: 'var.environment' },
        },
      });
    }
    if (enabled.has('igw')) {
      resources.push({
        id: 'comp-vpc-igw',
        resourceType: 'aws_internet_gateway',
        logicalName: 'main',
        displayName: 'Internet Gateway',
        fileGroup: 'routing.tf',
        componentId: 'vpc-network',
        config: {
          vpc_id: 'aws_vpc.main.id',
          tags: { Name: '${var.environment}-igw', Environment: 'var.environment' },
        },
      });
    }
    if (enabled.has('public_rt')) {
      resources.push({
        id: 'comp-vpc-rt',
        resourceType: 'aws_route_table',
        logicalName: 'public',
        displayName: 'Public Route Table',
        fileGroup: 'routing.tf',
        componentId: 'vpc-network',
        config: {
          vpc_id: 'aws_vpc.main.id',
          default_route_cidr: '0.0.0.0/0',
          gateway_ref: enabled.has('igw') ? 'aws_internet_gateway.main.id' : '',
          tags: { Name: '${var.environment}-public-rt', Environment: 'var.environment' },
        },
      });
      if (enabled.has('public_subnet')) {
        resources.push({
          id: 'comp-vpc-rt-assoc',
          resourceType: 'aws_route_table_association',
          logicalName: 'public_a',
          displayName: 'Public RT Association',
          fileGroup: 'routing.tf',
          componentId: 'vpc-network',
          config: {
            subnet_id: 'aws_subnet.public_a.id',
            route_table_id: 'aws_route_table.public.id',
          },
        });
      }
    }
    return {
      templateId,
      slug: sanitizeTerraformId(options.slug ?? tpl.slug, tpl.slug).replace(/_/g, '-'),
      name: options.name ?? tpl.name,
      category: tpl.category,
      description: tpl.description,
      networkMode: 'existing_vpc',
      resources,
      variables: [
        { name: 'environment', type: 'string', description: 'Environment name', required: true },
        { name: 'vpc_cidr', type: 'string', description: 'VPC IPv4 CIDR block', required: false, defaultValue: '10.0.0.0/16' },
        { name: 'public_subnet_cidr', type: 'string', description: 'Public subnet CIDR block', required: false, defaultValue: '10.0.1.0/24' },
        { name: 'private_subnet_cidr', type: 'string', description: 'Private subnet CIDR block', required: false, defaultValue: '10.0.10.0/24' },
        { name: 'availability_zone', type: 'string', description: 'Primary availability zone', required: false, defaultValue: 'us-east-1a' },
      ],
      outputs: [
        { name: 'vpc_id', type: 'string', description: 'ID of the VPC', valueExpr: 'aws_vpc.main.id' },
        {
          name: 'public_subnet_ids',
          type: 'list(string)',
          description: 'List of public subnet IDs',
          valueExpr: enabled.has('public_subnet') ? '[aws_subnet.public_a.id]' : '[]',
        },
        {
          name: 'private_subnet_ids',
          type: 'list(string)',
          description: 'List of private subnet IDs',
          valueExpr: enabled.has('private_subnet') ? '[aws_subnet.private_a.id]' : '[]',
        },
      ],
      auxiliaryFiles: {},
    };
  }

  if (templateId === 'rds-db') {
    const resources: ModuleResourceSpec[] = [];
    if (enabled.has('db_sg')) {
      resources.push({
        id: 'comp-rds-sg',
        resourceType: 'aws_security_group',
        logicalName: 'db_sg',
        displayName: 'DB Security Group',
        fileGroup: 'security_group.tf',
        componentId: 'rds-db',
        config: {
          name: '${var.environment}-rds-sg',
          description: 'Restrict PostgreSQL access to application CIDR',
          vpc_id: 'var.vpc_id',
          tags: { Environment: 'var.environment' },
        },
      });
    }
    resources.push(
      {
        id: 'comp-rds-subnet-group',
        resourceType: 'aws_db_subnet_group',
        logicalName: 'db_subnets',
        displayName: 'DB Subnet Group',
        fileGroup: 'subnet_group.tf',
        componentId: 'rds-db',
        config: {
          name: '${var.environment}-db-subnets',
          description: 'Private subnets for RDS database',
          subnet_ids: 'var.private_subnet_ids',
          tags: { Environment: 'var.environment' },
        },
      },
      {
        id: 'comp-rds-instance',
        resourceType: 'aws_db_instance',
        logicalName: 'primary',
        displayName: 'RDS Database',
        fileGroup: 'rds.tf',
        componentId: 'rds-db',
        config: {
          identifier: '${var.environment}-app-db',
          engine: 'postgres',
          engine_version: '16.3',
          instance_class: 'var.db_instance_class',
          allocated_storage: 50,
          db_name: 'var.db_name',
          username: 'var.db_username',
          subnet_ids: 'var.private_subnet_ids',
          vpc_security_group_ids: enabled.has('db_sg') ? ['aws_security_group.db_sg.id'] : [],
          multi_az: false,
          storage_encrypted: true,
          publicly_accessible: false,
          skip_final_snapshot: false,
          tags: { Name: '${var.environment}-db', Environment: 'var.environment' },
        },
      }
    );
    return {
      templateId,
      slug: sanitizeTerraformId(options.slug ?? tpl.slug, tpl.slug).replace(/_/g, '-'),
      name: options.name ?? tpl.name,
      category: tpl.category,
      description: tpl.description,
      networkMode: 'existing_vpc',
      resources,
      variables: [
        { name: 'environment', type: 'string', description: 'Environment name', required: true },
        { name: 'vpc_id', type: 'string', description: 'VPC ID for the database security group', required: true },
        { name: 'private_subnet_ids', type: 'list(string)', description: 'Private subnet IDs for DB subnet group', required: true },
        { name: 'db_instance_class', type: 'string', description: 'RDS instance class', required: false, defaultValue: 'db.t4g.small' },
        { name: 'db_name', type: 'string', description: 'Initial database name', required: false, defaultValue: 'appdb' },
        { name: 'db_username', type: 'string', description: 'Database master username', required: true },
      ],
      outputs: [
        { name: 'db_endpoint', type: 'string', description: 'RDS connection endpoint', valueExpr: 'aws_db_instance.primary.endpoint' },
        { name: 'db_arn', type: 'string', description: 'RDS instance ARN', valueExpr: 'aws_db_instance.primary.arn' },
      ],
      auxiliaryFiles: {},
    };
  }

  // s3-storage
  const s3Resources: ModuleResourceSpec[] = [
    {
      id: 'comp-s3-bucket',
      resourceType: 'aws_s3_bucket',
      logicalName: 'this',
      displayName: 'S3 Bucket',
      fileGroup: 's3.tf',
      componentId: 's3-storage',
      config: {
        bucket: 'var.bucket_name',
        force_destroy: false,
        tags: { Environment: 'var.environment', ManagedBy: 'TerraformVisualStudio' },
      },
    },
  ];
  if (enabled.has('versioning')) {
    s3Resources.push({
      id: 'comp-s3-versioning',
      resourceType: 'aws_s3_bucket_versioning',
      logicalName: 'this',
      displayName: 'Bucket Versioning',
      fileGroup: 's3.tf',
      componentId: 's3-storage',
      config: { bucket: 'aws_s3_bucket.this.id', status: 'Enabled' },
    });
  }
  if (enabled.has('encryption')) {
    s3Resources.push({
      id: 'comp-s3-encryption',
      resourceType: 'aws_s3_bucket_server_side_encryption_configuration',
      logicalName: 'this',
      displayName: 'Bucket Encryption',
      fileGroup: 's3.tf',
      componentId: 's3-storage',
      config: { bucket: 'aws_s3_bucket.this.id', sse_algorithm: 'aws:kms' },
    });
  }
  if (enabled.has('public_access_block')) {
    s3Resources.push({
      id: 'comp-s3-pab',
      resourceType: 'aws_s3_bucket_public_access_block',
      logicalName: 'this',
      displayName: 'Public Access Block',
      fileGroup: 's3.tf',
      componentId: 's3-storage',
      config: {
        bucket: 'aws_s3_bucket.this.id',
        block_public_acls: true,
        block_public_policy: true,
        ignore_public_acls: true,
        restrict_public_buckets: true,
      },
    });
  }
  return {
    templateId,
    slug: sanitizeTerraformId(options.slug ?? tpl.slug, tpl.slug).replace(/_/g, '-'),
    name: options.name ?? tpl.name,
    category: tpl.category,
    description: tpl.description,
    networkMode: 'existing_vpc',
    resources: s3Resources,
    variables: [
      { name: 'environment', type: 'string', description: 'Environment name', required: true },
      { name: 'bucket_name', type: 'string', description: 'Globally unique S3 bucket name', required: true },
    ],
    outputs: [
      { name: 'bucket_id', type: 'string', description: 'S3 bucket ID', valueExpr: 'aws_s3_bucket.this.id' },
      { name: 'bucket_arn', type: 'string', description: 'S3 bucket ARN', valueExpr: 'aws_s3_bucket.this.arn' },
    ],
    auxiliaryFiles: {},
  };
}

/**
 * Switch an EC2 component module between existing_vpc (var.vpc_id / var.subnet_id)
 * and default_vpc (explicit data.aws_vpc.default + data.aws_subnets.default lookups).
 */
export function applyComponentNetworkMode(
  mod: TerraformModule,
  mode: ModuleNetworkMode
): Pick<TerraformModule, 'networkMode' | 'resources' | 'variables'> {
  const withoutData = mod.resources.filter((r) => !r.isDataSource);
  const vpcRef = mode === 'default_vpc' ? 'data.aws_vpc.default.id' : 'var.vpc_id';
  const subnetRef =
    mode === 'default_vpc' ? 'data.aws_subnets.default.ids[0]' : 'var.subnet_id';

  const updatedResources = withoutData.map((res) => {
    if (res.resourceType === 'aws_security_group') {
      const currVpc = String(res.config.vpc_id ?? '');
      if (currVpc === 'var.vpc_id' || currVpc === 'data.aws_vpc.default.id' || currVpc === '') {
        return { ...res, config: { ...res.config, vpc_id: vpcRef } };
      }
    }
    if (res.resourceType === 'aws_instance') {
      const currSubnet = String(res.config.subnet_id ?? '');
      if (
        currSubnet === 'var.subnet_id' ||
        currSubnet === 'data.aws_subnets.default.ids[0]' ||
        currSubnet === ''
      ) {
        return { ...res, config: { ...res.config, subnet_id: subnetRef } };
      }
    }
    return res;
  });

  if (mode === 'default_vpc') {
    updatedResources.unshift(
      {
        id: `${mod.id}-data-vpc`,
        resourceType: 'aws_vpc',
        logicalName: 'default',
        displayName: 'Default VPC Lookup',
        fileGroup: 'main.tf',
        isDataSource: true,
        componentId: mod.componentTemplateId ?? 'ec2-app',
        config: { default: true },
      },
      {
        id: `${mod.id}-data-subnets`,
        resourceType: 'aws_subnets',
        logicalName: 'default',
        displayName: 'Default Subnets Lookup',
        fileGroup: 'main.tf',
        isDataSource: true,
        componentId: mod.componentTemplateId ?? 'ec2-app',
        config: { vpc_id: 'data.aws_vpc.default.id' },
      }
    );
  }

  let nextVars = [...mod.variables];
  if (mode === 'default_vpc') {
    nextVars = nextVars.filter((v) => v.name !== 'vpc_id' && v.name !== 'subnet_id');
  } else {
    if (!nextVars.some((v) => v.name === 'vpc_id')) {
      nextVars.push({
        name: 'vpc_id',
        type: 'string',
        description: 'Existing VPC ID where security groups and compute are deployed',
        required: true,
      });
    }
    if (!nextVars.some((v) => v.name === 'subnet_id')) {
      nextVars.push({
        name: 'subnet_id',
        type: 'string',
        description: 'Target subnet ID inside the existing VPC',
        required: true,
      });
    }
  }

  return {
    networkMode: mode,
    resources: updatedResources,
    variables: nextVars,
  };
}

/**
 * Scan resource configs for referenced `var.<name>` identifiers and ensure
 * variables.tf contains matching definitions (preserving existing metadata).
 */
export function syncModuleVariablesFromResources(mod: TerraformModule): ModuleVariableDef[] {
  const existing = new Map(mod.variables.map((v) => [v.name, v]));
  const found = new Set<string>();
  const varRegex = /\bvar\.([a-z][a-z0-9_]*)\b/g;

  const visit = (val: unknown) => {
    if (typeof val === 'string') {
      let m: RegExpExecArray | null;
      while ((m = varRegex.exec(val)) !== null) {
        found.add(m[1]);
      }
    } else if (Array.isArray(val)) {
      val.forEach(visit);
    } else if (val && typeof val === 'object') {
      Object.values(val as Record<string, unknown>).forEach(visit);
    }
  };

  for (const r of mod.resources) {
    visit(r.config);
  }

  const next = [...mod.variables];
  for (const name of found) {
    if (!existing.has(name)) {
      const inferredType =
        name.endsWith('_ids') || name.endsWith('_cidrs_list')
          ? 'list(string)'
          : name.includes('count') || name.includes('size') || name.includes('port')
            ? 'number'
            : 'string';
      next.push({
        name,
        type: inferredType,
        description: `Auto-detected input variable referenced by module resources (${name})`,
        required: true,
      });
    }
  }
  return next;
}

/**
 * Ensure standard outputs exist for key resources present in the module.
 */
export function syncModuleOutputsFromResources(mod: TerraformModule): ModuleOutputDef[] {
  const next = [...mod.outputs];
  const hasOutput = (name: string) => next.some((o) => o.name === name);

  for (const r of mod.resources) {
    if (r.isDataSource) continue;
    const logical = sanitizeTerraformId(r.logicalName, 'this');
    if (r.resourceType === 'aws_instance') {
      const hasCount =
        r.config.count !== undefined && r.config.count !== '' && Number(r.config.count) !== 1;
      const refPrefix = hasCount
        ? `aws_instance.${logical}[*]`
        : `aws_instance.${logical}`;
      if (!hasOutput('instance_ids') && !hasOutput('instance_id')) {
        next.push({
          name: hasCount ? 'instance_ids' : 'instance_id',
          type: hasCount ? 'list(string)' : 'string',
          description: 'Provisioned EC2 instance ID(s)',
          valueExpr: `${refPrefix}.id`,
        });
      }
      if (!hasOutput('private_ips') && !hasOutput('private_ip')) {
        next.push({
          name: hasCount ? 'private_ips' : 'private_ip',
          type: hasCount ? 'list(string)' : 'string',
          description: 'Private IP address(es) of EC2 instance(s)',
          valueExpr: `${refPrefix}.private_ip`,
        });
      }
    }
    if (r.resourceType === 'aws_security_group' && !hasOutput('security_group_id')) {
      next.push({
        name: 'security_group_id',
        type: 'string',
        description: 'Security group ID',
        valueExpr: `aws_security_group.${logical}.id`,
      });
    }
    if (r.resourceType === 'aws_key_pair' && !hasOutput('key_pair_name')) {
      next.push({
        name: 'key_pair_name',
        type: 'string',
        description: 'AWS EC2 Key Pair name',
        valueExpr: `aws_key_pair.${logical}.key_name`,
      });
    }
  }
  return next;
}

export interface SearchCatalogResult {
  templates: ComponentTemplateDef[];
  resources: IndividualResourceCatalogItem[];
  savedModules: TerraformModule[];
}

export function searchCatalogAndTemplates(
  query: string,
  existingModules: TerraformModule[]
): SearchCatalogResult {
  const q = query.trim().toLowerCase();
  const activeModules = existingModules.filter((m) => !m.archived);
  if (!q) {
    return {
      templates: COMPONENT_TEMPLATES,
      resources: INDIVIDUAL_RESOURCE_ITEMS,
      savedModules: activeModules,
    };
  }
  return {
    templates: COMPONENT_TEMPLATES.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.keywords.some((k) => k.includes(q))
    ),
    resources: INDIVIDUAL_RESOURCE_ITEMS.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.resourceType.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.keywords.some((k) => k.includes(q))
    ),
    savedModules: activeModules.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.slug.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
    ),
  };
}

export function getSuggestedEnvCallName(env: Environment, mod: TerraformModule): string {
  const prefix =
    env.tier === 'production'
      ? 'prod'
      : env.tier === 'staging'
        ? 'staging'
        : env.tier === 'dev'
          ? 'dev'
          : sanitizeTerraformId(env.slug, 'env');
  const existingCalls = new Set((env.moduleInstances ?? []).map((i) => i.callName));
  const baseName =
    mod.slug === 'ec2-app'
      ? `${prefix}_infra_app`
      : sanitizeTerraformId(`${prefix}_${mod.slug.replace(/-/g, '_')}`, 'app');
  if (!existingCalls.has(baseName)) return baseName;
  let counter = 2;
  while (existingCalls.has(`${baseName}_${counter}`)) {
    counter += 1;
  }
  return `${baseName}_${counter}`;
}
