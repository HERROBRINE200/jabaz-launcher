use crate::error::Result;
use crate::modules::profile_manager::Profile;
use serde::{Deserialize, Serialize};
use sysinfo::{Disks, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemResources {
    pub os_name: String,
    pub os_version: String,
    pub cpu_brand: String,
    pub cpu_cores: usize,
    pub cpu_usage_percent: f32,
    pub total_memory_mb: u64,
    pub used_memory_mb: u64,
    pub available_memory_mb: u64,
    pub disk_total_gb: u64,
    pub disk_available_gb: u64,
    pub architecture: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PerformancePreset {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub ram_min_mb: u32,
    pub ram_max_mb: u32,
    pub jvm_args: String,
    pub render_distance_suggestion: u32,
    pub simulation_distance_suggestion: u32,
    pub graphics_guidance: Vec<String>,
    pub background_tips: Vec<String>,
    pub recommended_mods: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingChange {
    pub field: String,
    pub current_value: String,
    pub proposed_value: String,
    pub rationale: String,
}

#[derive(Clone, Default)]
pub struct PerformanceEngine;

impl PerformanceEngine {
    pub fn new() -> Self {
        Self
    }

    /// Reads real hardware telemetry via OS APIs (`sysinfo`). Never invents metrics.
    pub fn get_system_resources(&self) -> SystemResources {
        let mut sys = System::new_all();
        sys.refresh_memory();
        sys.refresh_cpu_usage();

        let total_memory_mb = sys.total_memory() / (1024 * 1024);
        let used_memory_mb = sys.used_memory() / (1024 * 1024);
        let available_memory_mb = sys.available_memory() / (1024 * 1024);
        let cpu_cores = sys.cpus().len().max(1);
        let cpu_brand = sys
            .cpus()
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown CPU".into());
        let cpu_usage_percent = sys.global_cpu_usage();

        let disks = Disks::new_with_refreshed_list();
        let (disk_total_gb, disk_available_gb) = disks
            .iter()
            .max_by_key(|d| d.total_space())
            .map(|d| {
                (
                    d.total_space() / 1_073_741_824,
                    d.available_space() / 1_073_741_824,
                )
            })
            .unwrap_or((0, 0));

        SystemResources {
            os_name: System::name().unwrap_or_else(|| std::env::consts::OS.into()),
            os_version: System::os_version().unwrap_or_else(|| "Unknown".into()),
            cpu_brand,
            cpu_cores,
            cpu_usage_percent,
            total_memory_mb,
            used_memory_mb,
            available_memory_mb,
            disk_total_gb,
            disk_available_gb,
            architecture: std::env::consts::ARCH.into(),
        }
    }

    pub fn list_presets(&self) -> Vec<PerformancePreset> {
        let sys = self.get_system_resources();
        let total = sys.total_memory_mb;

        let low_max = (total / 4).clamp(1536, 3072) as u32;
        let bal_max = (total / 2).clamp(3072, 6144) as u32;
        let high_max = ((total * 5) / 8).clamp(4096, 8192) as u32;

        vec![
            PerformancePreset {
                id: "low_end".into(),
                name: "Low-End Efficiency".into(),
                summary: "Conserves RAM and stabilizes frame pacing on entry-level or integrated GPU hardware.".into(),
                ram_min_mb: 1024,
                ram_max_mb: low_max,
                jvm_args: "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=100 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC".into(),
                render_distance_suggestion: 8,
                simulation_distance_suggestion: 6,
                graphics_guidance: vec![
                    "Graphics: Fast".into(),
                    "Entity Distance: 75%".into(),
                    "Smooth Lighting: Minimum".into(),
                    "Particles: Decreased".into(),
                    "Clouds: Off or Fast".into(),
                ],
                background_tips: vec![
                    "Close unused browser tabs and video calls to free system memory.".into(),
                    "Avoid allocating more than 50% of total RAM on 8 GB systems.".into(),
                ],
                recommended_mods: vec!["Sodium".into(), "Lithium".into(), "FerriteCore".into(), "Entity Culling".into()],
            },
            PerformancePreset {
                id: "balanced".into(),
                name: "Balanced".into(),
                summary: "Well-rounded G1GC tuning suitable for everyday vanilla and lightly modded gameplay.".into(),
                ram_min_mb: 2048,
                ram_max_mb: bal_max,
                jvm_args: "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:InitiatingHeapOccupancyPercent=15".into(),
                render_distance_suggestion: 12,
                simulation_distance_suggestion: 8,
                graphics_guidance: vec![
                    "Graphics: Fancy".into(),
                    "VSync: On for stable pacing, Off for lowest input latency".into(),
                    "Mipmap Levels: 4".into(),
                ],
                background_tips: vec![
                    "Ensure Java 64-bit is selected and matches your Minecraft version.".into(),
                ],
                recommended_mods: vec!["Sodium".into(), "Lithium".into(), "FerriteCore".into()],
            },
            PerformancePreset {
                id: "high".into(),
                name: "High-Performance (Competitive)".into(),
                summary: "Aggressive GC tuning inspired by Aikar's flags designed to reduce micro-stutter during long sessions.".into(),
                ram_min_mb: (high_max / 2).max(2048),
                ram_max_mb: high_max,
                jvm_args: "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=40 -XX:G1MaxNewSizePercent=50 -XX:G1HeapRegionSize=16M -XX:G1ReservePercent=15 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=20 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1".into(),
                render_distance_suggestion: 16,
                simulation_distance_suggestion: 10,
                graphics_guidance: vec![
                    "Graphics: Fancy (or Fast for maximum competitive visibility)".into(),
                    "Limit FPS slightly above monitor refresh rate if GPU thermal-throttles.".into(),
                    "Pair with Sodium + Lithium + FerriteCore on Fabric/NeoForge where compatible.".into(),
                ],
                background_tips: vec![
                    "No guaranteed FPS increase applies to all hardware; test and compare frame times.".into(),
                    "Over-allocating RAM (>8–10 GB for vanilla) can worsen garbage collection pauses.".into(),
                ],
                recommended_mods: vec!["Sodium".into(), "Lithium".into(), "FerriteCore".into(), "ImmediatelyFast".into()],
            },
        ]
    }

    /// Shows the exact diff between a profile's current settings and a preset before applying.
    pub fn preview_preset_diff(
        &self,
        profile: &Profile,
        preset_id: &str,
    ) -> Result<Vec<SettingChange>> {
        let Some(preset) = self.list_presets().into_iter().find(|p| p.id == preset_id) else {
            return Ok(vec![]);
        };
        let mut diffs = Vec::new();
        if profile.ram_min_mb != preset.ram_min_mb {
            diffs.push(SettingChange {
                field: "Minimum RAM (-Xms)".into(),
                current_value: format!("{} MB", profile.ram_min_mb),
                proposed_value: format!("{} MB", preset.ram_min_mb),
                rationale: "Reduces heap resizing pauses during startup and world loads.".into(),
            });
        }
        if profile.ram_max_mb != preset.ram_max_mb {
            diffs.push(SettingChange {
                field: "Maximum RAM (-Xmx)".into(),
                current_value: format!("{} MB", profile.ram_max_mb),
                proposed_value: format!("{} MB", preset.ram_max_mb),
                rationale: "Tailored to your detected physical memory to prevent swapping.".into(),
            });
        }
        if profile.jvm_args.trim() != preset.jvm_args.trim() {
            diffs.push(SettingChange {
                field: "JVM Garbage Collector Flags".into(),
                current_value: if profile.jvm_args.trim().is_empty() {
                    "(default JVM flags)".into()
                } else {
                    profile.jvm_args.clone()
                },
                proposed_value: preset.jvm_args,
                rationale: "Configures G1GC pause targets and heap region sizing. No OS settings are modified.".into(),
            });
        }
        Ok(diffs)
    }
}
