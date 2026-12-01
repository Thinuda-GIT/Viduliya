/** Icon keys stored in the database → lucide components. Unknown keys fall back to Zap. */
import {
  AirVent, BatteryCharging, Blend, BookOpen, Briefcase, CircleDot, Coffee, CookingPot, Droplets, Fan, Gamepad2, Globe,
  Lamp, Laptop, Lightbulb, Microwave, Monitor, Moon, Plug, Refrigerator, Router, Shirt, ShowerHead, Smartphone, Tv,
  WashingMachine, Zap, type LucideIcon,
} from "lucide-react";

export const ICONS: Record<string, LucideIcon> = {
  laptop: Laptop, monitor: Monitor, fan: Fan, lightbulb: Lightbulb, lamp: Lamp, tv: Tv, router: Router,
  smartphone: Smartphone, refrigerator: Refrigerator, "air-vent": AirVent, "cooking-pot": CookingPot, coffee: Coffee,
  shirt: Shirt, "washing-machine": WashingMachine, droplets: Droplets, "shower-head": ShowerHead, microwave: Microwave,
  blend: Blend, plug: Plug, zap: Zap, briefcase: Briefcase, "book-open": BookOpen, "gamepad-2": Gamepad2, globe: Globe,
  "battery-charging": BatteryCharging, moon: Moon, "circle-dot": CircleDot,
};

/** Icons offered when choosing a device icon. */
export const DEVICE_ICON_KEYS = [
  "laptop", "monitor", "fan", "lightbulb", "lamp", "tv", "router", "smartphone", "refrigerator", "air-vent",
  "cooking-pot", "coffee", "shirt", "washing-machine", "droplets", "shower-head", "microwave", "blend", "plug", "zap",
];

export const iconFor = (key: string): LucideIcon => ICONS[key] ?? Zap;
