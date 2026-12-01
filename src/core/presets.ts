/**
 * Appliance preset library (section 3.1). "Typical values. Check the label on your device."
 * Default watts are the middle of each typical range.
 */

export interface Preset {
  key: string;
  name: string;
  icon: string;
  category: string;
  /** Typical range, shown to the user. */
  minW: number;
  maxW: number;
  /** Middle of the range. */
  defaultW: number;
  /** 0–1. */
  dutyCycle: number;
  /** Name of the default purpose. */
  purpose: string;
  maxSessionHours: number;
}

const p = (key: string, name: string, icon: string, category: string, minW: number, maxW: number, dutyCycle: number, purpose: string, maxSessionHours = 12): Preset => ({
  key, name, icon, category, minW, maxW, defaultW: (minW + maxW) / 2, dutyCycle, purpose, maxSessionHours,
});

export const PRESETS: Preset[] = [
  p("laptop", "Laptop", "laptop", "Computing", 45, 65, 1, "Work"),
  p("desktop", "Desktop PC + monitor", "monitor", "Computing", 150, 400, 1, "Work"),
  p("ceiling-fan", "Ceiling fan", "fan", "Cooling", 60, 75, 1, "Cooling", 16),
  p("table-fan", "Table / pedestal fan", "fan", "Cooling", 40, 60, 1, "Cooling", 16),
  p("led-bulb", "LED bulb", "lightbulb", "Lighting", 9, 12, 1, "Lighting", 16),
  p("led-tube", "LED tube light", "lamp", "Lighting", 18, 20, 1, "Lighting", 16),
  p("tv", "LED TV (32–43 inch)", "tv", "Entertainment", 50, 100, 1, "Entertainment"),
  p("router", "Wi-Fi router", "router", "Networking", 8, 12, 1, "Browsing", 48),
  p("charger", "Phone charger", "smartphone", "Charging", 10, 25, 1, "Charging", 6),
  p("fridge", "Refrigerator", "refrigerator", "Kitchen", 100, 250, 0.4, "Other", 48),
  p("ac", "Air conditioner, 12,000 BTU inverter", "air-vent", "Cooling", 900, 1200, 0.6, "Cooling", 16),
  p("rice-cooker", "Rice cooker", "cooking-pot", "Kitchen", 500, 700, 1, "Cooking", 3),
  p("kettle", "Electric kettle", "coffee", "Kitchen", 1500, 2000, 1, "Cooking", 1),
  p("iron", "Clothes iron", "shirt", "Laundry", 1000, 1200, 0.7, "Laundry", 3),
  p("washing-machine", "Washing machine", "washing-machine", "Laundry", 400, 500, 1, "Laundry", 4),
  p("pump", "Water pump (1 HP)", "droplets", "Water", 750, 750, 1, "Other", 3),
  p("shower", "Instant shower heater", "shower-head", "Water heating", 3000, 4500, 1, "Water heating", 2),
  p("microwave", "Microwave oven", "microwave", "Kitchen", 1000, 1200, 1, "Cooking", 1),
  p("blender", "Blender", "blend", "Kitchen", 350, 500, 1, "Cooking", 1),
];

export const PRESET_NOTE = "Typical values. Check the label on your device.";

/** Default purposes (section 3.2). Mirrors the seed rows in src-tauri/migrations/0001_init.sql. */
export const DEFAULT_PURPOSES: { name: string; color: string; icon: string }[] = [
  { name: "Work", color: "#22D3EE", icon: "briefcase" },
  { name: "Study", color: "#818CF8", icon: "book-open" },
  { name: "Entertainment", color: "#F472B6", icon: "tv" },
  { name: "Gaming", color: "#A78BFA", icon: "gamepad-2" },
  { name: "Browsing", color: "#60A5FA", icon: "globe" },
  { name: "Cooking", color: "#FB923C", icon: "cooking-pot" },
  { name: "Cooling", color: "#2DD4BF", icon: "fan" },
  { name: "Lighting", color: "#FDE047", icon: "lightbulb" },
  { name: "Laundry", color: "#93C5FD", icon: "shirt" },
  { name: "Water heating", color: "#F87171", icon: "shower-head" },
  { name: "Charging", color: "#34D399", icon: "battery-charging" },
  { name: "Idle", color: "#94A3B8", icon: "moon" },
  { name: "Other", color: "#CBD5E1", icon: "circle-dot" },
];

/** Default app rules. Mirrors src-tauri/migrations/0003_app_rules.sql. */
export const DEFAULT_APP_RULES: [string, string][] = [
  ["code.exe", "Work"], ["winword.exe", "Work"], ["excel.exe", "Work"], ["powerpnt.exe", "Work"],
  ["outlook.exe", "Work"], ["teams.exe", "Work"], ["ms-teams.exe", "Work"], ["zoom.exe", "Work"],
  ["vlc.exe", "Entertainment"], ["spotify.exe", "Entertainment"], ["netflix.exe", "Entertainment"],
  ["steam.exe", "Gaming"], ["epicgameslauncher.exe", "Gaming"],
  ["chrome.exe", "Browsing"], ["msedge.exe", "Browsing"], ["firefox.exe", "Browsing"], ["brave.exe", "Browsing"], ["opera.exe", "Browsing"],
];
