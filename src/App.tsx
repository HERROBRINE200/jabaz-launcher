import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { HomePage } from '@/pages/HomePage';
import { PlayPage } from '@/pages/PlayPage';
import { InstallationsPage } from '@/pages/InstallationsPage';
import { VersionsPage } from '@/pages/VersionsPage';
import { ModsPage } from '@/pages/ModsPage';
import { ModpacksPage } from '@/pages/ModpacksPage';
import { PerformancePage } from '@/pages/PerformancePage';
import { PvpClientPage } from '@/pages/PvpClientPage';
import { ResourcePacksPage } from '@/pages/ResourcePacksPage';
import { ShadersPage } from '@/pages/ShadersPage';
import { CosmeticsPage } from '@/pages/CosmeticsPage';
import { ServersPage } from '@/pages/ServersPage';
import { MediaPage } from '@/pages/MediaPage';
import { DownloadsPage } from '@/pages/DownloadsPage';
import { AccountsPage } from '@/pages/AccountsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { AboutPage } from '@/pages/AboutPage';

export function App() {
  return (
    <HashRouter>
      <AppShell>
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
      </AppShell>
    </HashRouter>
  );
}

export default App;
