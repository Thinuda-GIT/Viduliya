//! Turns 2-second power samples into per-minute rows.
//!
//! - Trapezoidal integration between consecutive samples.
//! - A gap longer than 30 s (sleep, shutdown, paused) adds zero energy: never interpolate.
//! - A segment that crosses a minute boundary is split there (watts interpolated linearly).
//! - A minute is "battery" (Measured) only if *all* of its integrated time was measured.

use serde::Serialize;
use std::collections::HashMap;

pub const MAX_GAP_MS: i64 = 30_000;
const MINUTE_MS: i64 = 60_000;
/// Keyboard/mouse idle for this long counts as Idle.
pub const IDLE_SECS: u64 = 300;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub ts: i64,
    pub watts: f64,
    /// "battery" (measured discharge rate) or "estimated".
    pub source: &'static str,
    pub cpu_pct: f64,
    pub on_battery: bool,
    pub charging: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub process: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub idle_secs: Option<u64>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MinuteRow {
    pub minute_ts: i64,
    pub energy_wh: f64,
    /// Average watts over the integrated part of the minute.
    pub avg_w: f64,
    pub source: &'static str,
    pub on_battery: bool,
    /// Most common foreground executable in the minute (only when tagging is on).
    pub process_name: Option<String>,
    /// Most samples in the minute had no keyboard/mouse input for 5 minutes.
    pub idle: bool,
}

#[derive(Default)]
struct Acc {
    minute_ts: i64,
    energy_wh: f64,
    covered_ms: i64,
    measured_ms: i64,
    battery_samples: u32,
    samples: u32,
    idle_samples: u32,
    processes: HashMap<String, u32>,
}

impl Acc {
    fn new(minute_ts: i64) -> Self {
        Self { minute_ts, ..Default::default() }
    }
    fn finish(self) -> Option<MinuteRow> {
        if self.covered_ms <= 0 {
            return None;
        }
        let measured = self.measured_ms == self.covered_ms;
        Some(MinuteRow {
            minute_ts: self.minute_ts,
            energy_wh: self.energy_wh,
            avg_w: self.energy_wh / (self.covered_ms as f64 / 3_600_000.0),
            source: if measured { "battery" } else { "estimated" },
            on_battery: self.battery_samples * 2 > self.samples,
            process_name: self.processes.into_iter().max_by_key(|(_, n)| *n).map(|(p, _)| p),
            idle: self.idle_samples * 2 > self.samples,
        })
    }
}

#[derive(Default)]
pub struct Aggregator {
    acc: Option<Acc>,
    last: Option<Sample>,
}

fn minute_of(ts: i64) -> i64 {
    ts - ts.rem_euclid(MINUTE_MS)
}

impl Aggregator {
    pub fn new() -> Self {
        Self::default()
    }

    /// Add a sample; returns any minutes that are now complete.
    pub fn push(&mut self, s: Sample) -> Vec<MinuteRow> {
        let mut out = Vec::new();
        if let Some(prev) = self.last.take() {
            let dt = s.ts - prev.ts;
            if dt > 0 && dt <= MAX_GAP_MS {
                self.integrate(&prev, &s, &mut out);
            }
        }
        // Count the sample in its own minute.
        let m = minute_of(s.ts);
        self.roll_to(m, &mut out);
        let acc = self.acc.get_or_insert_with(|| Acc::new(m));
        acc.samples += 1;
        if s.on_battery {
            acc.battery_samples += 1;
        }
        if s.idle_secs.is_some_and(|i| i >= IDLE_SECS) {
            acc.idle_samples += 1;
        }
        if let Some(p) = &s.process {
            *acc.processes.entry(p.clone()).or_default() += 1;
        }
        self.last = Some(s);
        out
    }

    /// Finish the current minute (on pause or shutdown) and forget the last sample, so the
    /// next sample starts fresh instead of integrating across the pause.
    pub fn flush(&mut self) -> Option<MinuteRow> {
        self.last = None;
        self.acc.take().and_then(Acc::finish)
    }

    fn roll_to(&mut self, minute: i64, out: &mut Vec<MinuteRow>) {
        if self.acc.as_ref().is_some_and(|a| a.minute_ts != minute) {
            if let Some(row) = self.acc.take().and_then(Acc::finish) {
                out.push(row);
            }
        }
        if self.acc.is_none() {
            self.acc = Some(Acc::new(minute));
        }
    }

    /// Integrate prev→cur, splitting at minute boundaries.
    fn integrate(&mut self, prev: &Sample, cur: &Sample, out: &mut Vec<MinuteRow>) {
        let measured = prev.source == "battery" && cur.source == "battery";
        let w_at = |t: i64| prev.watts + (cur.watts - prev.watts) * ((t - prev.ts) as f64 / (cur.ts - prev.ts) as f64);
        let mut t0 = prev.ts;
        while t0 < cur.ts {
            let m = minute_of(t0);
            let t1 = (m + MINUTE_MS).min(cur.ts);
            self.roll_to(m, out);
            let acc = self.acc.as_mut().expect("acc");
            let ms = t1 - t0;
            acc.energy_wh += (w_at(t0) + w_at(t1)) / 2.0 * (ms as f64 / 3_600_000.0);
            acc.covered_ms += ms;
            if measured {
                acc.measured_ms += ms;
            }
            t0 = t1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(ts: i64, watts: f64, source: &'static str) -> Sample {
        Sample { ts, watts, source, cpu_pct: 0.0, on_battery: source == "battery", charging: false, process: None, idle_secs: None }
    }

    /// Feed samples every `step` ms at constant watts from t0 to t1 inclusive.
    fn run(agg: &mut Aggregator, t0: i64, t1: i64, step: i64, w: f64, src: &'static str) -> Vec<MinuteRow> {
        let mut out = Vec::new();
        let mut t = t0;
        while t <= t1 {
            out.extend(agg.push(s(t, w, src)));
            t += step;
        }
        out
    }

    #[test]
    fn one_minute_at_60w_is_1wh() {
        let mut a = Aggregator::new();
        let rows = run(&mut a, 0, 120_000, 2000, 60.0, "battery");
        assert_eq!(rows.len(), 2);
        assert!((rows[0].energy_wh - 1.0).abs() < 1e-9);
        assert!((rows[0].avg_w - 60.0).abs() < 1e-9);
        assert_eq!(rows[0].source, "battery");
        assert!(rows[0].on_battery);
    }

    #[test]
    fn sleep_gap_adds_zero() {
        let mut a = Aggregator::new();
        let mut rows = a.push(s(0, 50.0, "estimated"));
        rows.extend(a.push(s(600_000, 50.0, "estimated"))); // 10 minutes later
        rows.extend(a.flush());
        let total: f64 = rows.iter().map(|r| r.energy_wh).sum();
        assert_eq!(total, 0.0);
    }

    #[test]
    fn splits_segments_at_minute_boundary() {
        let mut a = Aggregator::new();
        // 59 s → 61 s at 36 W: 1 s in each minute = 0.01 Wh each
        let mut rows = a.push(s(59_000, 36.0, "estimated"));
        rows.extend(a.push(s(61_000, 36.0, "estimated")));
        rows.extend(a.flush());
        assert_eq!(rows.len(), 2);
        assert!((rows[0].energy_wh - 0.01).abs() < 1e-12);
        assert!((rows[1].energy_wh - 0.01).abs() < 1e-12);
        assert_eq!(rows[1].minute_ts, 60_000);
    }

    #[test]
    fn mixed_minute_is_estimated() {
        let mut a = Aggregator::new();
        let mut rows = run(&mut a, 0, 30_000, 2000, 20.0, "battery");
        rows.extend(run(&mut a, 32_000, 58_000, 2000, 20.0, "estimated"));
        rows.extend(a.flush());
        assert_eq!(rows[0].source, "estimated");
    }

    #[test]
    fn process_and_idle_by_majority() {
        let mut a = Aggregator::new();
        for (i, p) in ["code.exe", "code.exe", "vlc.exe"].iter().enumerate() {
            let mut x = s(i as i64 * 2000, 10.0, "estimated");
            x.process = Some(p.to_string());
            x.idle_secs = Some(if i < 2 { 400 } else { 0 });
            a.push(x);
        }
        let row = a.flush().unwrap();
        assert_eq!(row.process_name.as_deref(), Some("code.exe"));
        assert!(row.idle);
    }

    #[test]
    fn flush_prevents_integration_across_pause() {
        let mut a = Aggregator::new();
        a.push(s(0, 100.0, "estimated"));
        a.flush();
        let rows = a.push(s(2000, 100.0, "estimated"));
        assert!(rows.is_empty());
        assert!(a.flush().is_none()); // one lone sample: nothing integrated
    }
}
