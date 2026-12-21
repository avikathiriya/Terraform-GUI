import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  areaName: string;
  children: React.ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error occurred.',
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[Terraform Visual Studio · ${this.props.areaName}]`, error, info.componentStack);
  }

  private handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex flex-1 items-center justify-center bg-slate-950 p-6 text-slate-100"
        >
          <div className="w-full max-w-md rounded-lg border border-red-900/60 bg-slate-900 p-5 shadow-lg">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-red-800/70 bg-red-950/60 text-red-400">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-sm font-semibold text-slate-100">
                  {this.props.areaName} encountered an error
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Your workspace graph and unsaved Terraform HCL edits remain intact in memory. You can recover this view without reloading the page.
                </p>
                {this.state.errorMessage && (
                  <pre className="mt-2.5 max-h-24 overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-red-300">
                    {this.state.errorMessage}
                  </pre>
                )}
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={this.handleRecover}
                    className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Recover {this.props.areaName}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
