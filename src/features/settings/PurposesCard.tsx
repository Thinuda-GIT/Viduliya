/** Add, rename, recolour and archive purposes (section 3.2). */
import { Archive, ArchiveRestore, Plus } from "lucide-react";
import { useState } from "react";
import { useAction, usePurposes } from "@/app/data";
import { Button, Input } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";

export function PurposesCard() {
  const purposes = usePurposes().data ?? [];
  const act = useAction();
  const [name, setName] = useState("");

  const add = async () => {
    const n = name.trim();
    if (!n) return;
    await act((r) => r.createPurpose({
      name: n, color: "#22D3EE", icon: "circle-dot", isDefault: false,
      sortOrder: Math.max(0, ...purposes.map((p) => p.sortOrder)) + 1, archived: false,
    }), `Added "${n}"`);
    setName("");
  };

  return (
    <GlassCard title="Purposes" className="xl:col-span-2">
      <p className="mb-4 text-sm text-muted">Every session belongs to one purpose. Archived purposes stay on old sessions but aren't offered for new ones.</p>
      <ul className="grid gap-2 md:grid-cols-2">
        {purposes.map((p) => (
          <li key={p.id} className={`flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1.5 ${p.archived ? "opacity-55" : ""}`}>
            <input type="color" aria-label={`Colour for ${p.name}`} value={p.color}
              onChange={(e) => act((r) => r.updatePurpose(p.id, { color: e.target.value }))}
              className="h-7 w-7 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0" />
            <input aria-label={`Name of ${p.name}`} defaultValue={p.name}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== p.name) void act((r) => r.updatePurpose(p.id, { name: v }), "Purpose renamed"); }}
              className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1 text-sm outline-none focus:bg-surface-strong" />
            <Button aria-label={p.archived ? `Restore ${p.name}` : `Archive ${p.name}`} title={p.archived ? "Restore" : "Archive"}
              onClick={() => act((r) => r.updatePurpose(p.id, { archived: !p.archived }))} className="!px-2 !py-1">
              {p.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
            </Button>
          </li>
        ))}
      </ul>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Input aria-label="New purpose name" placeholder="New purpose, e.g. Ironing for the shop" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" disabled={!name.trim()}><Plus size={15} aria-hidden /> Add</Button>
      </form>
    </GlassCard>
  );
}
