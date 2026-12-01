/** Drifting aurora background (stops when prefers-reduced-motion is set; see styles.css). */
export function Aurora() {
  return (
    <>
      <div className="aurora-base" aria-hidden />
      <div className="aurora" aria-hidden>
        <span className="b1" />
        <span className="b2" />
        <span className="b3" />
      </div>
    </>
  );
}
