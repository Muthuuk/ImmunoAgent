/* Unit tests for the ImmunoAgent rules and models. Run: node tests/test_model.js */
const assert = require("assert");
const M = require("../js/model.js");
// Warning-sign rule
assert.strictEqual(M.warningSigns(["a1"]).refer, false);
assert.strictEqual(M.warningSigns(["a1", "a2"]).refer, true);
// Worked example in the paper: about 48%
const r = M.pidRisk({ earSinus: 1, pneumonia: 1, lowIgG: 1, iv: 1, growth: 1, oralOK: 1 });
assert.ok(Math.abs(r.probability - 0.475) < 0.01, r.probability);
assert.strictEqual(r.level, "Moderate");
// Immunoglobulins
assert.strictEqual(M.immunoglobulins({ IgG: 4.1, IgA: 0.5, IgM: 0.3 }).lowIgG, true);
assert.strictEqual(M.immunoglobulins({ IgG: 3.5 }).urgency, "red");
assert.strictEqual(M.immunoglobulins({ IgG: 10, IgA: 2, IgM: 1 }).urgency, "green");
assert.strictEqual(M.immunoglobulins({ IgG: 10, IgA: 0.05, IgM: 1 }).urgency, "amber");
// ANA
assert.strictEqual(M.titreValue("1:640"), 640);
assert.strictEqual(M.interpretANA({ titre: "1:640", pattern: "AC-1", symptoms: ["joint", "rash", "ulcers"], organ: [], dsDNA: true, lowC3: true }).concern, "High");
assert.strictEqual(M.interpretANA({ titre: "1:160", pattern: "AC-2", symptoms: [], organ: [] }).concern, "Low");
assert.strictEqual(M.interpretANA({ titre: "1:80", pattern: "AC-4/5", symptoms: [], organ: ["urine"] }).colour, "red");
assert.strictEqual(M.interpretANA({ titre: "Negative", pattern: "AC-1", symptoms: ["joint"], organ: [] }).concern, "Low");
// Pre-treatment gate
assert.strictEqual(M.preTreatment(["hcv", "bloods", "preg", "vacc"]).ready, false);
assert.strictEqual(M.preTreatment(["tb", "hbv", "hcv", "hiv", "bloods", "preg"]).ready, true);
// DMARD thresholds (BSR 2017)
const d = M.dmardCheck({ wbc: 5.3, neut: 1.5, plt: 240, alt: 35, mcv: 107, egfr: 85 }, [{ wbc: 6.2, neut: 3.9, plt: 260 }, { wbc: 5.1, neut: 3.0, plt: 230 }]);
assert.strictEqual(d.worst, "amber");
assert.strictEqual(d.alerts.length, 3);   // neutrophils low, MCV high, neutrophils falling
assert.strictEqual(M.dmardCheck({ neut: 0.8 }, null, true).worst, "red");
assert.strictEqual(M.dmardCheck({ wbc: 6, neut: 3, plt: 250, alt: 20, ast: 22, mcv: 90, egfr: 90 }).alerts.length, 0);
// Peptides
assert.strictEqual(M.peptides("A".repeat(100)).peptides.length, 92);

console.log("ImmunoAgent: all model tests passed");
