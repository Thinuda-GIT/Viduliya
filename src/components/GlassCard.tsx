import { motion, type HTMLMotionProps } from "framer-motion";
import type { ReactNode } from "react";

interface Props extends Omit<HTMLMotionProps<"section">, "title" | "children"> {
  title?: ReactNode;
  /** Right side of the header (badges, buttons). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Frosted glass card with spring entry. */
export function GlassCard({ title, action, children, className = "", ...rest }: Props) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 26 }}
      className={`glass p-5 ${className}`}
      {...rest}
    >
      {(title || action) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </motion.section>
  );
}
