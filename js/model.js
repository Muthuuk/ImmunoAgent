/* model.js - ImmunoAgent rules and explainable models.
 *
 * Pure functions (no screen code) so they can be tested in Node: node tests/test_model.js
 *
 * Sources used for the rules (summarised in plain English, see the paper for references):
 *  - Jeffrey Modell Foundation warning signs of primary immunodeficiency (children and adults)
 *  - International Consensus on ANA Patterns (ICAP) anti-cell (AC) codes
 *  - British Society for Rheumatology (BSR) 2017 DMARD monitoring thresholds
 * The risk-model weights are illustrative and must be fitted and validated on local data
 * (model/train_model.py) before any clinical use. Local laboratory ranges always take priority.
 */
(function (global) {
  "use strict";

  const SIGNS_CHILD = [
    { id: "c1", text: "Four or more new ear infections within one year" },
    { id: "c2", text: "Two or more serious sinus infections within one year" },
    { id: "c3", text: "Two or more months on antibiotics with little effect" },
    { id: "c4", text: "Two or more pneumonias within one year" },
    { id: "c5", text: "Failure of an infant to gain weight or grow normally" },
    { id: "c6", text: "Recurrent deep skin or organ abscesses" },
    { id: "c7", text: "Persistent thrush in the mouth or fungal skin infection" },
    { id: "c8", text: "Needs intravenous (IV) antibiotics to clear infections" },
    { id: "c9", text: "Two or more deep-seated infections, including blood poisoning (septicaemia)" },
    { id: "c10", text: "A family history of primary immunodeficiency" },
  ];
  const SIGNS_ADULT = [
    { id: "a1", text: "Two or more new ear infections within one year" },
    { id: "a2", text: "Two or more new sinus infections within one year, without allergy" },
    { id: "a3", text: "One pneumonia a year for more than one year" },
    { id: "a4", text: "Chronic diarrhoea with weight loss" },
    { id: "a5", text: "Recurrent viral infections (colds, herpes, warts)" },
    { id: "a6", text: "Recurrent need for IV antibiotics to clear infections" },
    { id: "a7", text: "Recurrent deep abscesses of the skin or internal organs" },
    { id: "a8", text: "Persistent thrush or fungal infection on skin or elsewhere" },
    { id: "a9", text: "Infection with normally harmless tuberculosis-like bacteria" },
    { id: "a10", text: "A family history of primary immunodeficiency" },
  ];

  /** Warning-sign rule: two or more signs -> discuss with an immunologist. */
  function warningSigns(ticked) {
    const n = ticked.length;
    return { count: n, refer: n >= 2, text: n >= 2 ? "Two or more warning signs: discuss with a clinical immunologist and check immunoglobulins." : n === 1 ? "One warning sign: review the history and consider basic tests (full blood count, immunoglobulins)." : "No warning signs ticked." };
  }

  /* Explainable immunodeficiency risk model (logistic, in the spirit of Bayesian network tools such as PI Prob). */
  const PID_MODEL = {
    b0: -3.0,
    features: [
      { id: "earSinus", label: "4+ ear or sinus infections a year", w: 0.70 },
      { id: "pneumonia", label: "2+ pneumonias ever", w: 0.95 },
      { id: "lowIgG", label: "Low IgG", w: 1.30 },
      { id: "iv", label: "Needs IV antibiotics", w: 0.80 },
      { id: "family", label: "Family history of immunodeficiency", w: 0.90 },
      { id: "diarrhoea", label: "Chronic diarrhoea with weight loss", w: 0.60 },
      { id: "abscess", label: "Deep abscesses", w: 0.60 },
      { id: "thrush", label: "Persistent thrush or fungal infection", w: 0.55 },
      { id: "growth", label: "Normal growth and weight", w: -0.35 },
      { id: "oralOK", label: "Infections clear with oral antibiotics", w: -0.50 },
    ],
  };
  function pidRisk(x) {
    const contributions = PID_MODEL.features.filter((f) => x[f.id]).map((f) => ({ id: f.id, label: f.label, value: f.w }));
    const logit = PID_MODEL.b0 + contributions.reduce((a, c) => a + c.value, 0);
    const p = 1 / (1 + Math.exp(-logit));
    return { probability: p, level: p >= 0.5 ? "High" : p >= 0.2 ? "Moderate" : "Low", contributions };
  }

  /* Immunoglobulins (adult ranges used by many UK laboratories; local ranges take priority). */
  const IG_RANGE = { IgG: [6.0, 16.0], IgA: [0.8, 4.0], IgM: [0.5, 2.0] };
  function immunoglobulins(v) {
    const flags = [];
    Object.entries(IG_RANGE).forEach(([k, [lo, hi]]) => {
      const x = Number(v[k]);
      if (isNaN(x) || v[k] === "" || v[k] == null) return;
      if (x < lo) flags.push({ test: k, value: x, status: "low" });
      else if (x > hi) flags.push({ test: k, value: x, status: "high" });
    });
    const IgG = Number(v.IgG), IgA = Number(v.IgA);
    let summary = "Immunoglobulins within the usual adult range.";
    let urgency = "green";
    if (!isNaN(IgG) && IgG < 4) { summary = "IgG is very low (below 4 g/L). Discuss promptly with clinical immunology; check for causes of loss (kidney, gut) and medicines such as rituximab or steroids."; urgency = "red"; }
    else if (flags.some((f) => f.status === "low" && f.test === "IgG")) { summary = "IgG is low. Repeat the test, look for secondary causes and discuss with immunology if infections are frequent."; urgency = "amber"; }
    else if (!isNaN(IgA) && IgA < 0.07) { summary = "IgA is undetectable with normal IgG: possible selective IgA deficiency. Usually mild; refer if infections are frequent."; urgency = "amber"; }
    else if (flags.some((f) => f.status === "high")) { summary = "One or more immunoglobulins are high. Consider infection, liver disease or autoimmunity; check serum protein electrophoresis for a paraprotein."; urgency = "amber"; }
    else if (flags.length) { summary = "A minor abnormality: repeat and interpret with the clinical picture."; urgency = "amber"; }
    return { flags, summary, urgency, lowIgG: !isNaN(IgG) && IgG < IG_RANGE.IgG[0] };
  }

  /* ANA patterns: ICAP anti-cell (AC) codes -> likely antibodies, linked conditions and next tests. */
  const ANA = {
    "AC-1": { name: "Nuclear homogeneous", antibodies: "dsDNA, nucleosomes, histones", conditions: "Systemic lupus (SLE), drug-induced lupus, juvenile arthritis", next: "Anti-dsDNA, complement C3 and C4, urine dipstick" },
    "AC-2": { name: "Nuclear dense fine speckled", antibodies: "DFS70", conditions: "Often seen in healthy people; isolated DFS70 makes systemic autoimmune disease less likely", next: "Confirm anti-DFS70; if isolated and no symptoms, no further tests" },
    "AC-3": { name: "Centromere", antibodies: "CENP-B", conditions: "Limited cutaneous systemic sclerosis, primary biliary cholangitis", next: "Anti-centromere antibody, ask about Raynaud's, liver tests" },
    "AC-4/5": { name: "Nuclear fine or coarse speckled", antibodies: "SSA/Ro, SSB/La, Sm, U1-RNP", conditions: "Sjogren's, SLE, mixed connective tissue disease", next: "Extractable nuclear antigen (ENA) panel" },
    "AC-6/7": { name: "Nuclear dots", antibodies: "sp100, PML", conditions: "Primary biliary cholangitis", next: "Anti-mitochondrial antibody (AMA), liver tests" },
    "AC-8/9/10": { name: "Nucleolar", antibodies: "PM/Scl, Th/To, fibrillarin, RNA polymerase I", conditions: "Systemic sclerosis, myositis overlap", next: "Systemic sclerosis antibody panel" },
    "AC-19/20": { name: "Cytoplasmic fine speckled", antibodies: "Jo-1 and other anti-synthetase antibodies, ribosomal P", conditions: "Inflammatory myositis (anti-synthetase syndrome), SLE", next: "Myositis antibody panel, creatine kinase (CK)" },
  };
  const SYMPTOMS = [
    { id: "joint", text: "Joint pain or swelling" }, { id: "rash", text: "Rash, especially after sun" }, { id: "raynaud", text: "Fingers turn white or blue in the cold (Raynaud's)" },
    { id: "dry", text: "Dry eyes or dry mouth" }, { id: "ulcers", text: "Mouth ulcers" }, { id: "muscle", text: "Muscle weakness" },
    { id: "pleurisy", text: "Chest pain on breathing (pleurisy)" }, { id: "skin", text: "Skin thickening on fingers" },
  ];
  const ORGAN = [
    { id: "urine", text: "Blood or protein in the urine" }, { id: "breath", text: "New breathlessness" }, { id: "neuro", text: "New seizures, confusion or weakness" },
  ];

  /** Titre string "1:320" -> 320 */
  const titreValue = (t) => { const m = String(t || "").match(/1\s*:\s*(\d+)/); return m ? Number(m[1]) : 0; };

  function interpretANA(input) {
    const titre = titreValue(input.titre);
    const pat = ANA[input.pattern];
    const symptoms = (input.symptoms || []).length;
    const organ = (input.organ || []).length;
    let concern, colour, route;
    if (titre < 80) { concern = "Low"; colour = "green"; route = "ANA negative or very low. If symptoms continue, review and repeat only if the picture changes."; }
    else if (organ > 0) { concern = "High - urgent"; colour = "red"; route = "Possible organ involvement: same-day discussion with rheumatology or the on-call medical team."; }
    else if ((input.dsDNA && (input.lowC3 || input.lowC4)) || (titre >= 320 && symptoms >= 2 && input.pattern !== "AC-2")) { concern = "High"; colour = "red"; route = "Refer to rheumatology (urgent routine). Send the suggested tests with the referral."; }
    else if (input.pattern === "AC-2" && symptoms === 0) { concern = "Low"; colour = "green"; route = "Isolated dense fine speckled pattern without symptoms is common in healthy people: reassure and avoid repeat testing."; }
    else if (symptoms >= 1) { concern = "Moderate"; colour = "amber"; route = "Do the suggested follow-up tests, then refer if any are positive or symptoms progress."; }
    else { concern = "Low"; colour = "green"; route = "Low-titre ANA without symptoms is found in many healthy people. No referral needed; do not repeat the test routinely."; }
    return { titre, pattern: pat, concern, colour, route, symptoms, organ };
  }

  /* Pre-treatment checks before biologics or DMARDs. */
  const PRE_CHECKS = [
    { id: "tb", text: "Tuberculosis screen (IGRA blood test and/or chest X-ray)", critical: true },
    { id: "hbv", text: "Hepatitis B (HBsAg and anti-HBc)", critical: true },
    { id: "hcv", text: "Hepatitis C antibody", critical: true },
    { id: "hiv", text: "HIV test (with consent)", critical: true },
    { id: "vzv", text: "Chickenpox (VZV) immunity", critical: false },
    { id: "bloods", text: "Baseline blood count, kidney and liver tests, CRP", critical: true },
    { id: "preg", text: "Pregnancy test or contraception discussed (if relevant)", critical: true },
    { id: "vacc", text: "Vaccines reviewed: influenza, pneumococcal, COVID-19, shingles (non-live); avoid live vaccines once treatment starts", critical: false },
  ];
  function preTreatment(done) {
    const missing = PRE_CHECKS.filter((c) => !done.includes(c.id));
    const criticalMissing = missing.filter((c) => c.critical);
    return { ready: criticalMissing.length === 0, missing, criticalMissing };
  }

  /* DMARD monitoring thresholds (BSR 2017 guideline; follow the local shared-care protocol). */
  const DMARD_RULES = [
    { id: "wbc", label: "White cell count", unit: "x10^9/L", low: 3.5 },
    { id: "neut", label: "Neutrophils", unit: "x10^9/L", low: 1.6, urgent: 1.0 },
    { id: "lymph", label: "Lymphocytes", unit: "x10^9/L", low: 0.5 },
    { id: "plt", label: "Platelets", unit: "x10^9/L", low: 140, urgent: 50 },
    { id: "alt", label: "ALT", unit: "IU/L", high: 100 },
    { id: "ast", label: "AST", unit: "IU/L", high: 100 },
    { id: "mcv", label: "MCV", unit: "fL", high: 105 },
    { id: "egfr", label: "eGFR", unit: "mL/min/1.73m2", low: 60 },
  ];
  function dmardCheck(v, previous, fever) {
    const alerts = [];
    DMARD_RULES.forEach((r) => {
      const x = Number(v[r.id]);
      if (v[r.id] === "" || v[r.id] == null || isNaN(x)) return;
      if (r.urgent != null && x < r.urgent) alerts.push({ level: "red", text: `${r.label} ${x} ${r.unit} is very low (below ${r.urgent}): same-day contact with the specialist team.` });
      else if (r.low != null && x < r.low) alerts.push({ level: "amber", text: `${r.label} ${x} ${r.unit} is below ${r.low}: withhold the DMARD and discuss with the specialist team.` });
      if (r.high != null && x > r.high) alerts.push({ level: "amber", text: `${r.label} ${x} ${r.unit} is above ${r.high}: withhold and discuss with the specialist team.` });
    });
    if (v.creatRise != null && v.creatRise !== "" && Number(v.creatRise) > 30) alerts.push({ level: "amber", text: `Creatinine has risen by ${v.creatRise}% (more than 30%): check again and discuss dose with the specialist team.` });
    if (previous && previous.length >= 2) {
      ["wbc", "neut", "plt"].forEach((k) => {
        const seq = [...previous.map((p) => Number(p[k])), Number(v[k])].filter((x) => !isNaN(x));
        if (seq.length >= 3) {
          const last = seq.slice(-3);
          if (last[2] < last[1] && last[1] < last[0]) alerts.push({ level: "amber", text: `${DMARD_RULES.find((r) => r.id === k).label} has fallen on three tests in a row: discuss with the specialist team even if still in range.` });
        }
      });
    }
    const neut = Number(v.neut);
    if (fever && !isNaN(neut) && neut < 1.0) alerts.unshift({ level: "red", text: "Fever with a very low neutrophil count: possible neutropenic sepsis - emergency assessment now (call 999 or go to A&E as per local protocol)." });
    const worst = alerts.some((a) => a.level === "red") ? "red" : alerts.length ? "amber" : "green";
    return { alerts, worst };
  }

  /* Research helper: split a protein sequence into overlapping 9-amino-acid peptides for IEDB tools. */
  function peptides(seq, k) {
    k = k || 9;
    const s = String(seq || "").toUpperCase().replace(/[^ACDEFGHIKLMNPQRSTVWY]/g, "");
    const out = [];
    for (let i = 0; i + k <= s.length; i++) out.push(s.slice(i, i + k));
    return { clean: s, peptides: out };
  }

  const api = { SIGNS_CHILD, SIGNS_ADULT, warningSigns, PID_MODEL, pidRisk, IG_RANGE, immunoglobulins, ANA, SYMPTOMS, ORGAN, titreValue, interpretANA, PRE_CHECKS, preTreatment, DMARD_RULES, dmardCheck, peptides };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.IAModel = api;
})(typeof window !== "undefined" ? window : globalThis);
