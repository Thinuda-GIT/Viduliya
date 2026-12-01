//! The This-PC sampler: every 2 s, read the battery and CPU load, decide Measured vs
//! Estimated watts, optionally read the foreground executable, and emit events:
//!   "power-sample"  every sample (live meter)
//!   "power-minute"  each completed minute (persisted by the UI into pc_minutes / sessions)
//! The last 24 h of raw samples are kept in memory only.

use super::battery::BatteryReader;
use super::estimate::{estimate_watts, PcKind, PowerProfile};
use super::foreground::{foreground_exe, idle_seconds};
use super::minutes::{Aggregator, MinuteRow, Sample};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::{CpuRefreshKind, RefreshKind, System};
use tauri::{AppHandle, Emitter};

const INTERVAL: Duration = Duration::from_secs(2);
const KEEP_MS: i64 = 24 * 3_600_000;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SamplerConfig {
    pub enabled: bool,
    pub profile: PowerProfile,
    /// Opt-in: read the foreground executable name each sample.
    pub foreground: bool,
    /// Closing the main window hides it to the tray instead of quitting.
    pub close_to_tray: bool,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerStatus {
    pub has_battery: bool,
    pub suggested_kind: Option<PcKind>,
    pub paused: bool,
    pub latest: Option<Sample>,
}

pub struct SamplerState {
    pub config: Mutex<SamplerConfig>,
    pub paused: AtomicBool,
    pub recent: Mutex<VecDeque<Sample>>,
    pub has_battery: AtomicBool,
    aggregator: Mutex<Aggregator>,
}

impl SamplerState {
    pub fn new() -> Arc<Self> {
        let has_battery = BatteryReader::new().read().present;
        let kind = if has_battery { PcKind::Laptop } else { PcKind::Desktop };
        Arc::new(Self {
            config: Mutex::new(SamplerConfig {
                enabled: true,
                profile: PowerProfile::defaults(kind),
                foreground: false,
                close_to_tray: true,
            }),
            paused: AtomicBool::new(false),
            recent: Mutex::new(VecDeque::new()),
            has_battery: AtomicBool::new(has_battery),
            aggregator: Mutex::new(Aggregator::new()),
        })
    }

    pub fn status(&self) -> PowerStatus {
        let has_battery = self.has_battery.load(Ordering::Relaxed);
        PowerStatus {
            has_battery,
            suggested_kind: Some(if has_battery { PcKind::Laptop } else { PcKind::Desktop }),
            paused: self.paused.load(Ordering::Relaxed),
            latest: self.recent.lock().unwrap().back().cloned(),
        }
    }

    pub fn samples_since(&self, since_ms: i64) -> Vec<Sample> {
        self.recent.lock().unwrap().iter().filter(|s| s.ts >= since_ms).cloned().collect()
    }

    /// Finish the current minute (pause or quit) and emit it.
    pub fn flush(&self, app: &AppHandle) {
        if let Some(row) = self.aggregator.lock().unwrap().flush() {
            let _ = app.emit("power-minute", row);
        }
    }
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Start the sampling thread.
pub fn spawn(app: AppHandle, state: Arc<SamplerState>) {
    thread::Builder::new()
        .name("viduli-sampler".into())
        .spawn(move || {
            // If CPU stats are unavailable, the AC estimate falls back to idle watts.
            let mut sys = System::new_with_specifics(RefreshKind::nothing().with_cpu(CpuRefreshKind::nothing().with_usage())).ok();
            let mut battery = BatteryReader::new();
            if let Some(s) = sys.as_mut() {
                s.refresh_cpu_usage();
            }
            let mut next = Instant::now() + INTERVAL;
            loop {
                thread::sleep(next.saturating_duration_since(Instant::now()));
                next += INTERVAL;
                // If the machine slept, don't try to catch up on missed ticks.
                if next < Instant::now() {
                    next = Instant::now() + INTERVAL;
                }

                let cfg = state.config.lock().unwrap().clone();
                if !cfg.enabled || state.paused.load(Ordering::Relaxed) {
                    state.flush(&app);
                    continue;
                }

                let cpu = sys.as_mut().map_or(0.0, |s| {
                    s.refresh_cpu_usage();
                    f64::from(s.global_cpu_usage()) / 100.0
                });
                let b = battery.read();
                state.has_battery.store(b.present, Ordering::Relaxed);

                let (watts, source) = if b.discharging && b.rate_w > 0.0 {
                    (b.rate_w, "battery")
                } else {
                    let charge = if b.charging { Some(b.rate_w) } else { None };
                    (estimate_watts(&cfg.profile, cpu, charge), "estimated")
                };

                let sample = Sample {
                    ts: now_ms(),
                    watts,
                    source,
                    cpu_pct: cpu * 100.0,
                    on_battery: b.discharging,
                    charging: b.charging,
                    process: if cfg.foreground { foreground_exe() } else { None },
                    idle_secs: if cfg.foreground { idle_seconds() } else { None },
                };

                {
                    let mut recent = state.recent.lock().unwrap();
                    recent.push_back(sample.clone());
                    let cutoff = sample.ts - KEEP_MS;
                    while recent.front().is_some_and(|s| s.ts < cutoff) {
                        recent.pop_front();
                    }
                }
                let _ = app.emit("power-sample", &sample);
                let rows: Vec<MinuteRow> = state.aggregator.lock().unwrap().push(sample);
                for row in rows {
                    let _ = app.emit("power-minute", row);
                }
            }
        })
        .expect("spawn sampler thread");
}

/// Built-in CPU load test for calibration: busy-loop every core until `stop` or `secs`.
pub fn run_load_test(stop: Arc<AtomicBool>, secs: u64) {
    stop.store(false, Ordering::Relaxed);
    let n = thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    let deadline = Instant::now() + Duration::from_secs(secs.min(600));
    for _ in 0..n {
        let stop = stop.clone();
        thread::spawn(move || {
            let mut x: u64 = 1;
            while !stop.load(Ordering::Relaxed) && Instant::now() < deadline {
                for _ in 0..100_000 {
                    x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                }
                std::hint::black_box(x);
            }
        });
    }
}
