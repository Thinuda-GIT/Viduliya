/**
 * Zod schema and TypeScript types for the tariff data file (tariffs/lk-tariffs.json).
 *
 * This is the ONLY place that knows the shape of tariff data. Tariff *numbers* never
 * appear in code: they live in the JSON file, which is validated with this schema
 * whether it is bundled or fetched from the remote copy.
 */
import { z } from "zod";

/** "YYYY-MM-DD" calendar date (interpreted in Asia/Colombo). */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
/** "HH:MM" 24-hour clock time. */
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");

export const levySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** gross_up: levy = base × rate ÷ (1 − rate), i.e. the levy is rate of the *gross* bill. */
  method: z.literal("gross_up"),
  rate: z.number().min(0).lt(1),
  defaultOn: z.boolean(),
});

export const blockSchema = z.object({
  /** Upper limit of this block in kWh; null = unbounded. */
  upToKwh: z.number().positive().nullable(),
  /** Energy charge in Rs/kWh for units falling in this block. */
  rate: z.number().nonnegative(),
  /** Monthly fixed charge if this is the highest block reached; null = use nearest lower block. */
  fixedCharge: z.number().nonnegative().nullable(),
});

export const bandSchema = z.object({
  /** The band applies when monthly units ≤ this value; null = everything above. */
  maxMonthlyKwh: z.number().positive().nullable(),
  blocks: z.array(blockSchema).min(1),
});

const tariffBase = {
  id: z.string(),
  category: z.string(),
  name: z.string(),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.nullable(),
  source: z.string().optional(),
  sourceUrl: z.string().url().optional(),
};

export const bandedTariffSchema = z.object({
  ...tariffBase,
  type: z.literal("banded_block"),
  bands: z.array(bandSchema).min(1),
});

export const touPeriodSchema = z.object({
  name: z.string(),
  from: hhmm,
  to: hhmm,
  rate: z.number().nonnegative(),
});

export const touTariffSchema = z.object({
  ...tariffBase,
  type: z.literal("time_of_use"),
  timezone: z.string(),
  fixedCharge: z.number().nonnegative(),
  periods: z.array(touPeriodSchema).min(1),
});

export const tariffSchema = z.discriminatedUnion("type", [bandedTariffSchema, touTariffSchema]);

export const tariffFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    country: z.string(),
    currency: z.string(),
    updatedAt: isoDate,
    levies: z.array(levySchema),
    tariffs: z.array(tariffSchema).min(1),
  })
  .superRefine((file, ctx) => {
    // Structural checks the type system cannot express.
    file.tariffs.forEach((t, ti) => {
      if (t.type !== "banded_block") return;
      const last = t.bands[t.bands.length - 1];
      if (last.maxMonthlyKwh !== null) {
        ctx.addIssue({ code: "custom", path: ["tariffs", ti, "bands"], message: "Last band must be unbounded (maxMonthlyKwh: null)" });
      }
      t.bands.forEach((band, bi) => {
        let prev = 0;
        band.blocks.forEach((b, ki) => {
          const isLast = ki === band.blocks.length - 1;
          if (b.upToKwh === null && !isLast) {
            ctx.addIssue({ code: "custom", path: ["tariffs", ti, "bands", bi, "blocks", ki], message: "Only the last block may be unbounded" });
          }
          if (b.upToKwh !== null && b.upToKwh <= prev) {
            ctx.addIssue({ code: "custom", path: ["tariffs", ti, "bands", bi, "blocks", ki], message: "Block limits must increase" });
          }
          if (b.upToKwh !== null) prev = b.upToKwh;
        });
        if (band.blocks[0].fixedCharge === null) {
          // Allowed (e.g. 61–180 band first block), but some block must define a fixed charge.
          if (band.blocks.every((b) => b.fixedCharge === null)) {
            ctx.addIssue({ code: "custom", path: ["tariffs", ti, "bands", bi], message: "Band needs at least one fixed charge" });
          }
        }
      });
    });
  });

export type Levy = z.infer<typeof levySchema>;
export type Block = z.infer<typeof blockSchema>;
export type Band = z.infer<typeof bandSchema>;
export type BandedTariff = z.infer<typeof bandedTariffSchema>;
export type TouPeriod = z.infer<typeof touPeriodSchema>;
export type TouTariff = z.infer<typeof touTariffSchema>;
export type Tariff = z.infer<typeof tariffSchema>;
export type TariffFile = z.infer<typeof tariffFileSchema>;

/** Parse and validate unknown JSON as a tariff file. Throws a ZodError on failure. */
export function parseTariffFile(json: unknown): TariffFile {
  return tariffFileSchema.parse(json);
}
