import { sanitizeTerraformId } from './aws-catalog';
import {
  renderModuleResourceHcl,
  validateModuleResource,
} from './module-resource-schema';
import type {
  Environment,
  GeneratedHclFile,
  ModuleOutputDef,
  ModuleVariableDef,
  ModuleVariableType,
  Project,
  TerraformModule,
} from './types';

function formatHclValue(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    if (
      val.startsWith('${') &&
      val.endsWith('}') &&
      !val.slice(2, -1).includes('${')
    ) {
      // Allow pure interpolation expression
      return JSON.stringify(val);
    }
    if (/^(var|local|module|aws_)[a-zA-Z0-9_.\[\]]+$/.test(val.trim())) {
      return val.trim();
    }
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    const items = val.map((item) => formatHclValue(item));
    return `[${items.join(', ')}]`;
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    const lines = entries.map(([k, v]) => `    ${JSON.stringify(k)} = ${formatHclValue(v)}`);
    return `{\n${lines.join('\n')}\n  }`;
  }
  return JSON.stringify(String(val));
}

function normalizeHclType(rawType: string): ModuleVariableType | string {
  const cleaned = rawType.replace(/\s+/g, '').toLowerCase();
  if (cleaned === 'string' || cleaned === 'number' || cleaned === 'bool') return cleaned;
  if (cleaned === 'list(string)') return 'list(string)';
  if (cleaned === 'map(string)') return 'map(string)';
  if (cleaned.startsWith('object(') || cleaned === 'object') return 'object';
  return rawType.trim() || 'string';
}

function parseHclDefaultLiteral(raw: string, varType: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null') return undefined;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      return inner.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    }
  }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const obj: Record<string, string> = {};
    const lines = trimmed
      .slice(1, -1)
      .split(/\n|;/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const eq = line.indexOf('=');
      if (eq > 0) {
        const k = line.slice(0, eq).trim().replace(/^"|"$/g, '');
        const v = line.slice(eq + 1).trim().replace(/^"|"$/g, '');
        if (k) obj[k] = v;
      }
    }
    return obj;
  }
  if (varType === 'bool') return trimmed === 'true';
  return trimmed;
}

/**
 * Extract balanced top-level blocks such as `variable "foo" { ... }` or `output "bar" { ... }`.
 */
function extractTopLevelBlocks(
  hcl: string,
  keyword: 'variable' | 'output'
): Array<{ name: string; body: string }> {
  const results: Array<{ name: string; body: string }> = [];
  const regex = new RegExp(`${keyword}\\s+"([^"]+)"\\s*\\{`, 'g');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(hcl)) !== null) {
    const name = match[1];
    const startIdx = match.index + match[0].length;
    let depth = 1;
    let inString = false;
    let escape = false;
    let idx = startIdx;

    while (idx < hcl.length && depth > 0) {
      const ch = hcl[idx];
      if (escape) {
        escape = false;
      } else if (ch === '\\' && inString) {
        escape = true;
      } else if (ch === '"') {
        inString = !inString;
      } else if (!inString) {
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
      }
      idx += 1;
    }

    if (depth === 0) {
      results.push({
        name,
        body: hcl.slice(startIdx, idx - 1),
      });
      regex.lastIndex = idx;
    }
  }

  return results;
}

function readMultilineAttribute(body: string, attrName: string): string | null {
  const attrRegex = new RegExp(`(?:^|\\n)\\s*${attrName}\\s*=\\s*`, 'm');
  const m = attrRegex.exec(body);
  if (!m) return null;
  let idx = m.index + m[0].length;
  const firstChar = body[idx];

  if (firstChar === '[' || firstChar === '{') {
    const closeChar = firstChar === '[' ? ']' : '}';
    let depth = 0;
    let inStr = false;
    let esc = false;
    const start = idx;
    while (idx < body.length) {
      const ch = body[idx];
      if (esc) esc = false;
      else if (ch === '\\' && inStr) esc = true;
      else if (ch === '"') inStr = !inStr;
      else if (!inStr) {
        if (ch === firstChar) depth += 1;
        else if (ch === closeChar) {
          depth -= 1;
          if (depth === 0) {
            return body.slice(start, idx + 1);
          }
        }
      }
      idx += 1;
    }
    return body.slice(start).trim();
  }

  // Handle object(...) or list(...)
  if (body.slice(idx).startsWith('object(') || body.slice(idx).startsWith('list(') || body.slice(idx).startsWith('map(')) {
    let depth = 0;
    const start = idx;
    while (idx < body.length) {
      const ch = body[idx];
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          return body.slice(start, idx + 1);
        }
      }
      idx += 1;
    }
  }

  const lineEnd = body.indexOf('\n', idx);
  return (lineEnd === -1 ? body.slice(idx) : body.slice(idx, lineEnd)).trim();
}

export function parseVariablesTf(variablesTf: string): ModuleVariableDef[] {
  const blocks = extractTopLevelBlocks(variablesTf, 'variable');
  return blocks.map(({ name, body }) => {
    const rawType = readMultilineAttribute(body, 'type') ?? 'string';
    const type = normalizeHclType(rawType);
    const descRaw = readMultilineAttribute(body, 'description');
    const description = descRaw ? descRaw.replace(/^"|"$/g, '') : '';
    const defaultRaw = readMultilineAttribute(body, 'default');
    const sensitiveRaw = readMultilineAttribute(body, 'sensitive');
    const hasDefault = defaultRaw !== null;

    const regexMatch = body.match(/regex\(\s*"([^"]+)"/);
    const errorMsgMatch = body.match(/error_message\s*=\s*"([^"]+)"/);

    return {
      name,
      type,
      description,
      required: !hasDefault,
      defaultValue: hasDefault ? parseHclDefaultLiteral(defaultRaw, String(type)) : undefined,
      sensitive: sensitiveRaw === 'true',
      validationRegex: regexMatch ? regexMatch[1].replace(/\\\\/g, '\\') : undefined,
      validationMessage: errorMsgMatch ? errorMsgMatch[1] : undefined,
    };
  });
}

export function parseOutputsTf(outputsTf: string): ModuleOutputDef[] {
  const blocks = extractTopLevelBlocks(outputsTf, 'output');
  return blocks.map(({ name, body }) => {
    const descRaw = readMultilineAttribute(body, 'description');
    const valueRaw = readMultilineAttribute(body, 'value') ?? '';
    const sensitiveRaw = readMultilineAttribute(body, 'sensitive');
    const typeRaw = readMultilineAttribute(body, 'type');

    let inferredType: ModuleVariableType = 'string';
    if (typeRaw) {
      inferredType = normalizeHclType(typeRaw) as ModuleVariableType;
    } else if (valueRaw.includes('[*]') || valueRaw.includes('subnet_ids')) {
      inferredType = 'list(string)';
    } else if (valueRaw.endsWith('.port')) {
      inferredType = 'number';
    }

    return {
      name,
      type: inferredType,
      description: descRaw ? descRaw.replace(/^"|"$/g, '') : '',
      valueExpr: valueRaw,
      sensitive: sensitiveRaw === 'true',
    };
  });
}

export function generateModuleVariablesTf(variables: ModuleVariableDef[]): string {
  if (variables.length === 0) {
    return '# No input variables defined for this module.\n';
  }
  return (
    variables
      .map((v) => {
        const lines: string[] = [`variable "${sanitizeTerraformId(v.name, 'input')}" {`];
        if (v.description) {
          lines.push(`  description = ${JSON.stringify(v.description)}`);
        }
        lines.push(`  type        = ${v.type === 'object' ? 'map(any)' : v.type || 'string'}`);
        if (!v.required && v.defaultValue !== undefined) {
          lines.push(`  default     = ${formatHclValue(v.defaultValue)}`);
        }
        if (v.sensitive) {
          lines.push('  sensitive   = true');
        }
        if (v.validationRegex) {
          const escaped = v.validationRegex.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          lines.push('');
          lines.push('  validation {');
          lines.push(`    condition     = can(regex("${escaped}", var.${sanitizeTerraformId(v.name, 'input')}))`);
          lines.push(
            `    error_message = ${JSON.stringify(
              v.validationMessage || `Value for ${v.name} failed validation.`
            )}`
          );
          lines.push('  }');
        }
        lines.push('}');
        return lines.join('\n');
      })
      .join('\n\n') + '\n'
  );
}

export function generateModuleOutputsTf(outputs: ModuleOutputDef[]): string {
  if (outputs.length === 0) {
    return '# No outputs defined for this module.\n';
  }
  return (
    outputs
      .map((o) => {
        const lines: string[] = [`output "${sanitizeTerraformId(o.name, 'output')}" {`];
        if (o.description) {
          lines.push(`  description = ${JSON.stringify(o.description)}`);
        }
        lines.push(`  value       = ${o.valueExpr || '""'}`);
        if (o.sensitive) {
          lines.push('  sensitive   = true');
        }
        lines.push('}');
        return lines.join('\n');
      })
      .join('\n\n') + '\n'
  );
}

export function generateModuleFiles(mod: TerraformModule): GeneratedHclFile[] {
  const basePath = `modules/${mod.slug}`;
  const hasSplitFiles =
    mod.resources.some((r) => Boolean(r.fileGroup && r.fileGroup.trim() !== '')) ||
    Boolean(mod.auxiliaryFiles && Object.keys(mod.auxiliaryFiles).length > 0);

  const variablesTf = generateModuleVariablesTf(mod.variables);
  const outputsTf = generateModuleOutputsTf(mod.outputs);

  const versionsTf = `terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}
`;

  const varRows =
    mod.variables.length > 0
      ? mod.variables
          .map(
            (v) =>
              `| \`${v.name}\` | \`${v.type}\` | ${v.required ? 'Yes' : 'No'} | ${v.description || '-'} |`
          )
          .join('\n')
      : '| _none_ | - | - | - |';

  const outRows =
    mod.outputs.length > 0
      ? mod.outputs
          .map((o) => `| \`${o.name}\` | \`${o.type}\` | ${o.description || '-'} |`)
          .join('\n')
      : '| _none_ | - | - |';

  const readmeMd = `# ${mod.name} (\`${mod.slug}\`)

Version: \`${mod.currentVersion}\`  
Provider: \`${mod.provider.toUpperCase()}\`

${mod.description}

## Inputs

| Name | Type | Required | Description |
| --- | --- | --- | --- |
${varRows}

## Outputs

| Name | Type | Description |
| --- | --- | --- |
${outRows}
`;

  // Preserve exact legacy 5-file output for classic modules without fileGroup/auxiliaryFiles
  if (!hasSplitFiles) {
    const resourceBlocks =
      mod.resources.length > 0
        ? mod.resources.map((res) => renderModuleResourceHcl(res)).join('\n\n') + '\n'
        : `# Add AWS infrastructure resources in the Module Visual Designer for ${mod.name}.\n`;

    return [
      {
        path: `${basePath}/main.tf`,
        content: resourceBlocks,
        description: `Resource definitions for module "${mod.slug}"`,
      },
      {
        path: `${basePath}/variables.tf`,
        content: variablesTf,
        description: `Typed input variable definitions for module "${mod.slug}"`,
      },
      {
        path: `${basePath}/outputs.tf`,
        content: outputsTf,
        description: `Exported Terraform outputs for module "${mod.slug}"`,
      },
      {
        path: `${basePath}/versions.tf`,
        content: versionsTf,
        description: `Terraform CLI and AWS provider constraints`,
      },
      {
        path: `${basePath}/README.md`,
        content: readmeMd,
        description: `Generated module documentation`,
      },
    ];
  }

  // Component / split-file mode (e.g. modules/ec2-app/{main.tf,key_pair.tf,security_group.tf,ec2.tf,variables.tf,outputs.tf,versions.tf,install-nginx.sh,README.md})
  const grouped = new Map<string, string[]>();
  const orderedFileGroups: string[] = [];

  for (const res of mod.resources) {
    const groupFile =
      res.fileGroup && res.fileGroup.trim() !== '' ? res.fileGroup.trim() : 'main.tf';
    if (!grouped.has(groupFile)) {
      grouped.set(groupFile, []);
      orderedFileGroups.push(groupFile);
    }
    grouped.get(groupFile)!.push(renderModuleResourceHcl(res));
  }

  const files: GeneratedHclFile[] = [];

  // Always emit main.tf so root module overview exists even when resources live in key_pair.tf / security_group.tf / ec2.tf
  if (grouped.has('main.tf')) {
    files.push({
      path: `${basePath}/main.tf`,
      content: grouped.get('main.tf')!.join('\n\n') + '\n',
      description: `Primary data sources and resources for module "${mod.slug}"`,
    });
  } else {
    const memberFiles = orderedFileGroups.join(', ');
    const networkNote =
      mod.networkMode === 'default_vpc'
        ? '# Network mode: Default VPC (explicit data source lookups enabled).\n'
        : '# Network mode: Existing VPC (requires var.vpc_id and var.subnet_id).\n';
    files.push({
      path: `${basePath}/main.tf`,
      content: `# Component Module: ${mod.name} (${mod.slug})\n# Resources organized in: ${memberFiles || 'none'}\n${networkNote}`,
      description: `Module overview for "${mod.slug}"`,
    });
  }

  for (const groupFile of orderedFileGroups) {
    if (groupFile === 'main.tf') continue;
    files.push({
      path: `${basePath}/${groupFile}`,
      content: grouped.get(groupFile)!.join('\n\n') + '\n',
      description: `Grouped resources in ${groupFile} for module "${mod.slug}"`,
    });
  }

  files.push(
    {
      path: `${basePath}/variables.tf`,
      content: variablesTf,
      description: `Typed input variable definitions for module "${mod.slug}"`,
    },
    {
      path: `${basePath}/outputs.tf`,
      content: outputsTf,
      description: `Exported Terraform outputs for module "${mod.slug}"`,
    },
    {
      path: `${basePath}/versions.tf`,
      content: versionsTf,
      description: `Terraform CLI and AWS provider constraints`,
    }
  );

  for (const [fileName, content] of Object.entries(mod.auxiliaryFiles ?? {})) {
    const safeName = fileName.replace(/^\/+/, '');
    if (!safeName) continue;
    files.push({
      path: `${basePath}/${safeName}`,
      content: content.endsWith('\n') ? content : `${content}\n`,
      description: `Bundled module asset "${safeName}"`,
    });
  }

  files.push({
    path: `${basePath}/README.md`,
    content: readmeMd,
    description: `Generated module documentation`,
  });

  return files;
}

export interface ModuleValidationIssue {
  severity: 'error' | 'warning';
  scope: 'module' | 'instance';
  targetId: string;
  message: string;
  field?: string;
}

export function validateModuleDefinition(mod: TerraformModule): ModuleValidationIssue[] {
  const issues: ModuleValidationIssue[] = [];
  if (!mod.name.trim()) {
    issues.push({
      severity: 'error',
      scope: 'module',
      targetId: mod.id,
      field: 'name',
      message: 'Module display name is required.',
    });
  }
  if (!/^[a-z0-9][a-z0-9-_]*$/.test(mod.slug)) {
    issues.push({
      severity: 'error',
      scope: 'module',
      targetId: mod.id,
      field: 'slug',
      message: 'Module slug must use lowercase letters, numbers, hyphens, or underscores.',
    });
  }
  if (mod.resources.length === 0) {
    issues.push({
      severity: 'warning',
      scope: 'module',
      targetId: mod.id,
      message: 'Module currently has 0 resources defined.',
    });
  }
  const seenVars = new Set<string>();
  for (const v of mod.variables) {
    if (!v.name.trim()) {
      issues.push({
        severity: 'error',
        scope: 'module',
        targetId: mod.id,
        message: 'Every variable must have a valid identifier.',
      });
      continue;
    }
    if (seenVars.has(v.name)) {
      issues.push({
        severity: 'error',
        scope: 'module',
        targetId: mod.id,
        message: `Duplicate variable name "${v.name}".`,
      });
    }
    seenVars.add(v.name);
  }
  for (const res of mod.resources) {
    const resVal = validateModuleResource(res, mod);
    for (const msg of resVal.summaryErrors) {
      issues.push({
        severity: 'error',
        scope: 'module',
        targetId: res.id,
        message: msg,
      });
    }
    for (const msg of resVal.summaryWarnings) {
      issues.push({
        severity: 'warning',
        scope: 'module',
        targetId: res.id,
        message: msg,
      });
    }
  }
  return issues;
}

export function areModuleTypesCompatible(sourceType: string, targetType: string): boolean {
  const s = normalizeHclType(sourceType);
  const t = normalizeHclType(targetType);
  if (s === t) return true;
  // Extracting element from list(string) (e.g. module.network.private_subnet_ids[0]) yields string
  if (s === 'list(string)' && t === 'string') return true;
  if (s === 'string' && t === 'list(string)') return true;
  return false;
}

export function validateEnvironmentModules(
  env: Environment,
  modules: TerraformModule[]
): ModuleValidationIssue[] {
  const issues: ModuleValidationIssue[] = [];
  const modById = new Map(modules.map((m) => [m.id, m]));
  const callNames = new Set<string>();

  for (const inst of env.moduleInstances ?? []) {
    if (callNames.has(inst.callName)) {
      issues.push({
        severity: 'error',
        scope: 'instance',
        targetId: inst.id,
        message: `Duplicate module call name "${inst.callName}" in ${env.slug}.`,
      });
    }
    callNames.add(inst.callName);

    const mod = modById.get(inst.moduleId);
    if (!mod) {
      issues.push({
        severity: 'error',
        scope: 'instance',
        targetId: inst.id,
        message: `Module "${inst.moduleSlug}" no longer exists in library.`,
      });
      continue;
    }

    // Parse authoritative variables.tf so form validation matches generated HCL
    const varsTf = generateModuleVariablesTf(mod.variables);
    const parsedVars = parseVariablesTf(varsTf);

    for (const v of parsedVars) {
      const conn = inst.inputConnections?.[v.name];
      const rawVal = inst.inputValues?.[v.name];
      const hasConnection = Boolean(conn && conn.expression);
      const hasValue =
        rawVal !== undefined &&
        rawVal !== null &&
        String(rawVal).trim() !== '' &&
        !(Array.isArray(rawVal) && rawVal.length === 0);

      if (v.required && !hasConnection && !hasValue) {
        issues.push({
          severity: 'error',
          scope: 'instance',
          targetId: inst.id,
          field: v.name,
          message: `Required input "${v.name}" on module "${inst.callName}" has no value or module output binding.`,
        });
      }

      if (hasValue && !hasConnection && v.validationRegex && typeof rawVal === 'string') {
        try {
          const re = new RegExp(v.validationRegex);
          if (!re.test(rawVal)) {
            issues.push({
              severity: 'error',
              scope: 'instance',
              targetId: inst.id,
              field: v.name,
              message: `${inst.callName}.${v.name}: ${v.validationMessage || 'Validation failed'}`,
            });
          }
        } catch {
          // Ignore invalid user-supplied regex syntax
        }
      }

      if (hasConnection && conn) {
        const srcInst = (env.moduleInstances ?? []).find((m) => m.id === conn.sourceInstanceId);
        const srcMod = srcInst ? modById.get(srcInst.moduleId) : undefined;
        const srcOut = srcMod?.outputs.find((o) => o.name === conn.sourceOutputName);
        if (!srcInst || !srcOut) {
          issues.push({
            severity: 'error',
            scope: 'instance',
            targetId: inst.id,
            field: v.name,
            message: `Broken module output reference "${conn.expression}" on ${inst.callName}.${v.name}.`,
          });
        } else if (!areModuleTypesCompatible(srcOut.type, v.type)) {
          issues.push({
            severity: 'warning',
            scope: 'instance',
            targetId: inst.id,
            field: v.name,
            message: `Type mismatch: ${srcInst.callName}.${srcOut.name} (${srcOut.type}) -> ${inst.callName}.${v.name} (${v.type}).`,
          });
        }
      }
    }
  }

  // Cycle detection across moduleInstances
  const adj = new Map<string, string[]>();
  for (const inst of env.moduleInstances ?? []) {
    const deps = new Set<string>(inst.dependsOnCalls ?? []);
    for (const conn of Object.values(inst.inputConnections ?? {})) {
      if (conn.sourceModuleCallName) deps.add(conn.sourceModuleCallName);
    }
    adj.set(inst.callName, Array.from(deps));
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dfs = (node: string): boolean => {
    if (visiting.has(node)) return true;
    if (visited.has(node)) return false;
    visiting.add(node);
    for (const next of adj.get(node) ?? []) {
      if (dfs(next)) return true;
    }
    visiting.delete(node);
    visited.add(node);
    return false;
  };
  for (const callName of adj.keys()) {
    if (dfs(callName)) {
      issues.push({
        severity: 'error',
        scope: 'instance',
        targetId: callName,
        message: `Circular module output dependency detected involving "${callName}".`,
      });
      break;
    }
  }

  return issues;
}

export function generateEnvironmentBackendTf(project: Project, env: Environment): string {
  const bucketName =
    env.stateBucketHint || `${project.slug}-tfstate-${env.slug}`;
  const keyPath = env.stateKeyPrefix || `environments/${env.slug}/terraform.tfstate`;

  const backendBody =
    env.stateBackendType === 's3'
      ? `  backend "s3" {
    bucket       = ${JSON.stringify(bucketName)}
    key          = ${JSON.stringify(keyPath)}
    region       = ${JSON.stringify(env.region)}
    encrypt      = true
    use_lockfile = true
  }`
      : env.stateBackendType === 'azurerm'
        ? `  backend "azurerm" {
    resource_group_name  = "${project.slug}-tfstate-rg"
    storage_account_name = "${project.slug.replace(/-/g, '')}tfstate"
    container_name       = "tfstate"
    key                  = ${JSON.stringify(keyPath)}
  }`
        : env.stateBackendType === 'gcs'
          ? `  backend "gcs" {
    bucket = ${JSON.stringify(bucketName)}
    prefix = "environments/${env.slug}"
  }`
          : `  backend "local" {
    path = ${JSON.stringify(keyPath)}
  }`;

  return `terraform {
  required_version = ">= ${env.terraformVersion || '1.9.8'}"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }

${backendBody}
}
`;
}

export function generateEnvironmentModuleCallsHcl(
  env: Environment,
  modules: TerraformModule[]
): string {
  const instances = env.moduleInstances ?? [];
  if (instances.length === 0) {
    return '# No composed Terraform modules added to this environment yet.\n# Use Module Studio -> Use Module to add reusable modules.\n';
  }
  const modById = new Map(modules.map((m) => [m.id, m]));

  return (
    instances
      .map((inst) => {
        const mod = modById.get(inst.moduleId);
        const callId = sanitizeTerraformId(inst.callName, 'module');
        const slug = mod?.slug ?? inst.moduleSlug;
        const lines: string[] = [
          `module "${callId}" {`,
          `  source = "../../modules/${slug}" # version ${inst.moduleVersion}`,
        ];

        const vars = mod?.variables ?? [];
        for (const v of vars) {
          const conn = inst.inputConnections?.[v.name];
          if (conn && conn.expression) {
            lines.push(`  ${v.name} = ${conn.expression}`);
            continue;
          }
          const rawVal = inst.inputValues?.[v.name];
          if (rawVal !== undefined && rawVal !== '') {
            if (v.sensitive) {
              lines.push(`  ${v.name} = var.${callId}_${v.name}`);
            } else {
              lines.push(`  ${v.name} = ${formatHclValue(rawVal)}`);
            }
          } else if (v.required) {
            lines.push(`  ${v.name} = var.${callId}_${v.name}`);
          }
        }

        if (inst.dependsOnCalls && inst.dependsOnCalls.length > 0) {
          lines.push(
            `  depends_on = [${inst.dependsOnCalls
              .map((d) => `module.${sanitizeTerraformId(d, 'dep')}`)
              .join(', ')}]`
          );
        }

        lines.push('}');
        return lines.join('\n');
      })
      .join('\n\n') + '\n'
  );
}

export function generateEnvironmentFiles(
  project: Project,
  env: Environment,
  modules: TerraformModule[]
): GeneratedHclFile[] {
  const basePath = `environments/${env.slug}`;
  const modById = new Map(modules.map((m) => [m.id, m]));

  const header = `# Environment Root Module: ${env.name} (${env.tier.toUpperCase()})
# Mapped Git Branch: ${env.mappedBranch}
# Isolated State Key: ${env.stateKeyPrefix || `environments/${env.slug}/terraform.tfstate`}

`;

  const providersTf = `provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = ${JSON.stringify(project.slug)}
      Environment = ${JSON.stringify(env.slug)}
      Tier        = ${JSON.stringify(env.tier)}
      ManagedBy   = "TerraformVisualStudio"
    }
  }
}
`;

  const mainTf = header + generateEnvironmentModuleCallsHcl(env, modules);
  const backendTf = generateEnvironmentBackendTf(project, env);

  // Environment variables.tf (includes sensitive or unresolved required module inputs)
  const varLines: string[] = [
    `variable "aws_region" {
  description = "Primary AWS region for ${env.slug}"
  type        = string
  default     = ${JSON.stringify(env.region)}
}`,
    `variable "environment" {
  description = "Environment identifier"
  type        = string
  default     = ${JSON.stringify(env.slug)}
}`,
  ];

  for (const inst of env.moduleInstances ?? []) {
    const mod = modById.get(inst.moduleId);
    const callId = sanitizeTerraformId(inst.callName, 'module');
    for (const v of mod?.variables ?? []) {
      const hasConn = Boolean(inst.inputConnections?.[v.name]?.expression);
      const val = inst.inputValues?.[v.name];
      const needsRootVar =
        v.sensitive || (v.required && !hasConn && (val === undefined || val === ''));
      if (needsRootVar) {
        varLines.push(
          `variable "${callId}_${v.name}" {
  description = ${JSON.stringify(`${v.description} (for module.${callId})`)}
  type        = ${v.type === 'object' ? 'map(any)' : v.type || 'string'}${
            v.sensitive ? '\n  sensitive   = true' : ''
          }
}`
        );
      }
    }
  }
  const variablesTf = varLines.join('\n\n') + '\n';

  // terraform.tfvars
  const tfvarsEntries: string[] = [
    `# Auto-generated variable values for ${env.name}`,
    `aws_region  = ${JSON.stringify(env.region)}`,
    `environment = ${JSON.stringify(env.slug)}`,
  ];
  for (const [k, v] of Object.entries(env.tfvarsValues ?? {})) {
    if (k !== 'aws_region' && k !== 'environment') {
      tfvarsEntries.push(`${k} = ${formatHclValue(v)}`);
    }
  }
  const tfvars = tfvarsEntries.join('\n') + '\n';

  // outputs.tf
  const outputEntries: string[] = [];
  for (const inst of env.moduleInstances ?? []) {
    const mod = modById.get(inst.moduleId);
    const callId = sanitizeTerraformId(inst.callName, 'module');
    for (const o of mod?.outputs ?? []) {
      outputEntries.push(`output "${callId}_${o.name}" {
  description = ${JSON.stringify(`${o.description} (from module.${callId})`)}
  value       = module.${callId}.${o.name}${o.sensitive ? '\n  sensitive   = true' : ''}
}`);
    }
  }
  const outputsTf =
    outputEntries.length > 0
      ? outputEntries.join('\n\n') + '\n'
      : `# Add module instances to expose environment outputs.\n`;

  return [
    {
      path: `${basePath}/main.tf`,
      content: mainTf,
      description: `Module composition calls for ${env.name}`,
    },
    {
      path: `${basePath}/providers.tf`,
      content: providersTf,
      description: `Provider configuration and default tags for ${env.name}`,
    },
    {
      path: `${basePath}/variables.tf`,
      content: variablesTf,
      description: `Environment root input variables for ${env.name}`,
    },
    {
      path: `${basePath}/terraform.tfvars`,
      content: tfvars,
      description: `Environment-specific variable values for ${env.name}`,
    },
    {
      path: `${basePath}/outputs.tf`,
      content: outputsTf,
      description: `Aggregated module outputs for ${env.name}`,
    },
    {
      path: `${basePath}/backend.tf`,
      content: backendTf,
      description: `Isolated Terraform state backend for ${env.name}`,
    },
  ];
}

export function buildProjectExportTree(
  project: Project,
  projectEnvs: Environment[],
  modules: TerraformModule[],
  branchName: string
): GeneratedHclFile[] {
  const files: GeneratedHclFile[] = [];

  for (const mod of modules.filter((m) => !m.archived)) {
    for (const f of generateModuleFiles(mod)) {
      files.push({
        ...f,
        path: `terraform-project/${f.path}`,
      });
    }
  }

  for (const env of projectEnvs) {
    for (const f of generateEnvironmentFiles(project, env, modules)) {
      files.push({
        ...f,
        path: `terraform-project/${f.path}`,
      });
    }
  }

  files.push({
    path: 'terraform-project/README.md',
    description: 'Repository architecture overview',
    content: `# ${project.name} — Terraform Project

- Active Git Branch: \`${branchName}\`
- Reusable Modules: ${modules.filter((m) => !m.archived).map((m) => `\`modules/${m.slug}\``).join(', ')}
- Isolated Environments: ${projectEnvs.map((e) => `\`environments/${e.slug}\` (branch: \`${e.mappedBranch}\`, backend: \`${e.stateBackendType}\`)`).join(', ')}

> Note: Each environment maintains an isolated root module and state key. Always verify branch mapping and run \`terraform plan\` before any apply.
`,
  });

  return files;
}
