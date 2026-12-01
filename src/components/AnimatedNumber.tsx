import { animate, useMotionValue, useMotionValueEvent } from "framer-motion";
import { useEffect, useState } from "react";

/** Number that animates to its new value; `format` renders it (tabular numerals). */
export function AnimatedNumber({ value, format, className = "" }: { value: number; format(v: number): string; className?: string }) {
  const mv = useMotionValue(value);
  const [shown, setShown] = useState(value);
  useMotionValueEvent(mv, "change", setShown);
  useEffect(() => {
    // Ease-out tween, not a spring: a spring overshoots and would briefly show a wrong amount.
    const c = animate(mv, value, { duration: 0.45, ease: "easeOut" });
    return c.stop;
  }, [mv, value]);
  return <span className={`tnum ${className}`}>{format(shown)}</span>;
}
