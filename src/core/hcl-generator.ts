import { sanitizeTerraformId } from './aws-catalog';
import { validateInfrastructureGraph } from './graph-validation';
import type {
  CanvasNode,
  Environment,
  GeneratedHclFile,
  HclGenerationResult,
  Project,
  ResourceNodeData,
} from './types';

function formatTagsBlock(
  nameValue: string | undefined,
  tags: unknown,
  indent = '  '
): string {
  const entries: Array<[string, string]> = [];
  if (nameValue) {
    entries.push(['Name', `${'${local.name_prefix}'}-${nameValue}`]);
  }
  if (tags && typeof tags === 'object' && !Array.isArray(tags)) {
    for (const [k, v] of Object.entries(tags as Record<string, unknown>)) {
      if (k && k !== 'Name') {
        entries.push([k, String(v ?? '')]);
      }
    }
  }
  if (entries.length === 0) {
    return `${indent}tags = local.common_tags`;
  }
  const lines = entries.map(
    ([k, v]) => `${indent}  ${JSON.stringify(k)} = ${JSON.stringify(v)}`
  );
  return `${indent}tags = merge(local.common_tags, {\n${lines.join('\n')}\n${indent}})`;
}

function getResourceNodes(nodes: CanvasNode[]): Array<CanvasNode & { data: ResourceNodeData }> {
  return nodes.filter(
    (n): n is CanvasNode & { data: ResourceNodeData } => n.data?.kind === 'resource'
  );
}

function resolveRef(
  refValue: unknown,
  expectedTypes: string[],
  byLogicalName: Map<string, CanvasNode & { data: ResourceNodeData }>,
  fallbackAttr = 'id'
): string | null {
  const key = String(refValue ?? '').trim();
  if (!key) return null;
  const target = byLogicalName.get(key);
  if (target && expectedTypes.includes(target.data.resourceType)) {
    return `${target.data.resourceType}.${sanitizeTerraformId(target.data.logicalName)}.${fallbackAttr}`;
  }
  return null;
}

export function generateTerraformProject(
  project: Project,
  environment: Environment
): HclGenerationResult {
  const resourceNodes = getResourceNodes(environment.nodes);
  const depEdges = environment.edges.filter(
    (e) => e.data?.semantics === 'terraform_depends_on'
  );
  const archEdges = environment.edges.filter(
    (e) => e.data?.semantics !== 'terraform_depends_on'
  );

  const byId = new Map<string, CanvasNode & { data: ResourceNodeData }>();
  const byLogicalName = new Map<string, CanvasNode & { data: ResourceNodeData }>();
  for (const node of resourceNodes) {
    byId.set(node.id, node);
    byLogicalName.set(node.data.logicalName, node);
  }

  const issues = validateInfrastructureGraph(environment.nodes, environment.edges);

  const hasRds = resourceNodes.some((n) => n.data.resourceType === 'aws_db_instance');

  // 1. versions.tf
  const backendBlock =
    environment.stateBackendType === 's3'
      ? `\n  backend "s3" {\n    bucket         = ${JSON.stringify(
          environment.stateBucketHint || `${project.slug}-tfstate-${environment.slug}`
        )}\n    key            = "${project.slug}/${environment.slug}/terraform.tfstate"\n    region         = ${JSON.stringify(
          environment.region
        )}\n    encrypt        = true\n    use_lockfile   = true\n  }\n`
      : `\n  # Phase 1 Local Preview Backend — configure remote S3/Azure/GCS backend in State Management\n  backend "local" {\n    path = "environments/${environment.slug}/terraform.tfstate"\n  }\n`;

  const versionsTf = `terraform {
  required_version = ">= ${environment.terraformVersion}"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }${backendBlock}}
`;

  // 2. providers.tf
  const secondaryProviderBlock = environment.secondaryRegion
    ? `
provider "aws" {
  alias  = "secondary"
  region = var.secondary_aws_region

  default_tags {
    tags = local.common_tags
  }
}
`
    : '';

  const providersTf = `provider "aws" {
  region = var.aws_region

  default_tags {
    tags = local.common_tags
  }
}
${secondaryProviderBlock}`;

  // 3. variables.tf
  const dbPasswordVar = hasRds
    ? `
variable "db_master_password" {
  description = "Master password for RDS instances (injected via TF_VAR_db_master_password or Secrets Manager)"
  type        = string
  sensitive   = true
}
`
    : '';

  const secondaryRegionVar = environment.secondaryRegion
    ? `
variable "secondary_aws_region" {
  description = "Secondary AWS region for multi-region provider alias"
  type        = string
  default     = ${JSON.stringify(environment.secondaryRegion)}
}
`
    : '';

  const variablesTf = `variable "project_name" {
  description = "Human-readable project slug used for resource naming and tagging"
  type        = string
  default     = ${JSON.stringify(project.slug)}
}

variable "environment" {
  description = "Target deployment environment (e.g. production, staging, dev)"
  type        = string
  default     = ${JSON.stringify(environment.slug)}
}

variable "aws_region" {
  description = "Primary AWS deployment region"
  type        = string
  default     = ${JSON.stringify(environment.region)}
}
${secondaryRegionVar}${dbPasswordVar}`;

  // 4. locals.tf
  const localsTf = `locals {
  name_prefix = "\${var.project_name}-\${var.environment}"

  common_tags = {
    Project     = var.project_name
    Environment = var.environment
    ManagedBy   = "TerraformVisualStudio"
  }
}
`;

  // 5. main.tf (ordered deterministically by architectural layer)
  const typeOrder: Record<string, number> = {
    aws_vpc: 1,
    aws_internet_gateway: 2,
    aws_subnet: 3,
    aws_nat_gateway: 4,
    aws_route_table: 5,
    aws_security_group: 6,
    aws_iam_role: 7,
    aws_s3_bucket: 8,
    aws_lb: 9,
    aws_instance: 10,
    aws_db_instance: 11,
  };

  const sortedNodes = [...resourceNodes].sort((a, b) => {
    const orderDiff =
      (typeOrder[a.data.resourceType] ?? 99) - (typeOrder[b.data.resourceType] ?? 99);
    if (orderDiff !== 0) return orderDiff;
    return a.data.logicalName.localeCompare(b.data.logicalName);
  });

  const blocks: string[] = [];

  for (const node of sortedNodes) {
    const id = sanitizeTerraformId(node.data.logicalName, 'resource');
    const cfg = node.data.config;

    // Explicit depends_on ONLY from terraform_depends_on edges pointing into or out of this node
    // Convention: edge source -> target with semantics 'terraform_depends_on' means `target` depends on `source`,
    // matching architectural flow (prerequisite -> dependent). Let's make it explicit in UI too!
    const explicitDeps = depEdges
      .filter((e) => e.target === node.id)
      .map((e) => byId.get(e.source))
      .filter((src): src is CanvasNode & { data: ResourceNodeData } => Boolean(src))
      .map((src) => `${src.data.resourceType}.${sanitizeTerraformId(src.data.logicalName)}`);

    const dependsOnLine =
      explicitDeps.length > 0
        ? `\n  depends_on = [\n${explicitDeps.map((d) => `    ${d}`).join(',\n')}\n  ]\n`
        : '';

    switch (node.data.resourceType) {
      case 'aws_vpc': {
        blocks.push(`resource "aws_vpc" "${id}" {
  cidr_block           = ${JSON.stringify(String(cfg.cidr_block ?? '10.0.0.0/16'))}
  instance_tenancy     = ${JSON.stringify(String(cfg.instance_tenancy ?? 'default'))}
  enable_dns_support   = ${Boolean(cfg.enable_dns_support ?? true)}
  enable_dns_hostnames = ${Boolean(cfg.enable_dns_hostnames ?? true)}

${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      case 'aws_subnet': {
        const vpcExpr =
          resolveRef(cfg.vpc_ref, ['aws_vpc'], byLogicalName) ??
          'aws_vpc.UNASSIGNED_VPC.id';
        blocks.push(`resource "aws_subnet" "${id}" {
  vpc_id                  = ${vpcExpr}
  cidr_block              = ${JSON.stringify(String(cfg.cidr_block ?? '10.0.1.0/24'))}
  availability_zone       = ${JSON.stringify(String(cfg.availability_zone ?? `${environment.region}a`))}
  map_public_ip_on_launch = ${Boolean(cfg.map_public_ip_on_launch ?? false)}

${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      case 'aws_internet_gateway': {
        const vpcExpr =
          resolveRef(cfg.vpc_ref, ['aws_vpc'], byLogicalName) ??
          'aws_vpc.UNASSIGNED_VPC.id';
        blocks.push(`resource "aws_internet_gateway" "${id}" {
  vpc_id = ${vpcExpr}

${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      case 'aws_nat_gateway': {
        const subnetExpr =
          resolveRef(cfg.subnet_ref, ['aws_subnet'], byLogicalName) ??
          'aws_subnet.UNASSIGNED_SUBNET.id';
        const allocateEip = Boolean(cfg.allocate_eip ?? true);
        if (allocateEip) {
          blocks.push(`resource "aws_eip" "${id}_eip" {
  domain = "vpc"

${formatTagsBlock(`${String(cfg.name || id)}-eip`, cfg.tags)}
}`);
        }
        blocks.push(`resource "aws_nat_gateway" "${id}" {
  ${allocateEip ? `allocation_id     = aws_eip.${id}_eip.id\n  ` : ''}connectivity_type = ${JSON.stringify(String(cfg.connectivity_type ?? 'public'))}
  subnet_id         = ${subnetExpr}

${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      case 'aws_route_table': {
        const vpcExpr =
          resolveRef(cfg.vpc_ref, ['aws_vpc'], byLogicalName) ??
          'aws_vpc.UNASSIGNED_VPC.id';
        const gwNode = byLogicalName.get(String(cfg.gateway_ref ?? ''));
        const routeTargetLine =
          gwNode?.data.resourceType === 'aws_nat_gateway'
            ? `nat_gateway_id = aws_nat_gateway.${sanitizeTerraformId(gwNode.data.logicalName)}.id`
            : gwNode?.data.resourceType === 'aws_internet_gateway'
              ? `gateway_id     = aws_internet_gateway.${sanitizeTerraformId(gwNode.data.logicalName)}.id`
              : null;

        const routeBlock = routeTargetLine
          ? `\n  route {\n    cidr_block     = ${JSON.stringify(
              String(cfg.default_route_cidr ?? '0.0.0.0/0')
            )}\n    ${routeTargetLine}\n  }\n`
          : '';

        blocks.push(`resource "aws_route_table" "${id}" {
  vpc_id = ${vpcExpr}
${routeBlock}
${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);

        const assocSubnet = resolveRef(cfg.subnet_ref, ['aws_subnet'], byLogicalName);
        if (assocSubnet) {
          blocks.push(`resource "aws_route_table_association" "${id}_assoc" {
  subnet_id      = ${assocSubnet}
  route_table_id = aws_route_table.${id}.id
}`);
        }
        break;
      }

      case 'aws_security_group': {
        const vpcExpr =
          resolveRef(cfg.vpc_ref, ['aws_vpc'], byLogicalName) ??
          'aws_vpc.UNASSIGNED_VPC.id';
        const port = Number(cfg.ingress_port ?? 443);
        const proto = String(cfg.ingress_protocol ?? 'tcp');
        const cidr = String(cfg.ingress_cidr ?? '10.0.0.0/16');
        const egressBlock =
          cfg.egress_all !== false
            ? `\n  egress {\n    description = "Allow outbound egress"\n    from_port   = 0\n    to_port     = 0\n    protocol    = "-1"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n`
            : '';

        blocks.push(`resource "aws_security_group" "${id}" {
  name        = "\${local.name_prefix}-${String(cfg.name || id)}"
  description = ${JSON.stringify(String(cfg.description ?? 'Managed by Terraform Visual Studio'))}
  vpc_id      = ${vpcExpr}

  ingress {
    description = "Primary application ingress"
    from_port   = ${port}
    to_port     = ${port}
    protocol    = ${JSON.stringify(proto)}
    cidr_blocks = [${JSON.stringify(cidr)}]
  }
${egressBlock}
${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      case 'aws_iam_role': {
        const trusted = String(cfg.trusted_service ?? 'ec2.amazonaws.com');
        blocks.push(`resource "aws_iam_role" "${id}" {
  name                 = "\${local.name_prefix}-${String(cfg.name || id)}"
  max_session_duration = ${Number(cfg.max_session_duration ?? 3600)}

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = ${JSON.stringify(trusted)}
        }
      }
    ]
  })

${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);

        if (cfg.managed_policy_arn) {
          blocks.push(`resource "aws_iam_role_policy_attachment" "${id}_policy" {
  role       = aws_iam_role.${id}.name
  policy_arn = ${JSON.stringify(String(cfg.managed_policy_arn))}
}`);
        }
        if (cfg.create_instance_profile) {
          blocks.push(`resource "aws_iam_instance_profile" "${id}_profile" {
  name = "\${local.name_prefix}-${String(cfg.name || id)}-profile"
  role = aws_iam_role.${id}.name
}`);
        }
        break;
      }

      case 'aws_s3_bucket': {
        const bucketName = String(cfg.bucket_name || `${project.slug}-${id}`);
        blocks.push(`resource "aws_s3_bucket" "${id}" {
  bucket        = "\${local.name_prefix}-${bucketName}"
  force_destroy = ${Boolean(cfg.force_destroy ?? false)}

${formatTagsBlock(bucketName, cfg.tags)}${dependsOnLine}}`);

        if (cfg.versioning_enabled !== false) {
          blocks.push(`resource "aws_s3_bucket_versioning" "${id}_versioning" {
  bucket = aws_s3_bucket.${id}.id
  versioning_configuration {
    status = "Enabled"
  }
}`);
        }

        blocks.push(`resource "aws_s3_bucket_server_side_encryption_configuration" "${id}_sse" {
  bucket = aws_s3_bucket.${id}.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = ${JSON.stringify(String(cfg.sse_algorithm ?? 'AES256'))}
    }
  }
}`);

        if (cfg.block_public_access !== false) {
          blocks.push(`resource "aws_s3_bucket_public_access_block" "${id}_pab" {
  bucket = aws_s3_bucket.${id}.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}`);
        }
        break;
      }

      case 'aws_instance': {
        const subnetExpr =
          resolveRef(cfg.subnet_ref, ['aws_subnet'], byLogicalName) ??
          'aws_subnet.UNASSIGNED_SUBNET.id';
        const sgExpr = resolveRef(
          cfg.security_group_refs,
          ['aws_security_group'],
          byLogicalName
        );
        const roleNode = byLogicalName.get(String(cfg.iam_instance_profile_ref ?? ''));
        const profileLine =
          roleNode && roleNode.data.resourceType === 'aws_iam_role'
            ? `\n  iam_instance_profile   = aws_iam_instance_profile.${sanitizeTerraformId(
                roleNode.data.logicalName
              )}_profile.name`
            : '';
        const keyLine = cfg.key_name
          ? `\n  key_name               = ${JSON.stringify(String(cfg.key_name))}`
          : '';

        blocks.push(`resource "aws_instance" "${id}" {
  ami                    = ${JSON.stringify(String(cfg.ami ?? 'ami-0c55b159cbfafe1f0'))}
  instance_type          = ${JSON.stringify(String(cfg.instance_type ?? 't3.medium'))}
  subnet_id              = ${subnetExpr}
  vpc_security_group_ids = ${sgExpr ? `[${sgExpr}]` : '[]'}
  monitoring             = ${Boolean(cfg.monitoring ?? true)}${profileLine}${keyLine}

  root_block_device {
    volume_size = ${Number(cfg.root_volume_size ?? 30)}
    volume_type = ${JSON.stringify(String(cfg.root_volume_type ?? 'gp3'))}
    encrypted   = ${Boolean(cfg.root_encrypted ?? true)}
  }

${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      case 'aws_lb': {
        const subnetExpr =
          resolveRef(cfg.subnet_refs, ['aws_subnet'], byLogicalName) ??
          'aws_subnet.UNASSIGNED_SUBNET.id';
        const sgExpr = resolveRef(
          cfg.security_group_refs,
          ['aws_security_group'],
          byLogicalName
        );
        const lbType = String(cfg.load_balancer_type ?? 'application');
        const sgLine =
          lbType === 'application'
            ? `\n  security_groups            = ${sgExpr ? `[${sgExpr}]` : '[]'}`
            : '';

        blocks.push(`resource "aws_lb" "${id}" {
  name                       = "\${local.name_prefix}-${String(cfg.name || id)}"
  internal                   = ${Boolean(cfg.internal ?? false)}
  load_balancer_type         = ${JSON.stringify(lbType)}
  subnets                    = [${subnetExpr}]${sgLine}
  enable_deletion_protection = ${Boolean(cfg.enable_deletion_protection ?? true)}

${formatTagsBlock(String(cfg.name || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      case 'aws_db_instance': {
        const subnetExpr =
          resolveRef(cfg.subnet_refs, ['aws_subnet'], byLogicalName) ??
          'aws_subnet.UNASSIGNED_SUBNET.id';
        const sgExpr = resolveRef(
          cfg.security_group_refs,
          ['aws_security_group'],
          byLogicalName
        );

        blocks.push(`resource "aws_db_subnet_group" "${id}_subnets" {
  name       = "\${local.name_prefix}-${String(cfg.identifier || id)}-subnets"
  subnet_ids = [${subnetExpr}]

${formatTagsBlock(`${String(cfg.identifier || id)}-subnets`, cfg.tags)}
}`);

        blocks.push(`resource "aws_db_instance" "${id}" {
  identifier             = "\${local.name_prefix}-${String(cfg.identifier || id)}"
  engine                 = ${JSON.stringify(String(cfg.engine ?? 'postgres'))}
  engine_version         = ${JSON.stringify(String(cfg.engine_version ?? '16.3'))}
  instance_class         = ${JSON.stringify(String(cfg.instance_class ?? 'db.t4g.medium'))}
  allocated_storage      = ${Number(cfg.allocated_storage ?? 100)}
  db_name                = ${JSON.stringify(String(cfg.db_name ?? 'appdb'))}
  username               = ${JSON.stringify(String(cfg.username ?? 'tfadmin'))}
  password               = var.db_master_password
  db_subnet_group_name   = aws_db_subnet_group.${id}_subnets.name
  vpc_security_group_ids = ${sgExpr ? `[${sgExpr}]` : '[]'}
  multi_az               = ${Boolean(cfg.multi_az ?? true)}
  storage_encrypted      = ${Boolean(cfg.storage_encrypted ?? true)}
  publicly_accessible    = ${Boolean(cfg.publicly_accessible ?? false)}
  skip_final_snapshot    = ${Boolean(cfg.skip_final_snapshot ?? false)}

${formatTagsBlock(String(cfg.identifier || id), cfg.tags)}${dependsOnLine}}`);
        break;
      }

      default: {
        blocks.push(
          `# Planned adapter resource: ${node.data.resourceType}.${id}\n# Implement provider adapter in src/core/hcl-generator.ts`
        );
      }
    }
  }

  const moduleCallBlocks = (environment.moduleInstances ?? []).map((inst) => {
    const callId = sanitizeTerraformId(inst.callName, 'module');
    const lines = [
      `module "${callId}" {`,
      `  source = "../modules/${inst.moduleSlug}" # v${inst.moduleVersion}`,
    ];
    for (const [key, conn] of Object.entries(inst.inputConnections ?? {})) {
      if (conn.expression) {
        lines.push(`  ${key} = ${conn.expression}`);
      }
    }
    for (const [key, val] of Object.entries(inst.inputValues ?? {})) {
      if (!inst.inputConnections?.[key] && val !== undefined && val !== '') {
        lines.push(`  ${key} = ${JSON.stringify(val)}`);
      }
    }
    lines.push('}');
    return lines.join('\n');
  });

  const combinedBlocks = [...blocks, ...moduleCallBlocks];
  const mainTf =
    combinedBlocks.length > 0
      ? combinedBlocks.join('\n\n') + '\n'
      : `# No cloud resources placed on canvas yet.\n# Drag AWS resources from the Resource Library into the Visual Designer.\n`;

  // 6. outputs.tf
  const outputBlocks: string[] = [];
  for (const node of sortedNodes) {
    const id = sanitizeTerraformId(node.data.logicalName, 'resource');
    if (node.data.resourceType === 'aws_vpc') {
      outputBlocks.push(`output "${id}_id" {
  description = "VPC ID for ${node.data.displayName}"
  value       = aws_vpc.${id}.id
}`);
    } else if (node.data.resourceType === 'aws_subnet') {
      outputBlocks.push(`output "${id}_id" {
  description = "Subnet ID for ${node.data.displayName}"
  value       = aws_subnet.${id}.id
}`);
    } else if (node.data.resourceType === 'aws_instance') {
      outputBlocks.push(`output "${id}_id" {
  description = "EC2 Instance ID for ${node.data.displayName}"
  value       = aws_instance.${id}.id
}`);
    } else if (node.data.resourceType === 'aws_lb') {
      outputBlocks.push(`output "${id}_dns_name" {
  description = "Load Balancer DNS name for ${node.data.displayName}"
  value       = aws_lb.${id}.dns_name
}`);
    } else if (node.data.resourceType === 'aws_s3_bucket') {
      outputBlocks.push(`output "${id}_arn" {
  description = "S3 Bucket ARN for ${node.data.displayName}"
  value       = aws_s3_bucket.${id}.arn
}`);
    } else if (node.data.resourceType === 'aws_db_instance') {
      outputBlocks.push(`output "${id}_endpoint" {
  description = "RDS endpoint for ${node.data.displayName}"
  value       = aws_db_instance.${id}.endpoint
  sensitive   = true
}`);
    }
  }

  const outputsTf =
    outputBlocks.length > 0
      ? outputBlocks.join('\n\n') + '\n'
      : `# Outputs will appear automatically as VPC, Subnet, EC2, ALB, S3, or RDS nodes are added.\n`;

  // 7. environments/<env>.tfvars
  const tfvars = `# Environment variables for ${project.name} (${environment.name})
project_name = ${JSON.stringify(project.slug)}
environment  = ${JSON.stringify(environment.slug)}
aws_region   = ${JSON.stringify(environment.region)}
`;

  const files: GeneratedHclFile[] = [
    {
      path: 'terraform/main.tf',
      content: mainTf,
      description: 'Primary AWS infrastructure resource definitions and explicit dependencies',
    },
    {
      path: 'terraform/versions.tf',
      content: versionsTf,
      description: 'Terraform CLI version constraints, provider locks, and state backend',
    },
    {
      path: 'terraform/providers.tf',
      content: providersTf,
      description: 'AWS provider configuration, default tags, and regional aliases',
    },
    {
      path: 'terraform/variables.tf',
      content: variablesTf,
      description: 'Input variable declarations and sensitive credential placeholders',
    },
    {
      path: 'terraform/locals.tf',
      content: localsTf,
      description: 'Computed naming prefixes and standardized governance tags',
    },
    {
      path: 'terraform/outputs.tf',
      content: outputsTf,
      description: 'Exported resource IDs, endpoints, and ARNs',
    },
    {
      path: `terraform/environments/${environment.slug}.tfvars`,
      content: tfvars,
      description: `Environment variable values for ${environment.name}`,
    },
  ];

  return {
    files,
    issues,
    resourceCount: resourceNodes.length,
    dependencyEdgeCount: depEdges.length,
    architecturalEdgeCount: archEdges.length,
  };
}
