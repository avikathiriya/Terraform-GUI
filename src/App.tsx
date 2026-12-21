/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AlertTriangle, X } from 'lucide-react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { VisualDesigner } from './components/designer/VisualDesigner';
import { BranchSwitchModal } from './components/layout/BranchSwitchModal';
import { ProductionBanner } from './components/layout/ProductionBanner';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { ModuleStudioView } from './components/views/ModuleStudioView';
import { OverviewDashboard } from './components/views/OverviewDashboard';
import { ProjectsView } from './components/views/ProjectsView';
import { ResourceLibraryView } from './components/views/ResourceLibraryView';
import { RoadmapModulesView } from './components/views/RoadmapModulesView';
import { SettingsView } from './components/views/SettingsView';
import { TerraformCodeView } from './components/views/TerraformCodeView';
import { useStudioStore } from './store/useStudioStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 30_000,
    },
  },
});

function StudioWorkspace() {
  const activeSection = useStudioStore((s) => s.activeSection);
  const designerFullscreen = useStudioStore((s) => s.designerFullscreen);
  const theme = useStudioStore((s) => s.theme);
  const saveStatus = useStudioStore((s) => s.saveStatus);
  const saveError = useStudioStore((s) => s.saveError);
  const sessionStatus = useStudioStore((s) => s.sessionStatus);
  const setActiveSection = useStudioStore((s) => s.setActiveSection);
  const dismissSessionBanner = useStudioStore((s) => s.dismissSessionBanner);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isDesignerActive = activeSection === 'designer';
  const isFullscreenCanvas = isDesignerActive && designerFullscreen;

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Support ?autostart=1 deep links
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      setActiveSection('designer');
    }
  }, [setActiveSection]);

  // Warn only if closing tab while an unsaved debounced edit is still pending
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveStatus === 'unsaved' || saveStatus === 'error') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [saveStatus]);

  const renderNonDesignerSection = () => {
    switch (activeSection) {
      case 'overview':
        return <OverviewDashboard />;
      case 'projects':
        return <ProjectsView />;
      case 'modules':
        return <ModuleStudioView />;
      case 'library':
        return <ResourceLibraryView />;
      case 'code':
        return <TerraformCodeView />;
      case 'settings':
        return <SettingsView />;
      case 'designer':
        return null;
      default:
        return <RoadmapModulesView section={activeSection} />;
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {!isFullscreenCanvas && (
        <Sidebar
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!isFullscreenCanvas && (
          <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
        )}
        {!isFullscreenCanvas && <ProductionBanner />}

        {sessionStatus.message && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{sessionStatus.message}</span>
            </div>
            <button
              type="button"
              onClick={dismissSessionBanner}
              aria-label="Dismiss session notification"
              className="rounded p-0.5 hover:bg-amber-200/50 dark:hover:bg-amber-900/60"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {saveError && (
          <div
            role="status"
            className="flex items-center gap-2 border-b border-red-300 bg-red-50 px-4 py-1.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{saveError}</span>
          </div>
        )}

        <main className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Keep VisualDesigner persistently mounted so zoom/pan and draft canvas state never reset on workspace toggle */}
          <div
            aria-hidden={!isDesignerActive}
            className={
              isDesignerActive
                ? 'flex min-h-0 min-w-0 flex-1 overflow-hidden'
                : 'hidden'
            }
          >
            <ErrorBoundary areaName="Visual Designer">
              <VisualDesigner />
            </ErrorBoundary>
          </div>

          {!isDesignerActive && (
            <ErrorBoundary areaName="Workspace View">
              <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                {renderNonDesignerSection()}
              </div>
            </ErrorBoundary>
          )}
        </main>
      </div>
      <BranchSwitchModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary areaName="Terraform Visual Studio">
      <QueryClientProvider client={queryClient}>
        <StudioWorkspace />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
