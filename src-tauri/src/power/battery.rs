//! Battery readings via starship-battery. On battery, the discharge rate is a real
//! measurement of what the computer draws (Measured).

use starship_battery::units::power::watt;
use starship_battery::{Battery, Manager, State};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BatteryReading {
    pub present: bool,
    /// Running on battery (discharging).
    pub discharging: bool,
    pub charging: bool,
    /// Sum of all batteries' energy rate, in watts (magnitude).
    pub rate_w: f64,
}

pub struct BatteryReader {
    manager: Option<Manager>,
    batteries: Vec<Battery>,
    enumerated_at: Option<Instant>,
}

impl BatteryReader {
    pub fn new() -> Self {
        Self { manager: Manager::new().ok(), batteries: Vec::new(), enumerated_at: None }
    }

    /// Read the batteries. Re-enumerates once a minute (batteries can be hot-swapped);
    /// otherwise just refreshes the known ones, which is cheap.
    pub fn read(&mut self) -> BatteryReading {
        let Some(manager) = &self.manager else { return BatteryReading::default() };
        let stale = self.enumerated_at.map_or(true, |t| t.elapsed() > Duration::from_secs(60));
        if stale {
            self.batteries = manager
                .batteries()
                .map(|it| it.filter_map(Result::ok).collect())
                .unwrap_or_default();
            self.enumerated_at = Some(Instant::now());
        } else {
            for b in &mut self.batteries {
                let _ = manager.refresh(b);
            }
        }
        if self.batteries.is_empty() {
            return BatteryReading::default();
        }
        let mut r = BatteryReading { present: true, ..Default::default() };
        for b in &self.batteries {
            r.rate_w += b.energy_rate().get::<watt>().abs() as f64;
            match b.state() {
                State::Discharging => r.discharging = true,
                State::Charging => r.charging = true,
                _ => {}
            }
        }
        // A machine is "on battery" only if nothing is charging.
        if r.charging {
            r.discharging = false;
        }
        r
    }
}
