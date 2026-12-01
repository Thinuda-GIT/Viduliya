//! System tray: tooltip ("Viduli • 42 W • Rs 1.18/h • Today Rs 23.40"), left-click mini
//! window, right-click menu (Open, timers, Pause tracking, Quit).

use crate::power::sampler::SamplerState;
use serde::Deserialize;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use tauri::menu::{CheckMenuItem, Menu, MenuBuilder, MenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};

pub const MINI_W: f64 = 320.0;
pub const MINI_H: f64 = 420.0;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayTimer {
    pub device_id: i64,
    pub name: String,
    pub running: bool,
}

/// Keeps the tray and its "Pause tracking" item so they can be updated later.
pub struct TrayHandles {
    tray: TrayIcon,
    pause: Mutex<CheckMenuItem<Wry>>,
    last_timers: Mutex<Vec<(i64, String, bool)>>,
}

fn build_menu(app: &AppHandle, timers: &[TrayTimer], paused: bool) -> tauri::Result<(Menu<Wry>, CheckMenuItem<Wry>)> {
    let open = MenuItem::with_id(app, "open", "Open Viduli", true, None::<&str>)?;
    let mut sub = SubmenuBuilder::new(app, "Start/stop a timer");
    if timers.is_empty() {
        sub = sub.item(&MenuItem::with_id(app, "noop", "No devices yet", false, None::<&str>)?);
    }
    for t in timers {
        let label = if t.running { format!("■ Stop {}", t.name) } else { format!("▶ Start {}", t.name) };
        sub = sub.item(&MenuItem::with_id(app, format!("timer:{}", t.device_id), label, true, None::<&str>)?);
    }
    let pause = CheckMenuItem::with_id(app, "pause", "Pause tracking", true, paused, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = MenuBuilder::new(app).item(&open).separator().item(&sub.build()?).item(&pause).separator().item(&quit).build()?;
    Ok((menu, pause))
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("mini") {
        let _ = w.hide();
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The mini-window is created on first use, so it costs no memory until it's opened.
fn mini_window(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(w) = app.get_webview_window("mini") {
        return Some(w);
    }
    let w = WebviewWindowBuilder::new(app, "mini", WebviewUrl::App("index.html".into()))
        .title("Viduli")
        .initialization_script("window.__VIDULI_MINI__ = true;")
        .inner_size(MINI_W, MINI_H)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .ok()?;
    crate::apply_window_effect(&w);
    let handle = w.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::Focused(false) = e {
            let _ = handle.hide();
        }
    });
    Some(w)
}

fn toggle_mini(app: &AppHandle) {
    let Some(w) = mini_window(app) else { return };
    if w.is_visible().unwrap_or(false) {
        let _ = w.hide();
        return;
    }
    // Bottom-right of the monitor's work area, above the taskbar.
    if let Ok(Some(m)) = w.primary_monitor() {
        let scale = m.scale_factor();
        let area = m.work_area();
        let x = area.position.x as f64 + area.size.width as f64 - (MINI_W + 12.0) * scale;
        let y = area.position.y as f64 + area.size.height as f64 - (MINI_H + 12.0) * scale;
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    let _ = w.show();
    let _ = w.set_focus();
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let (menu, pause) = build_menu(app, &[], false)?;
    let tray = TrayIconBuilder::with_id("viduli")
        .icon(app.default_window_icon().cloned().expect("app icon"))
        .tooltip("Viduli")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| {
            let id = e.id().as_ref();
            match id {
                "open" => show_main(app),
                "quit" => {
                    if let Some(s) = app.try_state::<Arc<SamplerState>>() {
                        s.flush(app);
                    }
                    app.exit(0);
                }
                "pause" => {
                    if let Some(s) = app.try_state::<Arc<SamplerState>>() {
                        let now = !s.paused.load(Ordering::Relaxed);
                        s.paused.store(now, Ordering::Relaxed);
                        if now {
                            s.flush(app);
                        }
                        let _ = app.emit("tracking-paused", now);
                    }
                }
                _ if id.starts_with("timer:") => {
                    if let Ok(device_id) = id["timer:".len()..].parse::<i64>() {
                        let _ = app.emit_to("main", "tray-toggle-timer", device_id);
                    }
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                toggle_mini(tray.app_handle());
            }
        })
        .build(app)?;
    app.manage(TrayHandles { tray, pause: Mutex::new(pause), last_timers: Mutex::new(Vec::new()) });
    Ok(())
}

/// Update the tooltip and, if the timer list changed, rebuild the menu.
pub fn update(app: &AppHandle, tooltip: &str, timers: &[TrayTimer]) {
    let Some(h) = app.try_state::<TrayHandles>() else { return };
    let _ = h.tray.set_tooltip(Some(tooltip));
    let key: Vec<(i64, String, bool)> = timers.iter().map(|t| (t.device_id, t.name.clone(), t.running)).collect();
    let mut last = h.last_timers.lock().unwrap();
    if *last != key {
        let paused = app.try_state::<Arc<SamplerState>>().is_some_and(|s| s.paused.load(Ordering::Relaxed));
        if let Ok((menu, pause)) = build_menu(app, timers, paused) {
            let _ = h.tray.set_menu(Some(menu));
            *h.pause.lock().unwrap() = pause;
            *last = key;
        }
    }
}

pub fn set_paused_checked(app: &AppHandle, paused: bool) {
    if let Some(h) = app.try_state::<TrayHandles>() {
        let _ = h.pause.lock().unwrap().set_checked(paused);
    }
}
