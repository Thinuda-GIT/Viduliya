# Updating electricity rates

PUCSL publishes tariff decisions as PDFs at <https://www.pucsl.gov.lk/end-user-tariff-decisions/>.
There is no API, and the app never scrapes PDFs. Rates are changed by editing one JSON file.

## When PUCSL announces a change

1. **Read the decision.** Note the effective date and every domestic and D-TOU rate, block
   limit and fixed charge. Cross-check the above-180 band with a Sri Lankan bill calculator,
   because the PDF tables do not extract cleanly.
2. **Close the old version.** In `tariffs/lk-tariffs.json`, set the current version's
   `effectiveTo` to the day *before* the new effective date. Never edit its rates: old
   sessions are priced with the version that was in force at the time.
3. **Add the new version.** Copy the old entry, give it a new `id` such as
   `lk-domestic-2027-01-15`, set `effectiveFrom` to the new date and `effectiveTo` to `null`,
   then enter the new rates. Do the same for `domestic_tou` if it changed.
4. **Update `updatedAt`** at the top of the file.
5. **Add acceptance figures.** Work out the bill for 30, 31, 60, 61, 90, 100, 120, 150, 180,
   181 and 200 units by hand (or from the PUCSL worked examples), and add a test case for the
   new version in `src/core/tariff/engine.test.ts`. Leave the old cases in
   `src/core/tariff/acceptance.ts` alone: they guard the old version.
6. **Run the tests.**

   ```powershell
   npm test
   ```

7. **Check against a real bill** for the new period if you have one.
8. **Publish.** Commit and push to `main`. Installed copies of Viduli fetch
   `https://raw.githubusercontent.com/<owner>/<repo>/main/tariffs/lk-tariffs.json` at launch and
   once a day (release builds know the repository from `VITE_REPO`, set by the release
   workflow). Each app accepts the file only if it passes the schema, the acceptance figures,
   keeps every existing version and is not older than its bundled copy. Users then see
   "Rates updated, effective <date>".
9. **Tag a release** (`git tag v0.9.1 && git push --tags`) so new installs bundle the new file.

Until the new file is published, users can paste the change in Settings → Tariff data →
Edit manually, and use "Reset to official" afterwards.

The weekly "PUCSL tariff watch" workflow opens an issue when the PUCSL decisions page shows a
link it hasn't seen, as a reminder to do the steps above. Its first run only records the
links that already exist.

## Field reference

| Field | Meaning |
| --- | --- |
| `bands[].maxMonthlyKwh` | The band applies when the month's units are ≤ this. `null` = everything above. |
| `blocks[].upToKwh` | Upper limit of the block within the band. `null` = unbounded. |
| `blocks[].rate` | Rs/kWh for units in this block. |
| `blocks[].fixedCharge` | Monthly fixed charge if this is the highest block reached. `null` = use the nearest lower block's. |
| `levies[].rate` | SSCL rate, applied as `(energy + fixed) × rate ÷ (1 − rate)`. |
| `periods[]` | D-TOU windows in `Asia/Colombo` time; one may wrap midnight. |
