//! AC-power estimate for this computer (Estimated, never Measured).
//!
//! watts = idleW + (loadW − idleW) × CPU load, plus a fixed monitor add-on for desktops,
//! plus (when charging) the measured charge rate ÷ charger efficiency.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PcKind {
    Laptop,
    Desktop,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerProfile {
    pub kind: PcKind,
    pub idle_w: f64,
    pub load_w: f64,
    /// Added on desktops for the monitor (laptop screens are included in idle/load).
    pub monitor_w: f64,
    /// Charger efficiency used to turn the battery's charge rate into wall power (0–1].
    pub charger_efficiency: f64,
}

impl PowerProfile {
    /// Defaults from the spec: laptop idle 8 W / load 45 W; desktop idle 60 W / load 250 W.
    pub fn defaults(kind: PcKind) -> Self {
        match kind {
            PcKind::Laptop => Self { kind, idle_w: 8.0, load_w: 45.0, monitor_w: 0.0, charger_efficiency: 0.9 },
            PcKind::Desktop => Self { kind, idle_w: 60.0, load_w: 250.0, monitor_w: 25.0, charger_efficiency: 0.9 },
        }
    }
}

/// Estimated wall watts. `cpu` is 0–1; `charge_w` is the battery's measured charge rate.
pub fn estimate_watts(p: &PowerProfile, cpu: f64, charge_w: Option<f64>) -> f64 {
    let cpu = cpu.clamp(0.0, 1.0);
    let base = p.idle_w + (p.load_w - p.idle_w).max(0.0) * cpu;
    let monitor = if p.kind == PcKind::Desktop { p.monitor_w } else { 0.0 };
    let eff = p.charger_efficiency.clamp(0.1, 1.0);
    let charging = charge_w.map(|c| c.max(0.0) / eff).unwrap_or(0.0);
    base + monitor + charging
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn laptop_idle_and_full_load() {
        let p = PowerProfile::defaults(PcKind::Laptop);
        assert_eq!(estimate_watts(&p, 0.0, None), 8.0);
        assert_eq!(estimate_watts(&p, 1.0, None), 45.0);
        assert!((estimate_watts(&p, 0.5, None) - 26.5).abs() < 1e-9);
    }

    #[test]
    fn desktop_adds_monitor() {
        let p = PowerProfile::defaults(PcKind::Desktop);
        assert_eq!(estimate_watts(&p, 0.0, None), 85.0);
    }

    #[test]
    fn charging_adds_charge_rate_over_efficiency() {
        let p = PowerProfile::defaults(PcKind::Laptop);
        assert!((estimate_watts(&p, 0.0, Some(27.0)) - (8.0 + 30.0)).abs() < 1e-9);
    }

    #[test]
    fn cpu_is_clamped() {
        let p = PowerProfile::defaults(PcKind::Laptop);
        assert_eq!(estimate_watts(&p, 3.0, None), 45.0);
        assert_eq!(estimate_watts(&p, -1.0, None), 8.0);
    }
}
