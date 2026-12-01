//! Typed commands exposed to the UI.

use crate::power::minutes::Sample;
use crate::power::sampler::{run_load_test as start_load, PowerStatus, SamplerConfig, SamplerState};
use crate::tray::{self, TrayTimer};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, State};

/// Whether a native window effect (Mica/Acrylic/vibrancy) was applied at startup.
pub struct WindowEffect(pub bool);

/// Stop flag for the calibration load test.
pub struct LoadTest(pub Arc<AtomicBool>);

/// Lets the UI choose between a transparent body (native effect) and the solid CSS fallback.
#[tauri::command]
pub fn window_effect_active(state: State<'_, WindowEffect>) -> bool {
    state.0
}

#[tauri::command]
pub fn power_status(state: State<'_, Arc<SamplerState>>) -> PowerStatus {
    state.status()
}

#[tauri::command]
pub fn set_power_config(state: State<'_, Arc<SamplerState>>, config: SamplerConfig) {
    *state.config.lock().unwrap() = config;
}

/// Raw samples kept in memory (last 24 h), newest last.
#[tauri::command]
pub fn recent_samples(state: State<'_, Arc<SamplerState>>, since_ms: i64) -> Vec<Sample> {
    state.samples_since(since_ms)
}

#[tauri::command]
pub fn set_tracking_paused(app: AppHandle, state: State<'_, Arc<SamplerState>>, paused: bool) {
    state.paused.store(paused, Ordering::Relaxed);
    if paused {
        state.flush(&app);
    }
    tray::set_paused_checked(&app, paused);
}

#[tauri::command]
pub fn run_load_test(state: State<'_, LoadTest>, seconds: u64) {
    start_load(state.0.clone(), seconds);
}

#[tauri::command]
pub fn stop_load_test(state: State<'_, LoadTest>) {
    state.0.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub fn set_tray_status(app: AppHandle, tooltip: String, timers: Vec<TrayTimer>) {
    tray::update(&app, &tooltip, &timers);
}

#[tauri::command]
pub fn show_main(app: AppHandle) {
    tray::show_main(&app);
}
