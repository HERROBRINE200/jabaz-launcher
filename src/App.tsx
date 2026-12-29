import { Suspense, lazy } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Skeleton } from '@/components/ui/GlassPrimitives';

// Lazy-load all 17 routes to reduce startup time & RAM usage on low-end Windows PCs.
const HomePage = lazy(() => import('@/pages/HomePage').then((m) => ({ default: m.HomePage })));
const PlayPage = lazy(() => import('@/pages/PlayPage').then((m) => ({ default: m.PlayPage })));
const InstallationsPage = lazy(() =>
  import('@/pages/InstallationsPage').then((m) => ({ default: m.InstallationsPage }))
);
const VersionsPage = lazy(() =>
  import('@/pages/VersionsPage').then((m) => ({ default: m.VersionsPage }))
);
const ModsPage = lazy(() => import('@/pages/ModsPage').then((m) => ({ default: m.ModsPage })));
const ModpacksPage = lazy(() =>
  import('@/pages/ModpacksPage').then((m) => ({ default: m.ModpacksPage }))
);
const PerformancePage = lazy(() =>
  import('@/pages/PerformancePage').then((m) => ({ default: m.PerformancePage }))
);
const PvpClientPage = lazy(() =>
  import('@/pages/PvpClientPage').then((m) => ({ default: m.PvpClientPage }))
);
const ResourcePacksPage = lazy(() =>
  import('@/pages/ResourcePacksPage').then((m) => ({ default: m.ResourcePacksPage }))
);
const ShadersPage = lazy(() =>
  import('@/pages/ShadersPage').then((m) => ({ default: m.ShadersPage }))
);
const CosmeticsPage = lazy(() =>
  import('@/pages/CosmeticsPage').then((m) => ({ default: m.CosmeticsPage }))
);
const ServersPage = lazy(() =>
  import('@/pages/ServersPage').then((m) => ({ default: m.ServersPage }))
);
const MediaPage = lazy(() => import('@/pages/MediaPage').then((m) => ({ default: m.MediaPage })));
const DownloadsPage = lazy(() =>
  import('@/pages/DownloadsPage').then((m) => ({ default: m.DownloadsPage }))
);
const AccountsPage = lazy(() =>
  import('@/pages/AccountsPage').then((m) => ({ default: m.AccountsPage }))
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const AboutPage = lazy(() => import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage })));

function RouteFallback() {
  return (
    <div className="space-y-4 p-2" aria-busy="true" aria-label="Loading page">
      <Skeleton className="h-12 w-64" />
      <Skeleton className="h-44 w-full" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    </div>
  );
}

export function App() {
  return (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppShell>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Navigate to="/home" replace />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="/play" element={<PlayPage />} />
            <Route path="/installations" element={<InstallationsPage />} />
            <Route path="/versions" element={<VersionsPage />} />
            <Route path="/mods" element={<ModsPage />} />
            <Route path="/modpacks" element={<ModpacksPage />} />
            <Route path="/performance" element={<PerformancePage />} />
            <Route path="/pvp-client" element={<PvpClientPage />} />
            <Route path="/resource-packs" element={<ResourcePacksPage />} />
            <Route path="/shaders" element={<ShadersPage />} />
            <Route path="/cosmetics" element={<CosmeticsPage />} />
            <Route path="/servers" element={<ServersPage />} />
            <Route path="/media" element={<MediaPage />} />
            <Route path="/downloads" element={<DownloadsPage />} />
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="*" element={<Navigate to="/home" replace />} />
          </Routes>
        </Suspense>
      </AppShell>
    </HashRouter>
  );
}

export default App;
