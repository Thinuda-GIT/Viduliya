import { describe, expect, it } from "vitest";
import en from "./en.json";
import si from "./si.json";
import ta from "./ta.json";

type Tree = { [k: string]: string | Tree };
const flat = (t: Tree, p = ""): Record<string, string> =>
  Object.entries(t).reduce((o, [k, v]) => (typeof v === "string" ? { ...o, [p + k]: v } : { ...o, ...flat(v, `${p}${k}.`) }), {});
const vars = (s: string) => [...s.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();

describe.each([["si", si], ["ta", ta]])("%s translation", (_, lang) => {
  const E = flat(en as Tree);
  const L = flat(lang as Tree);
  it("has every English key and nothing extra", () => {
    expect(Object.keys(L).sort()).toEqual(Object.keys(E).sort());
  });
  it("keeps the same {{placeholders}}", () => {
    for (const k of Object.keys(E)) expect(vars(L[k] ?? ""), k).toEqual(vars(E[k]));
  });
});
