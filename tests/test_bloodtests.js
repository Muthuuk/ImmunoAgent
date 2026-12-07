/* Tests for the shared blood-test reader: node tests/test_bloodtests.js */
const assert = require("assert");
const BT = require("../js/bloodtests.js");

// 1. A typical NHS-style full blood count, as text rebuilt from a PDF (columns separated by spaces)
const fbc = `FULL BLOOD COUNT
Haemoglobin   104   g/L   (120 - 150)   L
White cell count   6.2   x10^9/L   (4.0 - 11.0)
Platelets   412   x10^9/L   150 - 400   H
MCV   74   fL   80-100
MCH   23   pg   27 - 32
MCHC   310   g/L   320-360
Neutrophils   62 %
Neutrophils   3.9   x10^9/L   2.0-7.5
Lymphocytes  1.8 10*9/L 1.0 - 4.0
Serum ferritin   8   ug/L   15 - 150
HbA1c   44   mmol/mol`;
let r = BT.parse(fbc, "haematrust");
assert.strictEqual(r.hb.value, 104); assert.deepStrictEqual(r.hb.labRange, [120, 150]);
assert.strictEqual(r.wbc.value, 6.2);
assert.strictEqual(r.plt.value, 412); assert.deepStrictEqual(r.plt.labRange, [150, 400]);
assert.strictEqual(r.mcv.value, 74); assert.strictEqual(r.mch.value, 23, "MCHC must not be read as MCH");
assert.strictEqual(r.neut.value, 3.9, "the percentage line is skipped, the count is used");
assert.strictEqual(r.lymph.value, 1.8, "10*9/L is unit text, not the result");
assert.strictEqual(r.ferritin.value, 8); assert.deepStrictEqual(r.ferritin.labRange, [15, 150]);
assert.ok(!r.hba1c, "HbA1c is not part of HaemaTrust's list");
assert.ok(!r.hb.line.includes("A1c"), "HbA1c line must not be read as haemoglobin");

// 2. Typed in one line, with commas, in everyday short names
r = BT.parse("Hb 118, ferritin 12, CRP 25; eGFR >90, potassium 6.4", "ibd-sentinel");
assert.strictEqual(r.hb.value, 118); assert.strictEqual(r.ferritin.value, 12); assert.strictEqual(r.crp.value, 25);
assert.strictEqual(r.egfr.value, 90); assert.strictEqual(r.egfr.sign, ">"); assert.strictEqual(r.k.value, 6.4);

// 3. Unit conversions: US units and an HbA1c percentage
r = BT.parse("Hemoglobin 11.2 g/dL\nCreatinine 1.4 mg/dL\nHbA1c 6.5 %\nGlucose 126 mg/dL\nCholesterol 200 mg/dL\nHDL cholesterol 1.2 mmol/L", null);
assert.strictEqual(r.hb.value, 112);
assert.strictEqual(r.creat.value, 124);                       // 1.4 x 88.4
assert.strictEqual(r.hba1c.value, 48);                         // (6.5 - 2.15) x 10.929 = 47.5 -> 48
assert.strictEqual(r.glucose.value, 7);                        // 126 x 0.0555
assert.strictEqual(r.chol.value, 5.2);
assert.ok(r.hb.convNote.includes("g/dl"));
r = BT.parse("Glycated haemoglobin (HbA1c) 53 mmol/mol\nHaemoglobin A1c 53", null);
assert.strictEqual(r.hba1c.value, 53); assert.ok(!r.hb, "haemoglobin A1c is HbA1c");

// 4. Explaining: ranges, sex, urgency
const P = { sex: "f", age: 46 };
let x = BT.explain("hb", { value: 104, labRange: [120, 150] }, P);
assert.strictEqual(x.status, "out"); assert.strictEqual(x.side, "low"); assert.ok(x.rangeText.includes("from your report")); assert.ok(/anaemia/.test(x.meaning));
x = BT.explain("hb", { value: 118 }, { sex: "f" });
assert.strictEqual(x.status, "slight");
x = BT.explain("hb", { value: 135 }, {});                       // no sex given: wide adult range, in range for both
assert.strictEqual(x.status, "ok");
x = BT.explain("hb", { value: 125 }, {});                       // fine for a woman, low for a man -> flagged gently
assert.strictEqual(x.status, "slight");
x = BT.explain("hb", { value: 62 }, P);
assert.strictEqual(x.status, "urgent"); assert.ok(/today/.test(x.todo)); assert.strictEqual(x.old, false);
x = BT.explain("k", { value: 6.4 }, {});
assert.strictEqual(x.status, "urgent"); assert.ok(/999/.test(x.meaning + x.todo));
x = BT.explain("k", { value: 5.4 }, {});
assert.strictEqual(x.status, "slight");
x = BT.explain("crp", { value: 3 }, {});
assert.strictEqual(x.status, "ok"); assert.ok(x.rangeText.startsWith("below 5"));
x = BT.explain("crp", { value: 140 }, {});
assert.strictEqual(x.status, "urgent");
x = BT.explain("neut", { value: 0.3 }, {});
assert.strictEqual(x.status, "urgent"); assert.ok(/38C/.test(x.todo));

assert.strictEqual(BT.explain("ferritin", { value: 8, labRange: [15, 150] }, {}).status, "out", "8 is about half of 15: clearly low");
assert.strictEqual(BT.explain("mcv", { value: 74 }, {}).status, "slight");

// 5. Banded tests: eGFR (including ">90"), HbA1c, vitamin D
assert.strictEqual(BT.explain("egfr", { value: 90, sign: ">" }, {}).label, "Normal");
assert.strictEqual(BT.explain("egfr", { value: 72 }, {}).status, "ok");
assert.strictEqual(BT.explain("egfr", { value: 52 }, {}).status, "slight");
assert.strictEqual(BT.explain("egfr", { value: 25 }, {}).status, "out");
assert.strictEqual(BT.explain("egfr", { value: 12 }, {}).status, "urgent");
assert.strictEqual(BT.explain("hba1c", { value: 44 }, {}).status, "slight");
assert.strictEqual(BT.explain("hba1c", { value: 58 }, {}).label, "In the diabetes range");
assert.strictEqual(BT.explain("vitd", { value: 22 }, {}).status, "out");

// 6. INR with and without warfarin; PSA by age and sex; HLA-B27
assert.strictEqual(BT.explain("inr", { value: 2.5 }, { warfarin: true }).status, "ok");
assert.strictEqual(BT.explain("inr", { value: 2.5 }, {}).status, "out");
x = BT.explain("inr", { value: 3.6 }, { warfarin: true });
assert.strictEqual(x.side, "high"); assert.ok(/anticoagulant clinic/.test(x.todo));
assert.strictEqual(BT.explain("inr", { value: 6 }, { warfarin: true }).status, "urgent");
assert.strictEqual(BT.explain("psa", { value: 4.2 }, { sex: "m", age: 67 }).status, "out");
assert.strictEqual(BT.explain("psa", { value: 4.2 }, { sex: "m", age: 74 }).status, "ok");
assert.strictEqual(BT.explain("psa", { value: 4.2 }, { sex: "f" }).status, "info");
r = BT.parse("HLA-B27   Positive\nHLA B27 not detected", "spa-sentinel");
assert.strictEqual(r.hlab27.posneg, "pos");
assert.strictEqual(BT.explain("hlab27", r.hlab27, {}).status, "info");

// 7. Exclusions and safety of misread ranges
r = BT.parse("Creatinine clearance 85 mL/min\nUrine albumin:creatinine ratio 2.1\nCreatinine 95 umol/L (59-104)", "uroagent");
assert.strictEqual(r.creat.value, 95, "creatinine clearance and urine ratio are not blood creatinine");
r = BT.parse("Potassium 4.2 mmol/L 2023-2024", null);
assert.strictEqual(r.k.value, 4.2); assert.strictEqual(r.k.labRange, null, "a date-like pair is not a believable potassium range");
r = BT.parse("CRP 12 mg/L (<5)", null);
assert.deepStrictEqual(r.crp.labRange, [0, 5]);

// 8. Order: urgent first, then outside, then in range
const list = BT.explainAll({ hb: { value: 135 }, k: { value: 6.5 }, crp: { value: 30 } }, {});
assert.deepStrictEqual(list.map((y) => y.id), ["k", "crp", "hb"]);

// 9. Every app's example report reads every value it is meant to, and every test listed for an app exists
Object.entries(BT.DATA.apps).forEach(([app, ids]) => {
  ids.forEach((id) => assert.ok(BT.TESTS[id], `${app}: unknown test ${id}`));
  const ex = BT.EXAMPLES[app];
  assert.ok(ex, "example for " + app);
  const got = BT.parse(ex.text, app);
  const lines = ex.text.split("\n").length;
  assert.strictEqual(Object.keys(got).length, lines, `${app}: read ${Object.keys(got).length} of ${lines} example lines: ${Object.keys(got)}`);
  BT.explainAll(got, ex.person).forEach((y) => assert.ok(y.meaning && y.label, `${app}/${y.id} has words`));
});
// 10. Every catalogue test has plain-English words for what it is, and for low/high where they apply
Object.entries(BT.TESTS).forEach(([id, t]) => {
  assert.ok(t.what && t.name && t.aka.length, id);
  if (t.urgentBelow != null || t.urgentAbove != null) assert.ok(t.urgent, id + " urgent words");
  if (t.all || t.m) assert.ok(t.high, id + " high words");
});
console.log("Blood tests: all tests passed");

// 11. NHS App layout: the date comes before the result, and the same test can appear twice under different names
const nhsApp = `Alkaline phosphatase (ALP) in Serum 21 Oct 2026 73
U/L in range
C-reactive protein (CRP) [Mass/volume] in Serum 21 Oct 2026 126
mg/L out of range
Haemoglobin (g/L) 21 Oct 2026 71
g/L out of range
Mean corpuscular haemoglobin concentration (MCHC) 21 Oct 2026 322
Mean corpuscular haemoglobin (MCH) 21 Oct 2026 20.2
Haematocrit (Hct L/L) 21 Oct 2026 0.222
White blood cell (WBC) count 21 Oct 2026 15.12
10*9/L +1.3 increase in range
CRP 14 Feb 2026 32
mg/L -82 decrease out of range
Alanine Transaminase 20 Jul 2025 15
Albumin 20 Jul 2025 37
Alkaline Phosphatase 20 Jul 2025 111`;
r = BT.parse(nhsApp, null);
assert.strictEqual(r.hb.value, 71, "the day of the month (21) is not the result");
assert.strictEqual(r.crp.value, 126, "newest CRP is used");
assert.strictEqual(r.crp.dateLabel, "21 Oct 2026");
assert.deepStrictEqual(r.crp.others, [{ value: 32, date: "14 Feb 2026" }], "older CRP is kept to show");
assert.strictEqual(r.alp.value, 73, "21 Oct 2026 is newer than 20 Jul 2025");
assert.strictEqual(r.mch.value, 20.2, "MCHC is not MCH");
assert.strictEqual(r.hct.value, 0.222);
assert.strictEqual(r.wbc.value, 15.12);
assert.strictEqual(r.alt.value, 15); assert.strictEqual(r.albumin.value, 37);
x = BT.explain("crp", r.crp, {});
assert.ok(x.valueText.includes("21 Oct 2026") && x.earlier.includes("32") && x.earlier.includes("14 Feb 2026"));
// UK numeric dates are day/month/year
r = BT.parse("CRP 03/02/2026 40\nCRP 01/12/2026 12", null);
assert.strictEqual(r.crp.value, 12, "1 December is newer than 3 February");
// Photo-reading slips in dates: missing spaces, zero for the letter O
r = BT.parse("Haemoglobin (g/L) 210ct2026 71\nHaematocrit (Hct L/L) 21 0ct2026 0.222\nFerritin in Serum or Plasma 21 oct 2026 28.3", null);
assert.strictEqual(r.hb.value, 71); assert.strictEqual(r.hb.dateLabel, "21 Oct 2026");
assert.strictEqual(r.hct.value, 0.222); assert.strictEqual(r.ferritin.dateLabel, "21 Oct 2026");
// An urgent result from weeks ago says how old it is instead of "get advice today"
x = BT.explain("crp", { value: 126, dateLabel: "21 Oct 2026" }, { today: "2026-12-07" });
assert.strictEqual(x.status, "urgent"); assert.strictEqual(x.old, true);
assert.ok(/about 7 weeks ago/.test(x.todo) && /already acted/.test(x.todo), x.todo);
assert.ok(!/Get advice from your GP or NHS 111 today/.test(x.meaning), "urgent words are not repeated in the meaning");
x = BT.explain("crp", { value: 126, dateLabel: "1 Dec 2026" }, { today: "2026-12-07" });
assert.strictEqual(x.old, false); assert.ok(/today/.test(x.todo));
console.log("Blood tests: NHS App layout tests passed");
