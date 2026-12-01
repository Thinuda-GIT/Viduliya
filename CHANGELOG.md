# Changelog

All notable changes follow [Semantic Versioning](https://semver.org/).

## [0.9.0] – Phase 4: installer, updates and polish

- Windows installers: NSIS (per-user, no admin) and MSI, with the WebView2 bootstrapper and licence page.
- Code signing in CI through Azure Trusted Signing or a .pfx certificate (scripts/sign.ps1); release workflow builds a draft GitHub Release with latest.json.
- Auto-update: checks at launch and daily, shows release notes, installs only on click.
- Online rate updates: daily download of tariffs/lk-tariffs.json from the repo, vetted by schema and acceptance figures; Settings → Tariff data with check, manual edit and reset.
- Weekly PUCSL tariff watch workflow that opens a reminder issue.
- Start with Windows (off by default, starts in the tray).
- Backup and restore as one JSON file; sessions CSV export with tariff version per row.
- Sinhala and Tamil for navigation, Dashboard, Devices, Bill & Tariff, Settings basics and onboarding; language choice in onboarding.

## [0.3.0] – Phase 3: live This-PC monitor, tray, Insights, notifications

- Rust sampler every 2 s: battery discharge rate on battery (Measured), idle/load CPU model on AC (Estimated), charge rate ÷ charger efficiency while charging.
- Per-minute energy in Rust (trapezoid, 30 s sleep-gap rule, split at minute boundaries; a minute is Measured only if all of it was). Minutes fold into "This PC" sessions; raw samples kept 24 h in memory.
- Calibration wizard: 2 min idle + 2 min built-in load test on battery.
- Opt-in foreground-app tagging (executable name only) with editable app → purpose rules; 5 min without input = Idle.
- Tray icon with live tooltip, mini-window (created on first click), timer menu, Pause tracking, Quit; closing hides to the tray.
- Notifications: price cliff ahead, forgotten timers, optional daily summary.
- Insights: date ranges, daily cost by purpose, top devices, hour × weekday heatmap, this vs. last cycle, tips.
- Meter readings: tracked vs. metered, Untracked slice, and projections use metered units when readings cover the cycle.
- First-run onboarding (welcome, tariff, This PC, devices).
- Background drift pauses when the window isn't in front (it was the main GPU cost).

## [0.2.0] – Phase 2: devices, purposes and sessions

- Appliance preset library (19 presets, mid-range watts, duty cycles) and custom devices; edit and archive.
- Purposes: 13 defaults plus add, rename, recolour and archive.
- Live timers that survive restarts and sleep (only the start time is stored), with a "forgot to stop?" warning.
- Manual entry (start + duration or end), one-line quick add ("Laptop 2h") and a what-if calculator.
- Recurring schedules (daily or chosen weekdays, all day for always-on devices); deleting a day skips it.
- Dashboard: ticking spend today, load sparkline, projected bill, band meter with price cliffs, running timers, cost by purpose.
- History: sessions by day with filters, edit, delete and bulk re-tag.
- Session pricing: average-rate (default), marginal and rate-now, per billing cycle.
- Migration 2: schedule links on sessions. Repository tests run the real migrations on SQLite.

## [0.1.0] – Phase 1: foundation and tariff engine

- Tauri 2 + React 18 + TypeScript shell with custom title bar and Mica/Acrylic window effect.
- "Night-grid glass" design system with dark and light themes and reduced-motion support.
- SQLite database with versioned migrations for the full section 6 schema; default purposes seeded.
- `tariffs/lk-tariffs.json` (PUCSL domestic and D-TOU, effective 11 May 2026) validated with zod.
- Pure tariff engine: banded-block bills, SSCL, D-TOU splitting, cost attribution, cycle splitting at tariff changes.
- Unit tests for every section 4.5 acceptance case.
- Bill & Tariff screen: tariff tables, itemised bill calculator, price-cliff chart.
- Settings: theme, language, tariff, SSCL, billing cycle day, pro-rating.
