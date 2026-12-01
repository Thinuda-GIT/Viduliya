# What Viduli measures, and what it estimates

Every number in the app carries a label: **Measured**, **Estimated** or **Calculated**.

| Figure | Label | Why |
| --- | --- | --- |
| This computer's watts, on battery | Measured | Windows reports the battery's discharge rate. (Phase 3) |
| This computer's watts, on AC power | Estimated | No sensor reports wall power. Viduli uses `idle W + (load W − idle W) × CPU load`, calibrated on battery if you run the wizard. (Phase 3) |
| Fan, fridge, AC, kettle and other appliances | Estimated | Software cannot see them. Energy = rated watts × duty cycle × time. Check the label on your device. |
| Appliances on a Shelly smart plug | Measured | The plug reports watts over your local network. (Phase 5, optional) |
| Rupees for a number of units | Calculated | Exact arithmetic on the PUCSL tariff in `tariffs/lk-tariffs.json`. |

## How the This-PC figures are made

- A sample every 2 seconds. Energy between samples uses the trapezoidal rule.
- A gap longer than 30 seconds (sleep, shutdown, paused tracking) adds **zero** energy. Viduli never fills in time it didn't see.
- A minute is labelled Measured only if every second of it was on battery. One second on AC makes the whole minute Estimated.
- On AC the default model is laptop 8 W idle / 45 W full load, desktop 60 W / 250 W plus 25 W for the monitor. The calibration wizard replaces the laptop numbers with your own battery measurements.
- While charging, the battery's charge rate ÷ charger efficiency (default 90%) is added, because that power also comes from the wall.
- Some laptops report a discharge rate of 0 or update it only every few seconds. Viduli then falls back to the estimate and labels it so.

## Why your total will differ from the meter

- You will not track every device, and standby loads add up.
- Rated watts are typical values; real draw varies with age, settings and voltage.
- Meter readings and bill dates rarely line up exactly with a calendar month.

Enter meter readings and Viduli shows tracked vs. metered units and the **untracked** gap.

## Tariff accuracy

The tariff engine is tested against the section 4.5 figures for the PUCSL tariff effective
11 May 2026. The official PDF does not extract cleanly, so the above-180 band was
cross-checked with independent bill calculators. **Compare with one real CEB/EDL or LECO
bill before relying on it.** Billing-cycle pro-rating is off by default for the same reason.
