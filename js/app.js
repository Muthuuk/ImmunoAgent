/* app.js - ImmunoAgent screens: immunodeficiency warning signs, immunoglobulins,
 * ANA interpretation, pre-treatment checks, DMARD monitoring, referral letter,
 * research peptide helper and ROI. */
(function () {
  "use strict";
  const { h, $, esc } = Core;
  const M = window.IAModel;
  const state = { signs: [], age: "adult", pid: null, ig: null, ana: null, pre: null, dmard: null };

  const checkList = (items, cls, selected) => h("div", {}, ...items.map((s) => h("label", { class: "check" },
    (() => { const i = h("input", { type: "checkbox", value: s.id, class: cls }); i.checked = (selected || []).includes(s.id); return i; })(), s.text)));
  const ticked = (cls) => [...document.querySelectorAll("." + cls + ":checked")].map((i) => i.value);

  /* ---------- 1. Immunodeficiency warning signs + risk ---------- */
  function renderPID(p) {
    const ageSel = h("select", { id: "ageSel" }, h("option", { value: "adult" }, "Adult"), h("option", { value: "child" }, "Child"));
    ageSel.value = state.age;
    ageSel.onchange = () => { state.age = ageSel.value; state.signs = []; Core.open("pid"); };
    p.append(h("div", { class: "card" },
      h("h2", {}, "Could this be an immunodeficiency?"),
      h("p", { class: "hint" }, "Primary immunodeficiency is often missed for years. Tick the warning signs that apply, then add the details for the explainable risk model."),
      h("label", { for: "ageSel" }, "Patient group"), ageSel,
      h("h3", {}, "Warning signs (Jeffrey Modell Foundation)"), checkList(state.age === "adult" ? M.SIGNS_ADULT : M.SIGNS_CHILD, "sign", state.signs),
      h("h3", {}, "Details for the risk model"),
      checkList(M.PID_MODEL.features.map((f) => ({ id: f.id, text: f.label })), "feat"),
      h("div", { class: "row" }, h("button", { class: "btn3d", type: "button", onclick: runPID }, "Assess")),
      h("div", { id: "pidOut" })));
  }
  function runPID() {
    state.signs = ticked("sign");
    const feats = ticked("feat");
    Core.trace("Perceive", `${state.signs.length} warning sign(s) and ${feats.length} model detail(s).`);
    const ws = M.warningSigns(state.signs);
    const x = {}; feats.forEach((f) => (x[f] = 1));
    if (state.ig && state.ig.lowIgG) x.lowIgG = 1;
    state.pid = M.pidRisk(x);
    const col = state.pid.level === "High" ? "red" : state.pid.level === "Moderate" ? "amber" : "green";
    const refer = ws.refer || state.pid.probability >= 0.2;
    const html = `<p><b>Warning signs:</b> ${ws.count}. ${esc(ws.text)}</p>
      <p><span class="pill ${col}">${state.pid.level}</span> Estimated chance of an underlying immunodeficiency: <b>${Math.round(state.pid.probability * 100)}%</b></p>
      <p><b>Suggested action:</b> ${refer ? "Check full blood count and immunoglobulins (IgG, IgA, IgM) and discuss with clinical immunology." : "Keep a record of infections and review in three months."}</p>`;
    const out = $("#pidOut");
    out.innerHTML = `<div class="result ${col}">${html}</div>`;
    out.append(Core.bars(state.pid.contributions));
    Core.trace("Act", `Risk model: ${Math.round(state.pid.probability * 100)}% (${state.pid.level}).`);
    Core.trace("Explain", refer ? "Referral threshold met (2+ signs or risk 20% or more)." : "Below referral threshold.", refer ? "alert" : "check");
    Core.addReport("Immunodeficiency assessment", out.innerHTML);
  }

  /* ---------- 2. Immunoglobulins ---------- */
  function renderIg(p) {
    p.append(h("div", { class: "card" },
      h("h2", {}, "Immunoglobulin results"),
      h("p", { class: "hint" }, "Enter results in g/L. Adult ranges used: IgG 6-16, IgA 0.8-4.0, IgM 0.5-2.0. Your laboratory's own ranges always take priority, and children have different ranges."),
      h("div", { class: "grid2" }, ...["IgG", "IgA", "IgM"].map((k) => h("div", {}, h("label", { for: "ig_" + k }, k + " (g/L)"), h("input", { type: "number", step: "0.01", id: "ig_" + k })))),
      h("div", { class: "row" }, h("button", { class: "btn3d", type: "button", onclick: runIg }, "Interpret")),
      h("div", { id: "igOut" })));
  }
  function runIg() {
    const v = { IgG: $("#ig_IgG").value, IgA: $("#ig_IgA").value, IgM: $("#ig_IgM").value };
    Core.trace("Perceive", "Read immunoglobulin results.");
    const r = M.immunoglobulins(v); state.ig = r;
    const rows = r.flags.map((f) => `<li>${f.test} ${f.value} g/L is ${f.status}</li>`).join("");
    const html = `<p>${esc(r.summary)}</p>${rows ? `<ul>${rows}</ul>` : ""}`;
    $("#igOut").innerHTML = `<div class="result ${r.urgency}">${html}</div>`;
    Core.trace("Check", r.urgency === "red" ? "Very low IgG: prompt specialist advice." : "Ranges checked.", r.urgency === "red" ? "alert" : "check");
    if (r.lowIgG) Core.trace("Plan", "Low IgG will be added to the immunodeficiency risk model.");
    Core.addReport("Immunoglobulins", html);
  }

  /* ---------- 3. ANA interpretation ---------- */
  function renderANA(p) {
    const pat = h("select", { id: "anaPat" }, ...Object.entries(M.ANA).map(([k, v]) => h("option", { value: k }, `${k} ${v.name}`)));
    const tit = h("select", { id: "anaTit" }, ...["Negative", "1:40", "1:80", "1:160", "1:320", "1:640", "1:1280"].map((t) => h("option", { value: t }, t)));
    p.append(h("div", { class: "card" },
      h("h2", {}, "ANA result helper"),
      h("p", { class: "hint" }, "The ANA test looks for antibodies against the cell's own nucleus. The pattern (ICAP code) hints at which antibody is present; the titre says how strong it is. A low-titre ANA is common in healthy people."),
      h("div", { class: "grid2" }, h("div", {}, h("label", { for: "anaTit" }, "Titre"), tit), h("div", {}, h("label", { for: "anaPat" }, "Pattern (ICAP)"), pat)),
      h("h3", {}, "Symptoms"), checkList(M.SYMPTOMS, "sym"),
      h("h3", {}, "Signs of organ involvement"), checkList(M.ORGAN, "org"),
      h("h3", {}, "Other results"),
      h("label", { class: "check" }, h("input", { type: "checkbox", id: "dsdna" }), "Anti-dsDNA positive"),
      h("label", { class: "check" }, h("input", { type: "checkbox", id: "c3" }), "Low complement C3"),
      h("label", { class: "check" }, h("input", { type: "checkbox", id: "c4" }), "Low complement C4"),
      h("div", { class: "row" }, h("button", { class: "btn3d", type: "button", onclick: runANA }, "Interpret")),
      h("div", { id: "anaOut" })));
  }
  function runANA() {
    const inp = { titre: $("#anaTit").value, pattern: $("#anaPat").value, symptoms: ticked("sym"), organ: ticked("org"), dsDNA: $("#dsdna").checked, lowC3: $("#c3").checked, lowC4: $("#c4").checked };
    Core.trace("Perceive", `ANA ${inp.titre}, ${inp.pattern}, ${inp.symptoms.length} symptom(s).`);
    const r = M.interpretANA(inp); state.ana = r;
    const html = `<p><span class="pill ${r.colour}">${esc(r.concern)} concern</span></p>
      <p><b>Pattern:</b> ${esc(r.pattern.name)}. <b>Likely antibodies:</b> ${esc(r.pattern.antibodies)}.</p>
      <p><b>Linked with:</b> ${esc(r.pattern.conditions)}.</p>
      <p><b>Suggested next tests:</b> ${esc(r.pattern.next)}.</p>
      <p><b>What to do:</b> ${esc(r.route)}</p>
      <p class="hint">This is not a diagnosis. Autoimmune diseases are diagnosed by a specialist using symptoms, examination and several tests together.</p>`;
    $("#anaOut").innerHTML = `<div class="result ${r.colour}">${html}</div>`;
    Core.trace("Act", `ANA interpreted: ${r.concern} concern.`);
    Core.trace("Check", r.organ ? "Organ-involvement red flag." : "No organ red flags.", r.organ ? "alert" : "check");
    Core.addReport("ANA interpretation", html);
  }

  /* ---------- 4. Pre-treatment checks ---------- */
  function renderPre(p) {
    p.append(h("div", { class: "card" },
      h("h2", {}, "Before starting a biologic or DMARD"),
      h("p", { class: "hint" }, "Medicines that calm the immune system can wake up hidden infections such as tuberculosis or hepatitis B. Tick the checks already done."),
      checkList(M.PRE_CHECKS, "pre"),
      h("div", { class: "row" }, h("button", { class: "btn3d", type: "button", onclick: runPre }, "Am I ready to start?")),
      h("div", { id: "preOut" })));
  }
  function runPre() {
    const r = M.preTreatment(ticked("pre")); state.pre = r;
    const html = r.ready
      ? `<p><span class="pill green">Ready</span> All essential checks are recorded.${r.missing.length ? " Still to do: " + r.missing.map((m) => esc(m.text)).join("; ") + "." : ""}</p>`
      : `<p><span class="pill red">Not ready</span> Essential checks missing:</p><ul>${r.criticalMissing.map((m) => `<li>${esc(m.text)}</li>`).join("")}</ul>`;
    $("#preOut").innerHTML = `<div class="result ${r.ready ? "green" : "red"}">${html}</div>`;
    Core.trace("Check", r.ready ? "Pre-treatment gate passed." : `${r.criticalMissing.length} essential check(s) missing - start blocked.`, r.ready ? "check" : "alert");
    Core.addReport("Pre-treatment checks", html);
  }

  /* ---------- 5. DMARD monitoring ---------- */
  function renderDMARD(p) {
    const inputs = M.DMARD_RULES.map((r) => h("div", {}, h("label", { for: "dm_" + r.id }, `${r.label} (${r.unit})`), h("input", { type: "number", step: "any", id: "dm_" + r.id })));
    p.append(h("div", { class: "card" },
      h("h2", {}, "Blood-test monitoring (methotrexate and other DMARDs)"),
      h("p", { class: "hint" }, "Thresholds follow the British Society for Rheumatology 2017 guideline. Always follow your local shared-care protocol."),
      h("div", { class: "grid2" }, ...inputs, h("div", {}, h("label", { for: "dm_creat" }, "Creatinine rise over 12 months (%)"), h("input", { type: "number", id: "dm_creat" }))),
      h("label", { class: "check" }, h("input", { type: "checkbox", id: "dm_fever" }), "Patient has a fever or feels unwell with infection"),
      h("label", { class: "check" }, h("input", { type: "checkbox", id: "dm_prev" }), "Use the two previous results from the example record (to spot falling trends)"),
      h("div", { class: "row" }, h("button", { class: "btn3d", type: "button", onclick: runDMARD }, "Check results")),
      h("div", { id: "dmOut" })));
  }
  const PREVIOUS = [{ wbc: 6.2, neut: 3.9, plt: 260 }, { wbc: 5.1, neut: 3.0, plt: 230 }];
  function runDMARD() {
    const v = {}; M.DMARD_RULES.forEach((r) => (v[r.id] = $("#dm_" + r.id).value));
    v.creatRise = $("#dm_creat").value;
    Core.trace("Perceive", "Read monitoring blood results.");
    const r = M.dmardCheck(v, $("#dm_prev").checked ? PREVIOUS : null, $("#dm_fever").checked); state.dmard = r;
    const html = r.alerts.length ? `<ul>${r.alerts.map((a) => `<li><span class="pill ${a.level}">${a.level === "red" ? "Urgent" : "Action"}</span> ${esc(a.text)}</li>`).join("")}</ul>` : `<p><span class="pill green">OK</span> No thresholds crossed. Continue the usual monitoring schedule.</p>`;
    $("#dmOut").innerHTML = `<div class="result ${r.worst}">${html}</div>`;
    Core.trace("Check", `${r.alerts.length} alert(s).`, r.worst === "red" ? "alert" : "check");
    Core.addReport("DMARD monitoring", html);
  }

  /* ---------- 6. Referral letter ---------- */
  function renderLetter(p) {
    const parts = [];
    if (state.pid) parts.push(`Immunodeficiency risk ${Math.round(state.pid.probability * 100)}% (${state.pid.level}); warning signs: ${state.signs.length}.`);
    if (state.ig) parts.push(`Immunoglobulins: ${state.ig.summary}`);
    if (state.ana) parts.push(`ANA: ${state.ana.titre ? "1:" + state.ana.titre : "negative"}, ${state.ana.pattern.name}; ${state.ana.concern} concern. Suggested tests: ${state.ana.pattern.next}.`);
    if (state.pre) parts.push(`Pre-treatment checks: ${state.pre.ready ? "complete" : "missing " + state.pre.criticalMissing.map((m) => m.text).join(", ")}.`);
    if (state.dmard) parts.push(`Monitoring: ${state.dmard.alerts.length ? state.dmard.alerts.map((a) => a.text).join(" ") : "no thresholds crossed"}.`);
    const text = parts.length ? `Dear Clinical Immunology / Rheumatology team,\n\nI would be grateful for your advice about this patient.\n\n${parts.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\nThis summary was prepared with the ImmunoAgent decision-support prototype and checked by me.\n\nYours sincerely,\n[Clinician name]` : "Run one or more tools first; the letter is built from their results.";
    p.append(h("div", { class: "card" }, h("h2", {}, "Referral letter draft"),
      h("p", { class: "hint" }, "A structured letter means urgent cases are easier to spot at triage. Edit before sending."),
      h("textarea", { id: "letter", style: "min-height:260px" }, text),
      h("div", { class: "row" }, h("button", { class: "btn3d alt", type: "button", onclick: () => { navigator.clipboard && navigator.clipboard.writeText($("#letter").value); Core.trace("Act", "Letter copied to the clipboard.", "check"); } }, "Copy letter"))));
    Core.trace("Act", `Referral letter drafted from ${parts.length} result(s).`);
    if (parts.length) Core.addReport("Referral letter", `<pre style="white-space:pre-wrap">${esc(text)}</pre>`);
  }

  /* ---------- 7. Research helper ---------- */
  function renderResearch(p) {
    p.append(h("div", { class: "card" }, h("h2", {}, "Research: epitope and vaccine data"),
      h("p", { class: "hint" }, "For research teams. Paste a protein sequence to split it into overlapping 9-amino-acid peptides, ready to paste into the free IEDB prediction tools (for example NetMHCpan). ImmunoAgent does not predict binding itself."),
      h("textarea", { id: "seq", placeholder: "Paste a protein sequence (single-letter code)" }),
      h("div", { class: "row" }, h("button", { class: "btn3d", type: "button", onclick: runPep }, "Make peptides"),
        h("a", { class: "btn3d alt", href: "https://www.iedb.org/", target: "_blank", rel: "noopener" }, "Open IEDB"),
        h("a", { class: "btn3d light", href: "http://tools.iedb.org/main/", target: "_blank", rel: "noopener" }, "IEDB tools"),
        h("a", { class: "btn3d light", href: "https://www.immport.org/", target: "_blank", rel: "noopener" }, "ImmPort")),
      h("div", { id: "pepOut" })));
  }
  function runPep() {
    const r = M.peptides($("#seq").value, 9);
    $("#pepOut").innerHTML = `<div class="result"><p>${r.clean.length} amino acids → <b>${r.peptides.length}</b> peptides of length 9.</p>
      <textarea style="min-height:140px">${esc(r.peptides.join("\n"))}</textarea></div>`;
    Core.trace("Act", `${r.peptides.length} peptides prepared for IEDB.`, "check");
  }

  /* ---------- 8. ROI ---------- */
  function renderROI(p) {
    Core.roi(p, {
      intro: "Example: a regional immunology and rheumatology service with GP referrals and shared-care drug monitoring.",
      fields: [
        { id: "setup", label: "Set-up cost (build, safety case, integration) £", value: 110000 },
        { id: "running", label: "Running cost per year £", value: 50000 },
        { id: "early", label: "Patients diagnosed earlier per year", value: 10 },
        { id: "earlyCost", label: "Cost avoided per earlier diagnosis £", value: 8200 },
        { id: "refs", label: "Referrals triaged per year", value: 3000 },
        { id: "refMins", label: "Minutes saved per referral", value: 10 },
        { id: "rate", label: "Clinician cost per minute £", value: 1.2 },
        { id: "dmard", label: "DMARD monitoring reviews per year", value: 8000 },
        { id: "dmMins", label: "Minutes saved per review", value: 5 },
        { id: "dmRate", label: "Nurse or pharmacist cost per minute £", value: 0.8 },
        { id: "tests", label: "Unneeded repeat ANA tests avoided per year", value: 4000 },
        { id: "testCost", label: "Cost per test £", value: 10 },
      ],
      compute: (v) => Core.roiModel(v.setup, v.running, v.early * v.earlyCost + v.refs * v.refMins * v.rate + v.dmard * v.dmMins * v.dmRate + v.tests * v.testCost),
      note: "Year 1 assumes 60% adoption. Earlier-diagnosis savings should be checked against local admission data.",
    });
  }

  /* ---------- guided tour ---------- */
  const set = (cls, ids) => document.querySelectorAll("." + cls).forEach((i) => (i.checked = ids.includes(i.value)));
  const tour = [
    { module: "pid", title: "Meet Mr Jones (example patient)", text: "Mr Jones, 41, has had sinus infections every few months, two pneumonias and one hospital stay for IV antibiotics. His GP wonders if something is wrong with his immune system.",
      action: () => { set("sign", ["a2", "a3", "a6"]); set("feat", ["earSinus", "pneumonia", "iv", "growth", "oralOK"]); } },
    { module: "ig", title: "Immunoglobulins", text: "His IgG is 4.1 g/L - low. The agent explains what that means and adds it to the risk model.",
      action: () => { $("#ig_IgG").value = 4.1; $("#ig_IgA").value = 0.5; $("#ig_IgM").value = 0.3; runIg(); } },
    { module: "pid", title: "Explainable risk", text: "Three warning signs and low IgG give an estimated risk of about 48%. Red bars raise the risk; green bars (normal growth, some infections clearing with tablets) lower it. The agent suggests discussing with immunology.",
      action: () => { set("sign", ["a2", "a3", "a6"]); set("feat", ["earSinus", "pneumonia", "iv", "growth", "oralOK"]); runPID(); } },
    { module: "ana", title: "ANA helper (Ms Ahmed)", text: "Ms Ahmed, 29, has joint pain, a rash after sun and mouth ulcers. Her ANA is 1:640 homogeneous with positive anti-dsDNA and low C3. The agent rates this high concern and lists the next tests.",
      action: () => { $("#anaTit").value = "1:640"; $("#anaPat").value = "AC-1"; set("sym", ["joint", "rash", "ulcers"]); $("#dsdna").checked = true; $("#c3").checked = true; runANA(); } },
    { module: "pre", title: "Safety gate before treatment", text: "Before a biologic is started, the agent blocks 'ready' until TB, hepatitis and HIV checks are recorded.",
      action: () => { set("pre", ["hcv", "bloods", "preg", "vacc"]); runPre(); } },
    { module: "dmard", title: "Blood-test monitoring", text: "On methotrexate, neutrophils have fallen three times in a row to 1.5 and MCV is 107. The agent flags both and says to withhold and discuss.",
      action: () => { $("#dm_wbc").value = 5.3; $("#dm_neut").value = 1.5; $("#dm_plt").value = 240; $("#dm_alt").value = 35; $("#dm_mcv").value = 107; $("#dm_egfr").value = 85; $("#dm_prev").checked = true; runDMARD(); } },
    { module: "letter", title: "Referral letter", text: "All the results are pulled into a structured referral letter that the clinician checks and edits." },
    { module: "blood", title: "My blood test results", text: "Upload a PDF or photo of a blood test report, or type the numbers. Everything stays on this device. In this made-up example the white cells, neutrophils, lymphocytes and IgG are low, and each result is explained in plain English with what to do next.",
      action: () => { if (bloodUI) bloodUI.example(); } },
    { module: "roi", title: "Return on investment", text: "Press 'Calculate ROI'. With the example numbers the ROI is about 90% over three years, paying back about 16 months after go-live.",
      action: () => $("#roiRun").click() },
  ];


  /* ---------- My blood test results (shared reader in js/bloodtests.js; everything stays in the browser) ---------- */
  let bloodUI = null;
  function renderBlood(p) {
    const card = h("div", { class: "card" });
    const root = document.createElement("div");
    root.style.setProperty("--bt-accent", "#B03A2E");
    card.append(root);
    p.append(card);
    bloodUI = window.BloodTests.mount(root, { app: "immunoagent", onTrace: (step, text, kind) => Core.trace(step, text, kind) });
  }

  Core.init({
    modules: [
      { id: "pid", icon: "🛡️", label: "Immunodeficiency check", desc: "Warning signs and risk", render: renderPID },
      { id: "ig", icon: "🧪", label: "Immunoglobulins", desc: "IgG, IgA, IgM", render: renderIg, color: "#2A9D8F" },
      { id: "ana", icon: "🔬", label: "ANA helper", desc: "Patterns and next tests", render: renderANA, color: "#6C5B9E" },
      { id: "pre", icon: "✅", label: "Before treatment", desc: "TB, hepatitis, vaccines", render: renderPre, color: "#1E8449" },
      { id: "dmard", icon: "🩸", label: "Drug monitoring", desc: "BSR thresholds", render: renderDMARD, color: "#B9770E" },
      { id: "letter", icon: "✉️", label: "Referral letter", desc: "Structured summary", render: renderLetter, color: "#34495E" },
      { id: "research", icon: "🧬", label: "Research data", desc: "IEDB peptides", render: renderResearch, color: "#5D6D7E" },
      { id: "blood", icon: "🩸", label: "My blood test results", desc: "Upload or type, explained simply", render: renderBlood, color: "#B03A2E" },
      { id: "roi", icon: "💷", label: "ROI calculator", desc: "Costs and savings", render: renderROI, color: "#E76F51" },
    ],
    tour,
  });
  window.ImmunoAgentApp = { state, runPID, runIg, runANA, runPre, runDMARD };
})();
