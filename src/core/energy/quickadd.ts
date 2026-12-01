/**
 * One-line quick add: "Laptop 2h", "fan 30 min", "AC 1h30m", "kettle 0.1 h".
 * The session ends now and started `minutes` ago.
 */

export interface QuickAdd {
  query: string;
  minutes: number;
}

const UNIT = String.raw`(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)`;
const PART = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*${UNIT}(?![a-z])`, "gi");
/** Trailing duration such as "2h", "1 h 30 min", "1h30m", "1h30". */
const TAIL = new RegExp(String.raw`\s+(?:for\s+)?((?:\d+(?:\.\d+)?\s*${UNIT}\s*)+|\d+\s*h\s*\d+)\s*$`, "i");

export function parseQuickAdd(text: string): QuickAdd | null {
  const t = text.trim();
  const m = t.match(TAIL);
  if (!m) return null;
  const query = t.slice(0, m.index).trim();
  if (!query) return null;
  let minutes = 0;
  const dur = m[1];
  const hm = dur.match(/^(\d+)\s*h\s*(\d+)$/i);
  if (hm) minutes = Number(hm[1]) * 60 + Number(hm[2]);
  else {
    for (const p of dur.matchAll(PART)) minutes += p[2].toLowerCase().startsWith("h") ? Number(p[1]) * 60 : Number(p[1]);
  }
  if (!(minutes > 0) || minutes > 7 * 24 * 60) return null;
  return { query, minutes: Math.round(minutes * 100) / 100 };
}

/** Best device match for a typed name: exact, then prefix, then word prefix, then substring. */
export function matchByName<T extends { name: string }>(query: string, items: T[]): T | null {
  const q = query.toLowerCase().trim();
  if (!q) return null;
  const lower = items.map((i) => ({ i, n: i.name.toLowerCase() }));
  return (
    lower.find((x) => x.n === q)?.i ??
    lower.find((x) => x.n.startsWith(q))?.i ??
    lower.find((x) => x.n.split(/[\s/(),-]+/).some((w) => w.startsWith(q)))?.i ??
    lower.find((x) => x.n.includes(q))?.i ??
    null
  );
}
