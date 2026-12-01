//! Viduli desktop shell.
//!
//! Owns the windows (main + tray mini-window, custom title bars, Mica/Acrylic), the SQLite
//! database with versioned migrations, the This-PC power sampler, the tray icon and
//! single-instance behaviour.

mod commands;
mod power;
mod tray;

use power::sampler::{self, SamplerState};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_sql::{Migration, MigrationKind};

/// Versioned migrations, applied in order when the UI first loads the database.
fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "init schema and default purposes",
            sql: include_str!("../migrations/0001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "link schedule sessions",
            sql: include_str!("../migrations/0002_schedule_links.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "default app rules",
            sql: include_str!("../migrations/0003_app_rules.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

/// Apply Mica (Windows 11) or Acrylic (Windows 10). Returns false if neither worked, in
/// which case the UI keeps its solid CSS background.
#[cfg(target_os = "windows")]
pub(crate) fn apply_window_effect(window: &tauri::WebviewWindow) -> bool {
    use window_vibrancy::{apply_acrylic, apply_mica};
    apply_mica(window, Some(true)).is_ok() || apply_acrylic(window, Some((7, 11, 20, 160))).is_ok()
}

#[cfg(target_os = "macos")]
pub(crate) fn apply_window_effect(window: &tauri::WebviewWindow) -> bool {
    use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
    apply_vibrancy(window, NSVisualEffectMaterial::HudWindow, None, Some(20.0)).is_ok()
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(crate) fn apply_window_effect(_window: &tauri::WebviewWindow) -> bool {
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sampler_state = SamplerState::new();

    tauri::Builder::default()
        // A second launch focuses the existing window instead of opening another copy.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_main(app)))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:viduli.db", migrations())
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Start with Windows: off by default, toggled in Settings. Starts hidden in the tray.
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .manage(sampler_state.clone())
        .manage(commands::LoadTest(Arc::new(AtomicBool::new(true))))
        .setup(move |app| {
            let main = app.get_webview_window("main").expect("main window");
            let native = apply_window_effect(&main);
            if !std::env::args().any(|a| a == "--minimized") {
                let _ = main.show();
            }
            app.manage(commands::WindowEffect(native));

            // Closing the main window hides it to the tray (setting, on by default).
            let app_handle = app.handle().clone();
            let state = sampler_state.clone();
            main.on_window_event(move |e| {
                if let WindowEvent::CloseRequested { api, .. } = e {
                    if state.config.lock().unwrap().close_to_tray {
                        api.prevent_close();
                        if let Some(w) = app_handle.get_webview_window("main") {
                            let _ = w.hide();
                        }
                        let _ = app_handle.emit("hidden-to-tray", ());
                    } else {
                        state.flush(&app_handle);
                        app_handle.exit(0);
                    }
                }
            });

            tray::create(app.handle())?;
            sampler::spawn(app.handle().clone(), sampler_state.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::window_effect_active,
            commands::power_status,
            commands::set_power_config,
            commands::recent_samples,
            commands::set_tracking_paused,
            commands::run_load_test,
            commands::stop_load_test,
            commands::set_tray_status,
            commands::show_main,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Viduli");
}
