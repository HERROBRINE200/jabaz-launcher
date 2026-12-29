import { create } from 'zustand';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import type { SkinModelPreference } from '@/lib/skinPresets';
import type {
  AccountSummary,
  ActiveGameSession,
  CrashReportItem,
  DownloadTask,
  LauncherSettings,
  Profile,
  SystemResources,
} from '@/types';

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  kind: 'info' | 'success' | 'warning' | 'error';
}

export interface SkinLayerVisibility {
  hat: boolean;
  jacket: boolean;
  sleeves: boolean;
  pants: boolean;
  cape: boolean;
}

const DEFAULT_LAYERS: SkinLayerVisibility = {
  hat: true,
  jacket: true,
  sleeves: true,
  pants: true,
  cape: true,
};

interface LauncherStore {
  initialized: boolean;
  desktopConnected: boolean;
  profiles: Profile[];
  selectedProfileId: string | null;
  accounts: AccountSummary[];
  system: SystemResources | null;
  settings: LauncherSettings | null;
  downloads: DownloadTask[];
  crashes: CrashReportItem[];
  runningSessions: ActiveGameSession[];
  installBanner: { version: string; loader: string; stage: string; percent: number; detail: string } | null;
  gameLogs: { profile_id: string; stream: string; line: string }[];
  toasts: ToastItem[];
  sidebarCollapsed: boolean;
  localPreviewSkin: string | null;
  selectedSkinPreset: string;
  skinModelType: SkinModelPreference;
  skinLayers: SkinLayerVisibility;
  commandPaletteOpen: boolean;
  loginModalOpen: boolean;
  loginModalTab: 'cracked' | 'microsoft';

  bootstrap: () => Promise<void>;
  refreshProfiles: () => Promise<void>;
  refreshAccounts: () => Promise<void>;
  refreshSystem: () => Promise<void>;
  refreshDownloads: () => Promise<void>;
  refreshCrashes: () => Promise<void>;
  refreshRunningSessions: () => Promise<void>;
  setSelectedProfileId: (id: string) => void;
  setSettings: (s: LauncherSettings) => void;
  setInstallBanner: (b: LauncherStore['installBanner']) => void;
  appendGameLog: (entry: { profile_id: string; stream: string; line: string }) => void;
  clearGameLogs: () => void;
  setSidebarCollapsed: (c: boolean) => void;
  setLocalPreviewSkin: (dataUrl: string | null) => void;
  setSelectedSkinPreset: (presetId: string) => void;
  setSkinModelType: (model: SkinModelPreference) => void;
  setSkinLayer: (key: keyof SkinLayerVisibility, visible: boolean) => void;
  setAllSkinOuterLayers: (visible: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  openLoginModal: (tab?: 'cracked' | 'microsoft') => void;
  setLoginModalOpen: (open: boolean) => void;
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

export const useLauncherStore = create<LauncherStore>((set, get) => ({
  initialized: false,
  desktopConnected: isTauriRuntime(),
  profiles: [],
  selectedProfileId: null,
  accounts: [],
  system: null,
  settings: null,
  downloads: [],
  crashes: [],
  runningSessions: [],
  installBanner: null,
  gameLogs: [],
  toasts: [],
  sidebarCollapsed: false,
  localPreviewSkin:
    typeof window !== 'undefined' ? window.localStorage.getItem('jabaz_preview_skin') : null,
  selectedSkinPreset:
    (typeof window !== 'undefined' && window.localStorage.getItem('jabaz_skin_preset')) ||
    'steve',
  skinModelType:
    ((typeof window !== 'undefined' && window.localStorage.getItem('jabaz_skin_model')) as SkinModelPreference) ||
    'auto-detect',
  skinLayers: DEFAULT_LAYERS,
  commandPaletteOpen: false,
  loginModalOpen: false,
  loginModalTab: 'cracked',

  bootstrap: async () => {
    const desktop = isTauriRuntime();
    if (!desktop) {
      set({ initialized: true, desktopConnected: false });
      return;
    }
    try {
      const [profiles, accounts, settings, downloads, crashes, runningSessions] =
        await Promise.all([
          api.listProfiles().catch(() => []),
          api.listAccounts().catch(() => []),
          api.getSettings().catch(() => null),
          api.listDownloads().catch(() => []),
          api.listCrashReports().catch(() => []),
          api.listRunningSessions().catch(() => []),
        ]);

      const defaultProfile = profiles.find((p) => p.is_default) ?? profiles[0] ?? null;
      set({
        initialized: true,
        desktopConnected: true,
        profiles,
        selectedProfileId: get().selectedProfileId ?? defaultProfile?.id ?? null,
        accounts,
        system: null,
        settings,
        downloads,
        crashes,
        runningSessions,
        sidebarCollapsed: settings?.sidebar_collapsed ?? false,
        loginModalOpen: accounts.length === 0,
      });
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Initialization error',
        message: extractErrorMessage(err),
      });
      set({ initialized: true });
    }
  },

  refreshProfiles: async () => {
    if (!isTauriRuntime()) return;
    const profiles = await api.listProfiles();
    const current = get().selectedProfileId;
    const stillExists = profiles.some((p) => p.id === current);
    set({
      profiles,
      selectedProfileId: stillExists
        ? current
        : (profiles.find((p) => p.is_default)?.id ?? profiles[0]?.id ?? null),
    });
  },

  refreshAccounts: async () => {
    if (!isTauriRuntime()) return;
    const accounts = await api.listAccounts();
    set({ accounts });
  },

  refreshSystem: async () => {
    if (!isTauriRuntime()) return;
    const system = await api.getSystemResources();
    set({ system });
  },

  refreshDownloads: async () => {
    if (!isTauriRuntime()) return;
    const downloads = await api.listDownloads();
    set({ downloads });
  },

  refreshCrashes: async () => {
    if (!isTauriRuntime()) return;
    const crashes = await api.listCrashReports();
    set({ crashes });
  },

  refreshRunningSessions: async () => {
    if (!isTauriRuntime()) return;
    const runningSessions = await api.listRunningSessions();
    set({ runningSessions });
  },

  setSelectedProfileId: (id) => set({ selectedProfileId: id }),
  setSettings: (settings) => set({ settings, sidebarCollapsed: settings.sidebar_collapsed }),
  setInstallBanner: (installBanner) => set({ installBanner }),
  appendGameLog: (entry) =>
    set((s) => ({ gameLogs: [...s.gameLogs.slice(-399), entry] })),
  clearGameLogs: () => set({ gameLogs: [] }),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),

  setLocalPreviewSkin: (localPreviewSkin) => {
    if (typeof window !== 'undefined') {
      if (localPreviewSkin) {
        window.localStorage.setItem('jabaz_preview_skin', localPreviewSkin);
      } else {
        window.localStorage.removeItem('jabaz_preview_skin');
      }
    }
    set({ localPreviewSkin });
  },

  setSelectedSkinPreset: (selectedSkinPreset) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('jabaz_skin_preset', selectedSkinPreset);
    }
    set({ selectedSkinPreset, localPreviewSkin: null });
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('jabaz_preview_skin');
    }
  },

  setSkinModelType: (skinModelType) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('jabaz_skin_model', skinModelType);
    }
    set({ skinModelType });
  },

  setSkinLayer: (key, visible) =>
    set((s) => ({ skinLayers: { ...s.skinLayers, [key]: visible } })),

  setAllSkinOuterLayers: (visible) =>
    set((s) => ({
      skinLayers: {
        ...s.skinLayers,
        hat: visible,
        jacket: visible,
        sleeves: visible,
        pants: visible,
      },
    })),

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  openLoginModal: (tab = 'cracked') => set({ loginModalOpen: true, loginModalTab: tab }),
  setLoginModalOpen: (loginModalOpen) => set({ loginModalOpen }),

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 5000);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
