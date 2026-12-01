//! This-PC power monitor.
//!
//! - `battery`: discharge rate on battery → Measured.
//! - `estimate`: idle/load model on AC → Estimated.
//! - `foreground`: opt-in executable name and idle time.
//! - `minutes`: 2 s samples → per-minute energy (trapezoid, 30 s gap rule).
//! - `sampler`: the 2 s loop and events.

pub mod battery;
pub mod estimate;
pub mod foreground;
pub mod minutes;
pub mod sampler;
