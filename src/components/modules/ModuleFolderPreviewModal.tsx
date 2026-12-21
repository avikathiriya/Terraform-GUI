import React, { useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileCode2,
  FolderOpen,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { generateModuleFiles, validateModuleDefinition } from '../../core/module-hcl';
import type { TerraformModule } from '../../core/types';

interface ModuleFolderPreviewModalProps {
  mod: TerraformModule;
  activeEnvSlug?: string;
  onClose: () => void;
  onUseInEnvironment: () => void;
}

export function ModuleFolderPreviewModal({
  mod,
  activeEnvSlug,
  onClose,
  onUseInEnvironment,
}: ModuleFolderPreviewModalProps) {
  const files = useMemo(() => {
    const generated = generateModuleFiles(mod);
    return generated.map((f) => ({
      ...f,
      content: mod.manualHclOverrides?.[f.path] ?? f.content,
      isManual: typeof mod.manualHclOverrides?.[f.path] === 'string',
    }));
  }, [mod]);

  const issues = useMemo(() => validateModuleDefinition(mod), [mod]);
  const [selectedPath, setSelectedPath] = useState(files[0]?.path ?? '');
  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  // Security & readiness checks
  const checks = useMemo(() => {
    const hasPrivateKey = mod.resources.some((r) => {
      const pk = String(r.config.public_key ?? '');
      return /BEGIN\s+(RSA|OPENSSH|DSA|EC|ENCRYPTED)?\s*PRIVATE KEY/i.test(pk);
    });
    const hasFakeAmi = mod.resources.some((r) => {
      if (r.resourceType !== 'aws_instance') return false;
      const ami = String(r.config.ami ?? '');
      return /^ami-[0-9a-f]{8,}$/i.test(ami.trim());
    });
    const hasOpenSsh = issues.some((i) => i.message.toLowerCase().includes('0.0.0.0/0'));
    const hasErrors = issues.some((i) => i.severity === 'error');
    const usesDefaultVpc = mod.networkMode === 'default_vpc';
    return {
      hasPrivateKey,
      hasFakeAmi,
      hasOpenSsh,
      hasErrors,
      usesDefaultVpc,
    };
  }, [mod, issues]);

  const handleDownloadFolderZip = async () => {
    const zip = new JSZip();
    for (const f of files) {
      zip.file(f.path, f.content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `module-${mod.slug}-v${mod.currentVersion}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Generated module folder modules/${mod.slug}/`}
      data-testid="module-folder-preview-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
              <FolderOpen className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Generated Module Folder:{' '}
                <code className="font-mono text-indigo-400">modules/{mod.slug}/</code>
              </h2>
              <p className="text-[11px] text-slate-400">
                {files.length} files · {mod.resources.length} resource/data blocks · v{mod.currentVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close folder preview"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Security & Readiness Bar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-950/70 px-5 py-2.5 text-[11px]">
          <span
            className={`flex items-center gap-1.5 ${
              checks.hasPrivateKey ? 'text-red-400' : 'text-emerald-400'
            }`}
          >
            {checks.hasPrivateKey ? (
              <ShieldAlert className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span>{checks.hasPrivateKey ? 'Private key detected' : 'No private keys embedded'}</span>
          </span>
          <span
            className={`flex items-center gap-1.5 ${
              checks.hasFakeAmi ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {checks.hasFakeAmi ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>{checks.hasFakeAmi ? 'Literal AMI ID set' : 'AMI parameterized (var.ec2_ami_id)'}</span>
          </span>
          <span
            className={`flex items-center gap-1.5 ${
              checks.hasOpenSsh ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {checks.hasOpenSsh ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>
              {checks.hasOpenSsh
                ? 'Warning: SSH open to 0.0.0.0/0'
                : 'SSH CIDR parameterized / restricted'}
            </span>
          </span>
          {checks.usesDefaultVpc && (
            <span className="flex items-center gap-1.5 text-sky-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Uses data.aws_vpc.default lookup</span>
            </span>
          )}
        </div>

        {/* File Tree + Code Preview */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="w-72 shrink-0 overflow-y-auto border-r border-slate-800 bg-slate-950/60 p-3">
            <div
              title={`terraform-project/modules/${mod.slug}/`}
              className="mb-2 truncate px-1.5 font-mono text-[11px] font-semibold text-slate-300"
            >
              modules/{mod.slug}/
            </div>
            <ul className="space-y-0.5">
              {files.map((f) => {
                const fileName = f.path.replace(`modules/${mod.slug}/`, '');
                const selected = f.path === activeFile?.path;
                return (
                  <li key={f.path}>
                    <button
                      type="button"
                      data-testid={`folder-preview-file-${fileName}`}
                      onClick={() => setSelectedPath(f.path)}
                      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-mono text-[11px] ${
                        selected
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
                        <span className="truncate">{fileName}</span>
                      </span>
                      {f.isManual && (
                        <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">
                          edited
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-slate-950">
            {activeFile && (
              <>
                <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2 text-[11px]">
                  <span className="font-mono font-semibold text-slate-200">
                    terraform-project/{activeFile.path}
                  </span>
                  <span className="text-slate-400">{activeFile.description}</span>
                </div>
                <pre
                  data-testid="folder-preview-content"
                  className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200"
                >
                  {activeFile.content}
                </pre>
              </>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900 px-5 py-3">
          <div className="text-[11px] text-slate-400">
            {checks.hasErrors
              ? `${issues.filter((i) => i.severity === 'error').length} validation error(s) detected — review before applying in Terraform CLI.`
              : 'Module structure ready to export or reference from DEV, STAGING, and PRODUCTION.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadFolderZip()}
              className="flex h-8 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-100 hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Folder ZIP</span>
            </button>
            <button
              type="button"
              data-testid="folder-preview-use-in-env-btn"
              onClick={onUseInEnvironment}
              className="flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              <span>Use in {activeEnvSlug ? activeEnvSlug.toUpperCase() : 'Environments'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
