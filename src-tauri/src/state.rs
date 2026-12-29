use crate::error::Result;
use crate::modules::authentication_manager::AuthenticationManager;
use crate::modules::cosmetic_manager::CosmeticManager;
use crate::modules::crash_analyzer::CrashAnalyzer;
use crate::modules::database::Database;
use crate::modules::discord_rpc::{DiscordRpcConfig, DiscordRpcManager};
use crate::modules::download_engine::DownloadEngine;
use crate::modules::fabric_manager::FabricManager;
use crate::modules::forge_manager::ForgeManager;
use crate::modules::java_manager::JavaManager;
use crate::modules::launcher_core::LauncherPaths;
use crate::modules::media_manager::MediaManager;
use crate::modules::minecraft_manager::MinecraftManager;
use crate::modules::mod_manager::ModManager;
use crate::modules::modpack_manager::ModpackManager;
use crate::modules::neoforge_manager::NeoForgeManager;
use crate::modules::performance_engine::PerformanceEngine;
use crate::modules::profile_manager::ProfileManager;
use crate::modules::pvp_client::PvpClientManager;
use crate::modules::quilt_manager::QuiltManager;
use crate::modules::resourcepack_manager::ResourcePackManager;
use crate::modules::secure_storage::SecureStorage;
use crate::modules::server_manager::ServerManager;
use crate::modules::settings_manager::SettingsManager;
use crate::modules::shader_manager::ShaderManager;
use crate::modules::update_manager::UpdateManager;
use crate::modules::version_manager::VersionManager;
use reqwest::Client;
use std::sync::Arc;
use std::time::Duration;

#[derive(Clone)]
pub struct AppState {
    pub paths: LauncherPaths,
    pub db: Database,
    pub secure_storage: Arc<SecureStorage>,
    pub auth: AuthenticationManager,
    pub downloader: DownloadEngine,
    pub java: JavaManager,
    pub versions: VersionManager,
    pub fabric: FabricManager,
    pub quilt: QuiltManager,
    pub forge: ForgeManager,
    pub neoforge: NeoForgeManager,
    pub minecraft: MinecraftManager,
    pub profiles: ProfileManager,
    pub mods: ModManager,
    pub modpacks: ModpackManager,
    pub resourcepacks: ResourcePackManager,
    pub shaders: ShaderManager,
    pub performance: PerformanceEngine,
    pub pvp_client: PvpClientManager,
    pub cosmetics: CosmeticManager,
    pub servers: ServerManager,
    pub media: MediaManager,
    pub crashes: CrashAnalyzer,
    pub settings: SettingsManager,
    pub updater: UpdateManager,
    pub discord_rpc: DiscordRpcManager,
}

impl AppState {
    pub fn initialize() -> Result<Self> {
        let paths = LauncherPaths::default_os()?;
        Self::from_paths(paths)
    }

    pub fn from_paths(paths: LauncherPaths) -> Result<Self> {
        let db = Database::open(&paths.database)?;
        let secure_storage = Arc::new(SecureStorage::new(paths.keystore.clone()));

        let client = Client::builder()
            .user_agent("JABAZ-Client/1.2.5 (+https://jabaz.local)")
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(120))
            .build()
            .map_err(|e| {
                crate::error::LauncherError::Internal(format!("HTTP client init failed: {e}"))
            })?;

        let settings = SettingsManager::new(db.clone(), paths.clone());
        let initial_settings = settings.load().unwrap_or_else(|_| {
            crate::modules::settings_manager::LauncherSettings::defaults(&paths)
        });

        let downloader = DownloadEngine::new(
            client.clone(),
            db.clone(),
            initial_settings.max_concurrent_downloads,
        );
        let auth = AuthenticationManager::new(client.clone(), db.clone(), secure_storage.clone());
        let java = JavaManager::new(client.clone(), paths.runtimes.clone());
        let versions = VersionManager::new(
            client.clone(),
            db.clone(),
            paths.versions.clone(),
            paths.cache.clone(),
        );
        let fabric = FabricManager::new(client.clone());
        let quilt = QuiltManager::new(client.clone());
        let forge = ForgeManager::new(client.clone());
        let neoforge = NeoForgeManager::new(client.clone());
        let profiles = ProfileManager::new(db.clone(), paths.clone());

        let minecraft = MinecraftManager::new(
            client.clone(),
            db.clone(),
            paths.clone(),
            versions.clone(),
            fabric.clone(),
            quilt.clone(),
            forge.clone(),
            neoforge.clone(),
            java.clone(),
            downloader.clone(),
        );

        let mods = ModManager::new(
            client.clone(),
            db.clone(),
            profiles.clone(),
            downloader.clone(),
            secure_storage.clone(),
        );
        let modpacks = ModpackManager::new(db.clone(), profiles.clone(), downloader.clone());
        let resourcepacks = ResourcePackManager::new(db.clone(), profiles.clone());
        let shaders = ShaderManager::new(
            db.clone(),
            profiles.clone(),
            mods.clone(),
            downloader.clone(),
        );
        let performance = PerformanceEngine::new();
        let pvp_client = PvpClientManager::new(db.clone(), profiles.clone());
        let cosmetics = CosmeticManager::new(db.clone(), paths.clone());
        let servers = ServerManager::new(db.clone());
        let media = MediaManager::new(profiles.clone(), paths.clone());
        let crashes = CrashAnalyzer::new(db.clone(), profiles.clone());
        let updater = UpdateManager::new(client, paths.updates.clone(), secure_storage.clone());
        let discord_rpc = DiscordRpcManager::new();
        let rpc_boot = discord_rpc.clone();
        let effective_rpc_app_id = if initial_settings.discord_rpc_app_id.trim().is_empty() {
            DiscordRpcManager::default_app_id()
        } else {
            initial_settings.discord_rpc_app_id.clone()
        };
        let rpc_cfg = DiscordRpcConfig {
            enabled: initial_settings.discord_rpc_enabled,
            app_id: effective_rpc_app_id,
            show_profile: initial_settings.discord_rpc_show_profile,
            show_idle: initial_settings.discord_rpc_show_idle,
            large_image_key: initial_settings.discord_rpc_large_image_key.clone(),
        };
        std::thread::spawn(move || {
            let _ = rpc_boot.configure(rpc_cfg);
            loop {
                std::thread::sleep(std::time::Duration::from_secs(5));
                rpc_boot.try_background_reconnect();
            }
        });

        Ok(Self {
            paths,
            db,
            secure_storage,
            auth,
            downloader,
            java,
            versions,
            fabric,
            quilt,
            forge,
            neoforge,
            minecraft,
            profiles,
            mods,
            modpacks,
            resourcepacks,
            shaders,
            performance,
            pvp_client,
            cosmetics,
            servers,
            media,
            crashes,
            settings,
            updater,
            discord_rpc,
        })
    }
}
