/* Will It Run? — interface logic. Talks to the local Python server (app.py) through /api/... */
'use strict';

const TASKS = [
  { key: 'summarise', tag: 'Summarisation', name: 'Summarise emails & PDFs', desc: 'Turn long text into a short version.' },
  { key: 'extract', tag: 'Data extraction', name: 'Pull info from documents', desc: 'Fill a form or table from invoices and reports.' },
  { key: 'redact', tag: 'PII detection', name: 'Hide personal details', desc: 'Blank out names, phone and IC numbers before sharing.' },
];
const SAMPLE_OUTPUT = {
  summarise: 'Summary: The supplier will deliver 200 units by 20 January. Payment is due 30 days after delivery. The client asked for a revised quote that includes shipping, and a meeting is set for next Tuesday to confirm the final price.',
  extract: '{ "company": "Tan Brothers Trading",\n  "invoice_no": "INV-2291",\n  "date": "12 Dec 2026",\n  "total": "RM 4,380.00",\n  "due": "11 Jan 2027" }',
  redact: 'Hi [NAME], your parcel to [ADDRESS] is ready. We will call you at [PHONE] before delivery. Please bring your IC ([ID_NUMBER]) when collecting at the counter.',
};
const SOURCE = {
  measured: ['b-measured', 'Measured on your PC'],
  simulated: ['b-simulated', 'Simulated test'],
  predicted: ['b-predicted', 'Predicted'],
  lab: ['b-lab', 'From test lab'],
};

const S = {
  screen: 'home', hw: null, cat: null, lib: null, libError: null,
  sel: { summarise: true, extract: true, redact: true }, chosen: new Set(), mode: 'speed', search: '',
  estimate: null, job: null, res: null,
  ui: { task: null, ram: null, speed: null, cmpA: null, cmpB: null, details: false, costOpen: false },
  buy: { tasks: new Set(['summarise']), budget: 4500, kind: 'laptop', other: false, sort: 'match', hideAvoid: false, data: null, howOpen: false, open: null, modelMode: 'auto', models: new Set(), prefer: 'speed', chart: 'overall' },
  mdata: null, picker: { draft: new Set(), more: false, open: null }, bench: null, outputs: null,
};
const timers = {};
const $ = s => document.querySelector(s);
const main = () => $('#main');

/* ---------- helpers ---------- */
async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  const d = await r.json();
  if (d && d.error) throw new Error(d.error);
  return d;
}
function toast(msg) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
const rm = n => 'RM ' + Math.round(n).toLocaleString('en-MY');
const words = tps => Math.max(1, Math.round(tps * 0.75));
function dur(s) {
  if (s == null) return '…';
  if (s < 90) return `about ${Math.max(10, Math.round(s / 10) * 10)} seconds`;
  if (s < 3600) return `about ${Math.round(s / 60)} minutes`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return `about ${h} h${m ? ' ' + m + ' min' : ''}`;
}
const badge = key => SOURCE[key] ? `<span class="badge ${SOURCE[key][0]}">${SOURCE[key][1]}</span>` : '';
const selectedTasks = () => TASKS.filter(t => S.sel[t.key]).map(t => t.key);
const levelOf = secs => secs <= 30 ? 'green' : secs <= 120 ? 'amber' : 'red';
const icon = {
  pc: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#3B4BDB" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  cart: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#15171C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.5 12h11.5l2-8H6.2"/></svg>',
  lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  spin: '<svg class="spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#3B4BDB" stroke-width="2.5" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9"/></svg>',
  chev: '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  file: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15h6"/></svg>',
  folder: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  refresh: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
};

/* ---------- navigation ---------- */
function go(to) {
  Object.values(timers).forEach(clearInterval);
  if (S.buy.open) { S.buy.open = null; document.body.classList.remove('no-scroll'); const r = $('#drawer-root'); if (r) r.innerHTML = ''; }
  { const r = $('#modal-root'); if (r && r.firstChild) { r.innerHTML = ''; document.body.classList.remove('no-scroll'); } }
  if (to === 'setup' && S.job && S.job.state === 'running') to = 'running';
  S.screen = to;
  render(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (to === 'setup') loadSetup();
  if (to === 'running') poll();
  if (to === 'results') loadResults();
  if (to === 'buy') loadBuy();
}

function render(animate) {
  const views = { home: homeView, setup: setupView, running: runningView, results: resultsView, buy: buyView };
  main().innerHTML = `<div class="${animate ? 'screen' : ''}">${views[S.screen]()}</div>`;
  $('#nav-check').classList.toggle('on', ['setup', 'running', 'results'].includes(S.screen));
  $('#nav-buy').classList.toggle('on', S.screen === 'buy');
  afterRender();
}

function afterRender() {
  if (S.screen === 'results' && S.res) { updateRam(); startTyping(); }
}

/* ---------- home ---------- */
function homeView() {
  const nCat = S.cat ? S.cat.models.length : '…';
  const nLib = S.lib ? S.lib.models.filter(m => !m.error).length : null;
  return `<div class="hero">
    <div class="hero-text">
      <div class="kicker">Local AI, without the guesswork</div>
      <h1>Will your computer run local AI?</h1>
      <p class="muted" style="margin:0;font-size:19px;line-height:1.55">Find the right AI model for your PC, or the right PC for your AI. Don't pay for specs you don't need.</p>
    </div>
    <div class="row stagger" style="justify-content:center;gap:20px;width:100%;align-items:stretch">
      <button class="big-card hero-pick lift" data-act="go" data-to="setup">
        <span class="between" style="width:100%"><span class="icon-box" style="background:var(--accent-soft)">${icon.pc}</span><span class="badge b-dark" style="font-size:13px;padding:5px 11px">Recommended</span></span>
        <span class="disp" style="font-size:28px;font-weight:700">Check my PC</span>
        <span class="muted" style="font-size:16px;line-height:1.55">We test AI models on this computer and show what runs well, what's slow and what won't fit.</span>
        <span style="margin-top:auto;font-weight:600;color:var(--accent)">Start test <span class="arrow">→</span></span>
      </button>
      <button class="big-card lift" data-act="go" data-to="buy">
        <span class="icon-box">${icon.cart}</span>
        <span class="disp" style="font-size:28px;font-weight:700">Help me buy</span>
        <span class="muted" style="font-size:16px;line-height:1.55">Tell us your AI task and budget. We suggest a computer that's just right, not overkill.</span>
        <span style="margin-top:auto;font-weight:600">Find a PC <span class="arrow">→</span></span>
      </button>
    </div>
    <div class="steps3">
      <div><span class="num">1</span><span><b>Pick a task</b>Summaries, pulling info from documents, or hiding personal details.</span></div>
      <div><span class="num">2</span><span><b>Test your models</b>${nLib === null ? 'We look for AI models on this PC' : nLib ? `We found ${nLib} model${nLib > 1 ? 's' : ''} on this PC` : 'No models found yet, add your own'}, plus ${nCat} already tested in our lab.</span></div>
      <div><span class="num">3</span><span><b>See what fits</b>Clear verdicts, live speed demo and charts.</span></div>
    </div>
    <div class="row muted sm">${icon.lock} Tests run on your computer. Nothing is uploaded.</div>
  </div>`;
}

/* ---------- setup ---------- */
async function loadSetup() {
  try {
    const [hw, lib] = await Promise.all([api('/api/hardware'), api('/api/library')]);
    S.hw = hw; S.lib = lib;
    api('/api/bench/status').then(b => { S.bench = b; const el = $('#bench-status'); if (el) el.outerHTML = benchStatus(); refreshEstimate(); }).catch(() => {});
    if (!S.chosen.size) lib.models.filter(m => !m.error && m.in_catalogue).slice(0, 5).forEach(m => S.chosen.add(m.id));
    for (const id of [...S.chosen]) if (!lib.models.some(m => m.id === id)) S.chosen.delete(id);
  } catch (e) { S.libError = e.message; }
  if (S.screen === 'setup') { render(false); refreshEstimate(); }
}

function fitOf(m) {
  if (!S.hw || !S.cat) return 'yes';
  const need = m.size_mb / 1024 + (m.kv_cache_mb_4k || 300) / 1024 + 0.45;
  const free = S.hw.ram_free_gb ?? (S.hw.ram_gb - 4);
  return need > free ? 'no' : need > free * 0.8 ? 'tight' : 'yes';
}
function needOf(m) { return (m.size_mb / 1024 + (m.kv_cache_mb_4k || 300) / 1024 + 0.45).toFixed(1); }

function setupView() {
  const hw = S.hw;
  const memSpeed = hw && hw.mem_mts ? `${hw.mem_type || 'RAM'}-${hw.mem_mts}` : 'Not reported';
  const specs = [
    ['Processor', hw && hw.cpu_name], ['Cores', hw && `${hw.cores} cores / ${hw.threads} threads`],
    ['Memory (RAM)', hw && `${hw.ram_gb} GB · ${hw.ram_free_gb} GB free`], ['Memory speed', hw && memSpeed], ['System', hw && hw.os],
  ];
  const prof = hw && hw.profile;
  const nChosen = S.chosen.size, tasksOn = selectedTasks().length;
  return `<div class="stack">
    <div><div class="eyebrow">Check my PC · Step 1 of 2</div><h1 style="margin-top:6px">Let's check this computer</h1></div>

    <section class="card">
      <div class="between"><h2>1. Your computer</h2>
        ${hw ? '<span class="sm" style="color:var(--green);font-weight:600">✓ Detected automatically</span>' : `<span class="row sm muted">${icon.spin} Detecting…</span>`}</div>
      <div class="grid3" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
        ${specs.map(([k, v]) => `<div class="spec"><span class="k">${k}</span>${v ? `<span class="v fade">${esc(v)}</span>` : '<span class="shimmer"></span>'}</div>`).join('')}
      </div>
      ${prof ? `<div class="row sm muted">AI speed of this PC: about <b style="color:var(--ink)">${prof.decode_gbps} GB/s</b> effective memory bandwidth ${badge(prof.source === 'estimated' ? 'predicted' : prof.source)}
        <span class="faint">· This one number predicts how fast every model runs here.</span></div>` : ''}
    </section>

    <section class="card">
      <h2>2. What do you want AI to do?</h2>
      <div class="hint">Pick one or more.</div>
      <div class="grid3">
        ${TASKS.map(t => `<button class="choice ${S.sel[t.key] ? 'on' : ''}" data-act="task" data-key="${t.key}" aria-pressed="${!!S.sel[t.key]}">
          <span class="between top-line" style="width:100%"><span class="small muted" style="font-weight:600">${t.tag}</span><span class="tick"><span>✓</span></span></span>
          <span style="font-size:18px;font-weight:700">${t.name}</span><span class="sm muted">${t.desc}</span></button>`).join('')}
      </div>
    </section>

    <section class="card">
      <div class="between"><h2>3. Choose models to test</h2><span class="sm muted" id="chosen-count">${nChosen} selected</span></div>
      <div class="row">
        <input class="search" type="search" placeholder="Search your models" aria-label="Search your models" value="${esc(S.search)}" data-input="search">
        <button class="ghost" data-act="add-file">${icon.file} Add model file</button>
        <button class="ghost" data-act="add-folder">${icon.folder} Add folder</button>
        <button class="ghost" data-act="rescan" aria-label="Scan again">${icon.refresh}</button>
      </div>
      <div class="lib" id="lib">${libList()}</div>
      <div class="between">
        <div class="row sm"><button class="link" data-act="pick-fit">Select all that fit</button><span class="faint">·</span><button class="link" data-act="pick-none">Clear</button></div>
        ${S.lib ? folderList() : ''}
      </div>
    </section>

    <section class="card">
      <h2>4. What should we check?</h2>
      <div class="segment ${S.mode === 'quality' ? 'right' : ''}" style="max-width:720px">
        <span class="thumb"></span>
        <button data-act="mode" data-mode="speed" aria-pressed="${S.mode === 'speed'}"><b>Speed check</b><span class="sm muted">One short real request per task, under a minute per small model. Quality comes from the test lab.</span></button>
        <button data-act="mode" data-mode="quality" aria-pressed="${S.mode === 'quality'}"><b>Speed + quality check</b><span class="sm muted">Runs the full benchmark (200 documents per task, like the study) for models with no quality data yet. Takes hours.</span></button>
      </div>
      ${benchStatus()}
      <div class="estimate"><span>${icon.spin.replace('class="spin"', 'class="spin" id="est-spin" style="display:none"')}</span>
        <div><div class="sm muted">Estimated time on this PC</div><div class="disp" id="estimate">${S.estimate == null ? '—' : dur(S.estimate)}</div></div>
        <div class="sm muted" style="flex:1;min-width:200px" id="est-note">${estNote()}</div></div>
    </section>

    <div class="between">
      <button class="link" data-act="go" data-to="results">Skip the test and see predictions →</button>
      <button class="btn big" data-act="start" id="start-btn" ${nChosen && tasksOn ? '' : 'disabled'}>Start test${nChosen ? ` (${nChosen} model${nChosen > 1 ? 's' : ''})` : ''} <span class="arrow">→</span></button>
    </div>
    <div class="hint">Tip: plug in your charger. While a real test runs, the app stops the PC from going to sleep.</div>
  </div>`;
}

function benchStatus() {
  const b = S.bench;
  if (!b) return `<div class="bench-status row sm muted" id="bench-status">${icon.spin} Checking for SLM_Bench…</div>`;
  if (b.ready) return `<div class="bench-status ok" id="bench-status"><span class="wi w-ok">✓</span>
    <div class="grow1"><b>Real benchmark ready.</b> <span class="muted">SLM_Bench at ${esc(b.bench_dir)} · ${b.threads} threads · results saved to ${esc(b.results_dir)}</span></div>
    <button class="link small" data-act="bench-update" title="Rebuild the quality table from every result in the results folder">Update quality table</button></div>`;
  return `<div class="bench-status warn" id="bench-status"><span class="wi w-warn">!</span>
    <div class="grow1"><b>The test will be simulated</b> until this is fixed:
      <ul>${b.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>
    <button class="ghost sm" data-act="bench-recheck">Check again</button></div>`;
}
function estNote() {
  const i = S.estInfo, real = S.bench && S.bench.ready;
  if (!real) return 'Simulated: finishes in seconds. A real run would take the time shown.';
  if (S.mode === 'quality' && i) return i.quality_runs
    ? `Real run: ${i.quality_runs} full quality run${i.quality_runs > 1 ? 's' : ''} of 200 documents. Leave the app open; you can close this tab and come back.`
    : 'Real run. Every chosen model already has quality data, so only the speed check runs.';
  return 'Real run with your SLM_Bench scripts.';
}

function libList() {
  if (S.libError) return `<div class="empty"><b>Couldn't read your models</b><span class="sm muted">${esc(S.libError)}</span></div>`;
  if (!S.lib) return [1, 2, 3].map(() => `<div class="lib-row"><span class="tick"></span><div class="grow1"><div class="shimmer" style="width:40%"></div></div></div>`).join('');
  const q = S.search.toLowerCase();
  const rows = S.lib.models.filter(m => !q || (m.name + ' ' + m.file).toLowerCase().includes(q));
  if (!S.lib.models.length) return `<div class="empty"><b>No AI models found on this PC yet</b>
      <span class="sm muted">Add a .gguf model file or a folder that holds them. You can still see predictions for the ${S.cat ? S.cat.models.length : ''} models already tested in our lab.</span>
      <div class="row" style="justify-content:center"><button class="ghost" data-act="add-file">${icon.file} Add model file</button><button class="ghost" data-act="add-folder">${icon.folder} Add folder</button></div></div>`;
  if (!rows.length) return `<div class="empty sm muted">No models match "${esc(S.search)}".</div>`;
  return rows.map(m => {
    if (m.error) return `<div class="lib-row disabled"><span class="tick" style="opacity:.4"></span><div class="grow1"><div class="name">${esc(m.file)}</div><div class="meta">Can't read this file: ${esc(m.error)}</div></div><span class="badge b-red">Unreadable</span></div>`;
    const fit = fitOf(m), on = S.chosen.has(m.id), dis = fit === 'no';
    const fitTag = fit === 'yes' ? '<span class="badge b-measured">Fits</span>' : fit === 'tight' ? '<span class="badge b-simulated">Tight fit</span>' : `<span class="badge b-red">Too big · needs ${needOf(m)} GB</span>`;
    return `<label class="lib-row ${on ? 'on' : ''} ${dis ? 'disabled' : ''}">
      <input class="sr" type="checkbox" data-pick="${m.id}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''}><span class="tick ${on ? 'on' : ''}"><span>✓</span></span>
      <div class="grow1"><div class="name">${esc(m.name)}</div><div class="meta">${esc(m.file)} · ${m.quant || '?'} · ${(m.size_mb / 1024).toFixed(1)} GB${m.params_b ? ` · ~${m.params_b}B parameters` : ''} · ${esc(m.folder_kind)}</div></div>
      <div class="row" style="justify-content:flex-end">${m.in_catalogue ? '<span class="badge b-lab">In test lab</span>' : '<span class="badge b-new">New: no quality data</span>'}${fitTag}
      ${m.added_by_hand ? `<button class="ghost sm" data-act="remove-file" data-path="${esc(m.path)}" aria-label="Remove ${esc(m.name)}">Remove</button>` : ''}</div>
    </label>`;
  }).join('');
}

function folderList() {
  const f = S.lib.folders;
  return `<details class="folders"><summary>Where we look (${f.filter(x => x.exists).length} folders found)</summary><ul>
    ${f.map(x => `<li><span class="badge ${x.exists ? 'b-lab' : 'b-predicted'}">${esc(x.kind)}</span><span class="${x.exists ? '' : 'faint'}">${esc(x.path)}</span><span class="faint">${x.exists ? x.count + ' models' : 'not on this PC'}</span>
      ${x.removable ? `<button class="link small" data-act="remove-folder" data-path="${esc(x.path)}">remove</button>` : ''}</li>`).join('')}
  </ul></details>`;
}

function refreshSetupBits() {
  const lib = $('#lib'); if (lib) lib.innerHTML = libList();
  const n = S.chosen.size, cc = $('#chosen-count'); if (cc) cc.textContent = `${n} selected`;
  const b = $('#start-btn');
  if (b) { b.disabled = !(n && selectedTasks().length); b.innerHTML = `Start test${n ? ` (${n} model${n > 1 ? 's' : ''})` : ''} <span class="arrow">→</span>`; }
  refreshEstimate();
}

function refreshEstimate() {
  clearTimeout(timers.est);
  timers.est = setTimeout(async () => {
    const el = $('#estimate'); if (!el) return;
    if (!S.chosen.size || !selectedTasks().length) { el.textContent = '—'; return; }
    const sp = $('#est-spin'); if (sp) sp.style.display = '';
    try {
      const d = await api(`/api/estimate?ids=${[...S.chosen].join(',')}&tasks=${selectedTasks().join(',')}&mode=${S.mode}`);
      S.estimate = d.seconds; S.estInfo = d;
      if ($('#est-note')) $('#est-note').innerHTML = estNote();
      if ($('#estimate')) $('#estimate').textContent = `${dur(d.seconds)} for ${S.chosen.size} model${S.chosen.size > 1 ? 's' : ''}`;
    } catch (e) { el.textContent = '—'; }
    if ($('#est-spin')) $('#est-spin').style.display = 'none';
  }, 250);
}

async function startTest() {
  try {
    S.job = await api('/api/test/start', { ids: [...S.chosen], mode: S.mode, tasks: selectedTasks() });
    if (S.mode === 'quality') S.mode = 'speed';   // the hours-long run is opt-in each time: next test starts as a speed check
    go('running');
  } catch (e) { toast(e.message); }
}

/* ---------- running ---------- */
function runningView() {
  return `<div class="run-card">
    <div class="ring"><svg width="150" height="150" viewBox="0 0 120 120" aria-hidden="true" style="transform:rotate(-90deg)"><circle cx="60" cy="60" r="54" fill="none" stroke="#EEECE7" stroke-width="9"/><circle id="ring" cx="60" cy="60" r="54" fill="none" stroke="#3B4BDB" stroke-width="9" stroke-linecap="round" stroke-dasharray="339.3" stroke-dashoffset="339.3" style="transition:stroke-dashoffset .4s linear"/></svg>
      <div class="pct disp" id="pct">0%</div></div>
    <div style="text-align:center"><h1 style="font-size:28px" id="run-title">Testing your PC…</h1><div class="sm muted" id="run-now" style="margin-top:6px">Getting ready…</div>
      <div class="small" id="run-rec" style="margin-top:4px;color:var(--accent);font-weight:600"></div></div>
    <div style="width:100%" id="run-body"></div>
    <button class="ghost" data-act="cancel">Cancel</button>
  </div>`;
}

function runningUpdate(j) {
  const pct = j.pct || 0;
  if ($('#ring')) $('#ring').setAttribute('stroke-dashoffset', (339.3 * (1 - pct / 100)).toFixed(1));
  if ($('#pct')) $('#pct').textContent = Math.round(pct) + '%';
  const cur = j.steps[Math.min(j.step, j.steps.length - 1)] || {};
  const idx = j.models.findIndex(m => m.id === cur.model);
  if ($('#run-title')) $('#run-title').textContent = j.real ? 'Benchmarking your PC…' : 'Testing your PC… (simulated)';
  if ($('#run-now')) $('#run-now').textContent = cur.kind === 'update' ? 'Updating the quality table…' : `Model ${idx + 1} of ${j.models.length} · ${cur.label || ''}`;
  if ($('#run-rec')) $('#run-rec').textContent = j.record ? `${cur.kind === 'quality' ? 'Document' : 'Request'} ${j.record.i} of ${j.record.n}${j.eta_s ? ' · about ' + dur(j.eta_s).replace('about ', '') + ' left' : ''}` : '';
  const doneUpTo = id => { const last = j.steps.map(s => s.model).lastIndexOf(id); return last < j.step; };
  const body = $('#run-body'); if (!body) return;
  body.innerHTML = `
    <div class="between" style="margin-bottom:6px"><span class="sm muted">Live speed</span><b class="disp" style="font-size:20px">${j.live_tps ? `${words(j.live_tps)} words/s` : '—'}</b></div>
    ${Charts.sparkline(j.tps_history)}
    <div class="queue" style="margin-top:14px">${j.models.map(m => {
      const done = doneUpTo(m.id) || j.state === 'done', active = m.id === cur.model && !done;
      return `<div class="q" style="color:${done || active ? 'var(--ink)' : 'var(--faint)'}">${done ? '<span class="qicon qdone">✓</span>' : active ? icon.spin.replace('width="18" height="18"', 'width="22" height="22"') : '<span class="qicon qtodo"></span>'}
        <span style="flex:1">${esc(m.name)}</span>${active ? `<span class="small muted">${esc(cur.label.split(':')[0])}</span>` : ''}</div>`;
    }).join('')}</div>
    ${j.errors && j.errors.length ? `<div class="note bad" style="margin-top:12px"><b>${j.errors.length} step${j.errors.length > 1 ? 's' : ''} failed</b> (the others carry on):
      ${j.errors.map(e => `<div class="small" style="margin-top:4px"><b>${esc(e.model)}</b> · ${esc(e.step)}<pre class="err">${esc(e.error)}</pre></div>`).join('')}</div>` : ''}
    <div class="hint" style="margin-top:12px;text-align:center">${j.real
      ? 'Real benchmark with your SLM_Bench scripts. The PC is kept awake. Cancel stops the current step; finished models and tasks are kept.'
      : `Simulated: a real test of these models would take ${dur(j.real_estimate_s)}.`}</div>`;
}

async function poll() {
  clearInterval(timers.poll);
  const tick = async () => {
    try {
      const j = await api('/api/test/status');
      S.job = j;
      if (S.screen !== 'running') return clearInterval(timers.poll);
      if (j.state === 'running') runningUpdate(j);
      else if (j.state === 'done') {
        runningUpdate(j); clearInterval(timers.poll);
        if (j.real) { S.mdata = null; S.outputs = j.outputs ? { ...j.outputs, errors: j.errors } : (j.errors.length ? { errors: j.errors } : null); try { S.cat = await api('/api/catalogue'); S.lib = await api('/api/library'); } catch (e) { } }
        setTimeout(() => go('results'), j.errors && j.errors.length ? 2500 : 600);
      }
      else { clearInterval(timers.poll); go('setup'); }
    } catch (e) { clearInterval(timers.poll); toast(e.message); }
  };
  tick();
  timers.poll = setInterval(tick, 400);
}

/* ---------- results ---------- */
async function loadResults() {
  try {
    const tasks = selectedTasks().length ? selectedTasks() : TASKS.map(t => t.key);
    S.res = await api('/api/results?tasks=' + tasks.join(','));
    if (!S.res.tasks[S.ui.task]) S.ui.task = tasks[0];
    const byScore = [...S.res.models].sort((a, b) => avgScore(b) - avgScore(a));
    S.ui.cmpA = byScore[0] && byScore[0].id; S.ui.cmpB = byScore[1] && byScore[1].id;
    S.ui.ram = null; S.ui.speed = null;
  } catch (e) { toast(e.message); }
  if (S.screen === 'results') render(false);
}
const avgScore = m => { const v = Object.values(m.tasks).map(t => t.score || 0); return v.reduce((a, b) => a + b, 0) / (v.length || 1); };
const modelById = id => S.res.models.find(m => m.id === id);

function resultsView() {
  const r = S.res;
  if (!r) return `<div class="stack"><div><div class="eyebrow">Check my PC · Results</div><h1 style="margin-top:6px">Working out your results…</h1></div>${[1, 2, 3].map(() => '<div class="verdict"><span class="shimmer" style="width:60%"></span></div>').join('')}</div>`;
  const levels = r.verdicts.map(v => v.level);
  const title = levels.every(l => l === 'green') ? 'Your PC runs local AI well' : levels.every(l => l === 'red') ? 'This PC struggles with local AI' : 'Your PC can run local AI, with some limits';
  const testTag = r.test.count ? (r.test.simulated ? `<span class="badge b-simulated">Simulated test · ${esc(r.test.time)}</span>` : `<span class="badge b-measured">Tested ${esc(r.test.time)}</span>`) : '<span class="badge b-predicted">Predictions only, no test yet</span>';
  return `<div class="stack">
    <div class="between" style="align-items:flex-end">
      <div><div class="eyebrow row">Check my PC · Results ${testTag}</div><h1 style="margin-top:6px">${title}</h1></div>
      <div class="row noprint"><button class="ghost" data-act="go" data-to="setup">Test again</button><button class="ghost" data-act="print">Save report</button></div>
    </div>
    <div class="legend">Where numbers come from: ${badge('measured')} ${badge('simulated')} ${badge('lab')} ${badge('predicted')}</div>
    ${outputsBanner()}

    <div class="stack stagger" style="gap:12px">${r.verdicts.map(v => {
      const m = v.model_id && modelById(v.model_id);
      return `<div class="verdict lift"><span class="dot d-${v.level} ${v.level === 'green' ? 'pulse' : ''}"></span>
        <div class="txt"><div class="t">${esc(v.label)}</div><div class="sm muted" style="margin-top:3px">${esc(v.line)}</div>
        <div class="row" style="margin-top:8px;gap:6px">${v.speed_source ? 'Speed: ' + badge(v.speed_source) : ''} ${v.quality_source ? 'Quality: ' + badge(v.quality_source) : ''}
        ${m && !m.on_pc ? '<span class="badge b-new">Not on your PC yet</span>' : ''}</div></div>
        <span class="chip c-${v.level}">${esc(v.chip)}</span></div>`;
    }).join('')}</div>

    <section class="card">
      <div class="between"><h2>Compare models for one task</h2><div class="tabs-inline" role="tablist">${Object.keys(r.tasks).map(k => `<button class="pill ${S.ui.task === k ? 'on' : ''}" role="tab" aria-selected="${S.ui.task === k}" data-act="rtask" data-key="${k}">${esc(r.tasks[k].label)}</button>`).join('')}</div></div>
      <div id="w-task">${taskWidgets()}</div>
    </section>

    <section class="card"><h2>Does it fit in your memory?</h2><div id="w-ram">${ramWidget()}</div></section>
    <section class="card"><div class="between"><h2>How fast will it feel?</h2><button class="ghost sm" data-act="replay">↻ Replay</button></div><div id="w-speed">${speedWidget()}</div></section>

    <div class="grid2">
      <section class="card"><h2>Compare two models</h2><div class="hint">Like a stat screen in a game: a bigger shape is better on that skill.</div><div id="w-cmp">${compareWidget()}</div></section>
      <section class="card"><h2>Your PC vs other PCs</h2><div class="hint">AI speed is mostly about how fast the computer's memory is.</div>
        ${Charts.barsH({ items: [...r.machines].sort((a, b) => b.decode_gbps - a.decode_gbps).map(x => ({ label: x.you ? 'Your PC' : x.name.replace(/ \(.*\)/, ''), value: x.decode_gbps,
          color: x.you ? CHART_COLORS.accent : x.sample ? CHART_COLORS.gray : CHART_COLORS.ink, dashed: !!x.sample, text: x.decode_gbps + ' GB/s', title: x.name + (x.sample ? ' (sample)' : '') })), unit: 'GB/s', width: 460, labelW: 150 })}
        <div class="small muted">Longer bar = faster AI. Dashed bars are sample machines until real PCs are tested. Your PC ${badge(r.profile.source === 'estimated' ? 'predicted' : r.profile.source)}</div></section>
    </div>

    ${costWidget()}

    <section class="acc ${S.ui.details ? 'open' : ''}" id="w-details">
      <button data-act="details" aria-expanded="${S.ui.details}">Show all numbers (for technical users) ${icon.chev}</button>
      ${S.ui.details ? `<div class="inner fade">${detailsTable()}</div>` : ''}
    </section>
  </div>`;
}

function outputsBanner() {
  const o = S.outputs; if (!o) return '';
  const changed = [...(o.added || []), ...(o.updated || [])];
  return `<div class="note ${o.errors && o.errors.length ? 'bad' : 'good'} fade">
    ${o.models ? `<b>Quality table updated.</b> ${changed.length ? `${o.added.length ? 'New: ' + esc(o.added.join(', ')) + '. ' : ''}${o.updated.length ? 'More tasks for: ' + esc(o.updated.join(', ')) + '. ' : ''}` : 'No new scores this time. '}
      ${o.models} models in the test lab now. Help me buy uses the new scores straight away.${o.table ? ` Study table: ${esc(o.table)}` : ''}` : ''}
    ${o.errors && o.errors.length ? `<div style="margin-top:4px"><b>${o.errors.length} step${o.errors.length > 1 ? 's' : ''} failed:</b> ${o.errors.map(e => esc(e.model + ' · ' + e.step)).join('; ')}</div>` : ''}
    <button class="link small" data-act="outputs-hide">Hide</button></div>`;
}

function taskWidgets() {
  const r = S.res, k = S.ui.task, t = r.tasks[k];
  const runnable = r.models.filter(m => m.fit !== 'no').sort((a, b) => a.tasks[k].job_s - b.tasks[k].job_s).slice(0, 8);
  const bars = runnable.map(m => ({ label: m.name, value: m.tasks[k].job_s, color: CHART_COLORS[levelOf(m.tasks[k].job_s)],
    dashed: !m.on_pc, text: `${Math.round(m.tasks[k].job_s)} s`, title: `${m.name}: ${m.tasks[k].job_s} s (${m.tasks[k].speed_source})` }));
  const withQ = r.models.filter(m => m.tasks[k].quality != null);
  const pts = withQ.filter(m => m.fit !== 'no').map(m => ({ x: m.tasks[k].job_s, y: m.tasks[k].quality, label: m.name, filled: m.on_pc,
    color: m.tasks[k].quality_source === 'simulated' ? CHART_COLORS.amber : CHART_COLORS.accent }));
  const qItems = [...withQ].sort((a, b) => b.tasks[k].quality - a.tasks[k].quality).slice(0, 7).map(m => ({ label: m.name, value: m.tasks[k].quality, ci: m.tasks[k].quality_ci,
    color: m.tasks[k].good_enough ? CHART_COLORS.green : CHART_COLORS.gray, tag: m.tasks[k].quality_source === 'lab' ? 'test lab' : 'simulated' }));
  return `<div class="stack fade" style="gap:22px">
    <div><h3>Time to ${esc(t.job)}</h3><div class="hint" style="margin:4px 0 8px">Solid bars: models on your PC. Dashed: in our test lab, not on your PC yet.</div>
      ${bars.length ? Charts.barsH({ items: bars, markers: [{ value: 30, label: 'quick', color: CHART_COLORS.green }, { value: 120, label: 'too slow', color: CHART_COLORS.red }].filter(x => x.value <= Math.max(...bars.map(b => b.value)) * 1.6) }) : '<div class="hint">No model fits in this PC\'s free memory.</div>'}</div>
    <div class="grid2">
      <div><h3>Speed vs quality</h3><div class="hint" style="margin:4px 0 8px">Top-left is best: quick and accurate. Filled dots are on your PC.</div>
        ${pts.length ? Charts.scatter({ points: pts, threshold: t.threshold, xMaxGood: 30, xLabel: 'Seconds per job', yLabel: 'Quality' }) : '<div class="hint">No quality data yet. Run a speed + quality check.</div>'}</div>
      <div><h3>Quality score</h3><div class="hint" style="margin:4px 0 8px">${esc(t.metric)}. Lines show the 95% range from the test samples.</div>
        ${qItems.length ? Charts.quality({ items: qItems, threshold: t.threshold, yLabel: 'Quality' }) : '<div class="hint">No quality data yet.</div>'}</div>
    </div>
  </div>`;
}

function ramModels() {
  const list = [...S.res.models].sort((a, b) => a.ram_need_gb - b.ram_need_gb).slice(0, 8);
  list.push({ id: 'example14b', name: '14B model (example)', ram_need_gb: 9.6, example: true });
  return list;
}
function ramWidget() {
  const list = ramModels();
  if (!S.ui.ram || !list.some(m => m.id === S.ui.ram)) S.ui.ram = (list.find(m => S.res.verdicts.some(v => v.model_id === m.id)) || list[0]).id;
  return `<div class="stack" style="gap:14px">
    <div class="row" style="gap:8px">${list.map(m => `<button class="pill ${S.ui.ram === m.id ? 'on' : ''}" data-act="ram" data-id="${m.id}">${esc(m.name)}</button>`).join('')}</div>
    <div class="rambar"><div id="ram-others" class="grow" style="width:0;background:var(--gray)">Windows &amp; apps</div><div id="ram-model" class="grow" style="width:0">AI model</div></div>
    <div class="between sm muted"><span>0 GB</span><span id="ram-free"></span><span>Your RAM: ${S.res.ram_gb} GB</span></div>
    <div id="ram-verdict" style="font-size:16px;font-weight:600"></div>
  </div>`;
}
function updateRam() {
  const r = S.res, m = ramModels().find(x => x.id === S.ui.ram); if (!m || !$('#ram-model')) return;
  const total = r.ram_gb || 16, others = r.used_by_others_gb, free = r.free_ram_gb, need = m.ram_need_gb;
  const fit = need > free ? 'no' : need > free * 0.8 ? 'tight' : 'yes';
  requestAnimationFrame(() => {
    $('#ram-others').style.width = (100 * others / total) + '%';
    $('#ram-others').textContent = `Windows & apps · ${others} GB`;
    const mb = $('#ram-model');
    mb.style.width = (100 * Math.min(need, free) / total) + '%';
    mb.style.background = fit === 'no' ? 'var(--red)' : fit === 'tight' ? 'var(--amber)' : 'var(--green)';
    mb.textContent = `AI model · ${need} GB`;
  });
  $('#ram-free').textContent = `${free} GB free right now`;
  const v = $('#ram-verdict');
  v.style.color = fit === 'no' ? 'var(--red-ink)' : fit === 'tight' ? 'var(--amber-ink)' : 'var(--green-ink)';
  v.textContent = fit === 'no' ? `✕ Too big: needs about ${need} GB but only ${free} GB is free. Your PC would freeze or crash.`
    : fit === 'tight' ? `! Tight fit: uses ${need} GB of ${free} GB free. Close other apps first.`
      : `✓ Fits: uses ${need} GB and leaves ${(free - need).toFixed(1)} GB free.`;
}

function speedCandidates() {
  const k = S.ui.task, fits = S.res.models.filter(m => m.fit !== 'no').sort((a, b) => b.tasks[k].decode_tps - a.tasks[k].decode_tps);
  if (!fits.length) return [];
  const best = S.res.verdicts.find(v => v.task === k);
  const pick = [fits[0], best && modelById(best.model_id), fits[Math.floor(fits.length / 2)], fits[fits.length - 1]].filter(Boolean);
  return [...new Map(pick.map(m => [m.id, m])).values()].slice(0, 4);
}
function speedWidget() {
  const c = speedCandidates(), k = S.ui.task;
  if (!c.length) return '<div class="hint">No model fits in this PC\'s free memory.</div>';
  if (!S.ui.speed || !c.some(m => m.id === S.ui.speed)) S.ui.speed = c[0].id;
  const m = modelById(S.ui.speed), t = m.tasks[k];
  const lvl = t.decode_tps >= 10 ? ['c-green', 'Faster than you can read'] : t.decode_tps >= 5.5 ? ['b-lab', 'About as fast as you read'] : ['c-amber', 'Slower than you read'];
  return `<div class="stack" style="gap:14px">
    <div class="row" style="gap:8px">${c.map(x => `<button class="pill ${S.ui.speed === x.id ? 'on' : ''}" data-act="speed" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>
    <div class="sm muted">Waits about <b style="color:var(--ink)">${Math.round(t.ttft_s)} s</b> to read your text, then types like this:</div>
    <div class="typer" aria-live="off"><span id="typed"></span><span class="caret">▍</span></div>
    <div class="row"><span class="chip ${lvl[0]}">${lvl[1]}</span><span class="sm muted">about ${words(t.decode_tps)} words per second</span>${badge(t.speed_source)}</div>
  </div>`;
}
function startTyping() {
  clearInterval(timers.type);
  const el = $('#typed'); if (!el || !S.ui.speed) return;
  const m = modelById(S.ui.speed); if (!m) return;
  const text = SAMPLE_OUTPUT[S.ui.task] || SAMPLE_OUTPUT.summarise;
  const cps = m.tasks[S.ui.task].decode_tps * 4; let n = 0, last = performance.now();
  el.textContent = '';
  timers.type = setInterval(() => {
    const now = performance.now(); n += cps * (now - last) / 1000; last = now;
    el.textContent = text.slice(0, Math.floor(n));
    if (n >= text.length) clearInterval(timers.type);
  }, 40);
}

function compareWidget() {
  const r = S.res, ms = r.models;
  const A = modelById(S.ui.cmpA), B = modelById(S.ui.cmpB);
  if (!A || !B) return '<div class="hint">Not enough models to compare.</div>';
  const tk = Object.keys(r.tasks);
  const avg = (m, f) => tk.reduce((s, k) => s + (f(m.tasks[k]) || 0), 0) / tk.length;
  const maxDec = Math.max(...ms.map(m => avg(m, t => t.decode_tps))), minTtft = Math.min(...ms.map(m => avg(m, t => t.ttft_s)));
  const minNeed = Math.min(...ms.map(m => m.ram_need_gb)), minSize = Math.min(...ms.map(m => m.file_mb));
  const bestQ = k => Math.max(...ms.map(m => m.tasks[k].quality || 0)) || 1;
  const vals = m => [avg(m, t => t.decode_tps) / maxDec, tk.reduce((s, k) => s + (m.tasks[k].quality || 0) / bestQ(k), 0) / tk.length,
    minNeed / m.ram_need_gb, minTtft / avg(m, t => t.ttft_s), minSize / m.file_mb];
  const axes = ['Speed', 'Quality', 'Light on memory', 'Quick to start', 'Small download'];
  const opts = sel => ms.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)}${m.on_pc ? '' : ' (test lab)'}</option>`).join('');
  return `<div class="stack" style="gap:10px">
    <div class="row" style="flex-wrap:nowrap"><span class="dot" style="background:var(--accent);width:12px;height:12px"></span><select class="sel" style="flex:1" data-input="cmpA" aria-label="First model">${opts(S.ui.cmpA)}</select></div>
    <div class="row" style="flex-wrap:nowrap"><span class="dot" style="background:var(--amber);width:12px;height:12px"></span><select class="sel" style="flex:1" data-input="cmpB" aria-label="Second model">${opts(S.ui.cmpB)}</select></div>
    ${Charts.radar({ axes, series: [{ name: A.name, color: CHART_COLORS.accent, values: vals(A) }, { name: B.name, color: CHART_COLORS.amber, values: vals(B) }] })}
    <div class="small muted">Quality is the average across your tasks, compared with the best model. Missing quality data counts as zero.</div>
  </div>`;
}

function costWidget() {
  const c = S.res.costs;
  const local = c.extra_watts_while_running * c.hours_per_day * c.days_per_month / 1000 * c.electricity_rm_per_kwh;
  const sub = c.subscription_rm_per_month, mx = Math.max(local, sub);
  return `<section class="card"><h2>Compared with paying for ChatGPT or Claude</h2>
    <div style="display:grid;grid-template-columns:minmax(140px,230px) minmax(0,1fr);gap:12px 16px;align-items:center" class="sm">
      <div>Running it on this PC (electricity)</div><div class="row" style="flex-wrap:nowrap"><div class="growx" style="height:30px;width:${Math.max(2, 90 * local / mx)}%;background:var(--green);border-radius:8px"></div><b>${rm(local)}</b></div>
      <div>${esc(c.subscription_label)}</div><div class="row" style="flex-wrap:nowrap"><div class="growx" style="height:30px;width:${90 * sub / mx}%;background:var(--gray);border-radius:8px;animation-delay:.12s"></div><b>${rm(sub)}</b></div>
    </div>
    <div style="font-size:16px;font-weight:600">You'd save about ${rm(sub - local)} a month by running it here.</div>
    <div class="small muted">Assumes ${c.hours_per_day} h of AI use a day, ${c.extra_watts_while_running} W extra power while it runs and RM ${c.electricity_rm_per_kwh.toFixed(2)} per kWh. Change these in data/costs.json.</div>
  </section>`;
}

function detailsTable() {
  const k = S.ui.task, r = S.res;
  const rows = [...r.models].sort((a, b) => a.file_mb - b.file_mb);
  return `<div class="hint" style="margin-bottom:8px">For: ${esc(r.tasks[k].label)} (change it with the buttons above).</div><div class="tbl"><table>
    <tr><th>Model</th><th>Where</th><th>Words/s</th><th>Wait for first word</th><th>Time per job</th><th>Memory needed</th><th>Quality</th><th>Speed from</th><th>Quality from</th></tr>
    ${rows.map(m => { const t = m.tasks[k]; return `<tr><td><b>${esc(m.name)}</b> <span class="faint small">${esc(m.quant || '')}</span></td><td>${m.on_pc ? 'Your PC' : 'Test lab'}</td>
      <td>${words(t.decode_tps)}</td><td>${t.ttft_s} s</td><td>${t.job_s} s</td><td>${m.ram_need_gb} GB ${m.fit === 'no' ? '<span class="badge b-red">too big</span>' : ''}</td>
      <td>${t.quality != null ? t.quality.toFixed(3) + (t.quality_ci ? ` <span class="faint small">±${((t.quality_ci[1] - t.quality_ci[0]) / 2).toFixed(3)}</span>` : '') : '—'}</td>
      <td>${badge(t.speed_source)}</td><td>${t.quality_source ? badge(t.quality_source) : '—'}</td></tr>`; }).join('')}
  </table></div>`;
}

/* ---------- help me buy ---------- */
const TIER = {
  budget: { title: 'Budget', flag: null },
  just_right: { title: 'Just right', flag: 'Just right for you' },
  overkill: { title: 'Overkill', flag: null },
};
const KINDS = [['laptop', 'Laptop'], ['desktop', 'Desktop & mini PC'], ['any', 'Any']];
const pcIcon = kind => kind === 'laptop'
  ? '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#B9B7B0" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>'
  : '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#B9B7B0" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="1.5"/><path d="M10 7h4M12 17h.01"/></svg>';
const pcById = id => S.buy.data && S.buy.data.all.find(p => p.id === id);
const channelText = p => p.bus_bits <= 64 ? 'Single channel' : p.bus_bits >= 256 ? 'Wide 256-bit' : 'Dual channel';
const levelDot = p => `<span class="dot d-${p.level}" style="width:12px;height:12px"></span>`;
// Quality is shown as rounded levels (see buy.py quality_level): a few percent on 200 documents is noise.
const QL = { 3: 'Top quality', 2: 'Near top', 1: 'Passes', 0: 'Below pass mark' };
const qMeter = (lv, label = true) => `<span class="qm q${lv}" role="img" aria-label="${QL[lv]}" title="${QL[lv]}"><i></i><i></i><i></i>${label ? `<span>${QL[lv]}</span>` : ''}</span>`;
const jobText = r => r[0] === r[1] ? `${r[0]} s` : `${r[0]}–${r[1]} s`;
function wordsRange(p) {
  const t = p.tasks[p.weakest]; if (!t || !t.words_range || t.words_range[0] == null) return '';
  const [a, b] = t.words_range; return `${Math.round(a)}–${Math.round(b)} words/s`;
}
function pcPicture(p, cls = 'pic') {
  return `<div class="${cls}">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">` : pcIcon(p.kind)}</div>`;
}
function cpuChip(p) {
  return `<span class="cpu-chip">${p.cpu_image ? `<img src="${esc(p.cpu_image)}" alt="" loading="lazy">` : ''}${esc(p.cpu)}</span>`;
}
function whyList(items, max = 99) {
  const ic = { ok: ['w-ok', '✓'], warn: ['w-warn', '!'], bad: ['w-bad', '✕'], info: ['w-info', 'i'] };
  return `<ul class="why">${items.slice(0, max).map(w => `<li><span class="wi ${ic[w.kind][0]}">${ic[w.kind][1]}</span><span>${esc(w.text)}</span></li>`).join('')}</ul>`;
}

function buyView() {
  const b = S.buy, hidden = b.data ? b.data.hidden_other : 0;
  return `<div class="stack">
    <div class="between" style="align-items:flex-end">
      <div><div class="eyebrow row">Help me buy <span class="badge b-predicted">All results estimated</span> <span class="badge b-simulated">Prices checked Dec 2026</span></div>
      <h1 style="margin-top:6px">Find a PC that's just right</h1>
      <div class="muted" style="margin-top:6px">PCs sold in Malaysia, scored on the AI tasks you pick. We look at memory speed first, because that's what makes local AI fast.</div></div>
    </div>
    <section class="card buy-inputs">
      <div class="stack" style="gap:10px"><b class="sm">1. What will AI do? <span class="faint" style="font-weight:500">Pick one or more</span></b>
        ${TASKS.map(t => { const on = b.tasks.has(t.key); return `<button class="opt opt-tick ${on ? 'on' : ''}" data-act="btask" data-key="${t.key}" aria-pressed="${on}"><span class="tick ${on ? 'on' : ''}"><span>✓</span></span>${t.name}</button>`; }).join('')}</div>
      <div class="stack" style="gap:10px"><label for="budget" class="sm" style="font-weight:700">2. Your budget</label>
        <div class="disp" style="font-size:30px;font-weight:700" id="budget-text">Up to ${rm(b.budget)}</div>
        <input id="budget" type="range" min="1500" max="10000" step="100" value="${b.budget}" data-input="budget">
        <div class="between small muted"><span>RM 1,500</span><span>RM 10,000</span></div></div>
      <div class="stack" style="gap:10px"><b class="sm">3. Type of computer</b>
        ${KINDS.map(([k, l]) => `<button class="opt ${b.kind === k ? 'on' : ''}" data-act="bkind" data-key="${k}" aria-pressed="${b.kind === k}">${l}</button>`).join('')}
        <button class="switch ${b.other ? 'on' : ''}" data-act="bother" role="switch" aria-checked="${b.other}"><span class="knob"></span>Include Mac and ARM laptops${!b.other && hidden ? ` <span class="faint">(${hidden} hidden)</span>` : ''}</button></div>
    </section>
    ${modelBar()}
    <div id="buy-out">${buyOut()}</div>
  </div>`;
}

function buyOut() {
  const d = S.buy.data;
  if (!d) return `<div class="grid3">${[1, 2, 3].map(() => '<div class="option"><div class="pic shimmer" style="width:100%;height:150px"></div><span class="shimmer"></span><span class="shimmer" style="width:50%"></span></div>').join('')}</div>`;
  if (!d.options.length) return '<div class="card"><b>No PCs match these filters.</b><span class="muted">Try "Any" type or include Mac and ARM laptops.</span></div>';
  const avoidIds = new Set(d.avoid.map(a => a.id));
  return `<div class="stack" style="gap:22px">
    ${modeBanner(d)}
    ${yourPcBanner(d)}
    <div class="grid3 stagger options3">${d.options.map(o => optionCard(o, d)).join('')}</div>
    ${d.stretch ? `<div class="stretch fade"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19L19 5M9 5h10v10"/></svg><span>${esc(d.stretch.text)}</span><button class="link" data-act="pc" data-id="${d.stretch.id}">See it</button></div>` : ''}
    ${ladderCard(d)}
    <div class="grid2">
      ${avoidCard(d)}
      ${upgradeCard(d)}
    </div>
    ${worthCard(d, avoidIds)}
    ${allList(d, avoidIds)}
    ${howBlock(d)}
  </div>`;
}

/* What spending more unlocks: per task, the cheapest PC reaching each quality level within 2 minutes per job */
function ladderStep(s) {
  return `<div class="lad-step ${s.jr_top ? 'jr' : ''}">
    <button class="lad-main" data-act="pc" data-id="${esc(s.pc)}">
      ${qMeter(s.level)}
      <span class="lad-price disp">from ${rm(s.price_rm)}${s.over_budget ? '<span class="lad-over">over budget</span>' : ''}</span>
      <span class="small muted lad-pc">${esc(s.name)}</span>
      <span class="lad-run"><span class="dot d-${s.quick ? 'green' : 'amber'}"></span>${esc(s.model)} · about ${s.job_s} s${s.quick ? '' : ' per job'}</span>
      ${s.jr_top ? '<span class="lad-jr">✓ Your Just right pick reaches this</span>' : ''}
    </button>
    ${s.quick_pc ? `<button class="lad-quick" data-act="pc" data-id="${esc(s.quick_pc.pc)}"><span>Under 30 s</span><b>${rm(s.quick_pc.price_rm)}</b>${s.quick_pc.over_budget ? '<span class="lad-over">over budget</span>' : ''}<span class="lad-pc">${esc(s.quick_pc.name)}</span></button>` : ''}
  </div>`;
}
function ladderCard(d) {
  if (!d.ladder) return '';
  const cheapest = Math.min(...d.all.map(p => p.price_rm));
  return `<section class="card ladder">
    <div class="between"><h2>What spending more unlocks</h2><span class="badge b-lab">Quality by task</span></div>
    <div class="hint">A PC can't make a model smarter. It decides which models it can run in 2 minutes or less per job. Each step is the cheapest PC on this list that reaches that quality.</div>
    <div class="lad-rows">${d.ladder.map(row => {
      const st = row.steps, last = st[st.length - 1];
      const jr = st.filter(x => x.just_right).pop(); st.forEach(x => { x.jr_top = x === jr; });
      const note = !st.length ? 'No PC on this list runs a model that passes this task.'
        : st.length === 1 && last.level === 3 && last.price_rm === cheapest ? 'The cheapest PC already gets top quality. Spending more only buys speed.'
        : last.level < 3 ? `No PC on this list reaches top quality (${esc(row.best_model)} is the best we tested).`
        : st.length > 1 ? `Spending ${rm(last.price_rm - st[0].price_rm)} more moves you from ${QL[st[0].level].toLowerCase()} to top quality.`
        : last.level === 3 ? 'Nothing cheaper passes. The first PC that does already gets top quality.' : '';
      const ghost = st.length && last.level < 3 ? `<span class="lad-arrow">→</span><div class="lad-step ghost"><div class="lad-main">${qMeter(3)}<span class="small muted">Not on this list</span></div></div>` : '';
      return `<div class="lad-row">
        <div class="lad-task"><b>${SHORT_TASK[row.key] || esc(row.label)}</b><span class="small muted">${note}</span></div>
        <div class="lad-steps">${st.map(ladderStep).join('<span class="lad-arrow">→</span>')}${ghost}</div>
      </div>`; }).join('')}</div>
    <div class="small faint">Quality levels are rounded on purpose: models within about 4% of the best one we tested count as top quality, because 200 test documents can't tell them apart.</div>
  </section>`;
}
const WORTH = {
  overall: { label: 'Overall', hint: 'Each dot is a PC. Higher = your tasks run better (speed and quality together). Past a point the line goes flat: more money buys very little.',
             y: p => p.score, value: p => `score ${p.score}` },
  speed: { label: 'Speed', hint: 'Speed alone: how quickly the slowest of your tasks finishes. The line shows the fastest you can get at each price.',
           y: p => p.quality ? p.quality.speed_score : p.score, value: p => `speed ${p.quality ? p.quality.speed_score : p.score}`, frontier: true, yTitle: 'Speed (0–100) →' },
  quality: { label: 'Quality', hint: 'Quality alone, for your weakest task. The steps show the price where a PC first runs a better model in time.',
             y: p => (p.quality ? p.quality.level : 0) * 100 / 3, value: p => QL[p.quality ? p.quality.level : 0].toLowerCase(), frontier: true,
             ticks: [0, 1, 2, 3].map(v => ({ v: v * 100 / 3, label: QL[v].replace(' quality', '').replace('Below pass mark', 'Below mark') })),
             yTitle: 'Quality (weakest task) →' },
};
function worthCard(d, avoidIds) {
  const auto = !(d.mode && d.mode.kind === 'chosen'), view = auto ? S.buy.chart : 'overall', w = WORTH[view];
  return `<section class="card" id="worth">
    <div class="between"><h2>Is spending more worth it?</h2>
      ${auto ? `<div class="ptabs" role="tablist" aria-label="Chart view">${Object.entries(WORTH).map(([k, v]) => `<button role="tab" aria-selected="${view === k}" class="${view === k ? 'on' : ''}" data-act="bchart" data-key="${k}">${v.label}</button>`).join('')}</div>` : ''}</div>
    <div class="between" style="align-items:flex-start"><div class="hint" style="flex:1;min-width:240px">${w.hint}</div><div class="legend"><span class="lg"><i style="background:var(--accent)"></i>Recommended</span><span class="lg"><i style="background:#fff;border:2px solid var(--gray)"></i>Others</span><span class="lg"><i style="background:#F3C9C1"></i>Avoid</span></div></div>
    ${Charts.priceScore({ points: d.all.map(p => { const o = d.options.find(x => x.id === p.id); return { id: p.id, x: p.price_rm, y: w.y(p), value: w.value(p), label: p.name, tier: o && o.tier, tierLabel: o && TIER[o.tier].title, avoid: avoidIds.has(p.id) }; }),
      budget: d.budget, frontier: w.frontier, ticks: w.ticks, yTitle: w.yTitle })}
  </section>`;
}

function yourPcBanner(d) {
  const y = d.your_pc; if (!y) return '';
  return `<div class="yourpc fade ${y.enough ? 'good' : ''}">
    <span class="icon-box" style="width:40px;height:40px;border-radius:12px;background:#fff">${icon.pc.replace('width="26" height="26"', 'width="20" height="20"')}</span>
    <div style="flex:1;min-width:220px"><div class="small muted" style="font-weight:600">Before you buy: your current PC</div><div style="font-weight:600">${esc(y.text)}</div></div>
    ${y.source === 'estimated' ? '<button class="ghost sm" data-act="go" data-to="setup">Check my PC for a real number</button>' : badge(y.source === 'simulated' ? 'simulated' : 'measured')}
  </div>`;
}

function optionCard(o, d) {
  const p = pcById(o.id), t = TIER[o.tier];
  let flag = t.flag;
  if (o.tier === 'just_right' && p.rank < 3) flag = p.price_rm <= d.budget ? `Best within ${rm(d.budget)}` : 'Cheapest that works';
  return `<article class="option lift ${o.tier === 'just_right' ? 'best' : ''}">
    ${flag ? `<span class="flag">${esc(flag)}</span>` : ''}
    <div class="between"><span class="tier">${t.title.toUpperCase()}</span><span class="row" style="gap:6px">${p.over_budget ? '<span class="badge b-red">Over budget</span>' : ''}${p.confidence !== 'High' ? `<span class="badge ${p.confidence === 'Low' ? 'b-red' : 'b-predicted'}">${p.confidence} confidence</span>` : ''}</span></div>
    ${pcPicture(p)}
    <div><div style="font-weight:700;font-size:17px">${esc(p.name)}</div><div class="small muted">${esc(p.sku || '')}</div></div>
    <div class="price disp">${rm(p.price_rm)}</div>
    ${cpuChip(p)}
    <div class="row" style="gap:6px"><span class="chip-s">${p.ram_gb} GB ${esc(p.mem_type)}</span><span class="chip-s ${p.bus_bits <= 64 ? 'warn' : ''}">${channelText(p)}</span><span class="chip-s">~${p.eff_gbps} GB/s for AI</span></div>
    <div class="verdict-line">${levelDot(p)}<b>${esc(p.verdict)}</b>${wordsRange(p) ? `<span class="muted sm">· ${wordsRange(p)}</span>` : ''}</div>
    ${runChain(p, d)}
    ${whyList(p.why, 2)}
    ${o.catch ? `<div class="catch">${esc(o.catch)}</div>` : ''}
    <button class="ghost" data-act="pc" data-id="${p.id}" style="margin-top:auto;justify-content:center">See details <span class="arrow">→</span></button>
  </article>`;
}

function avoidCard(d) {
  const list = d.avoid.slice(0, 4);
  return `<section class="card">
    <div class="between"><h2>Don't overpay</h2><span class="badge b-red">${d.avoid.length} to avoid</span></div>
    <div class="hint">These cost the same as, or more than, another PC on the list that does your tasks better.</div>
    ${list.length ? `<div class="stack" style="gap:10px">${list.map(a => { const p = pcById(a.id), q = pcById(a.better_id); return `
      <button class="avoid-row" data-act="pc" data-id="${p.id}">
        ${pcPicture(p, 'thumb')}
        <span class="grow1"><span class="row" style="gap:8px"><b>${esc(p.name)}</b><span class="muted sm">${rm(p.price_rm)}</span></span>
        <span class="sm muted">${esc(a.text)}</span></span>
        <span class="vs"><span class="small muted">instead</span>${pcPicture(q, 'thumb sm')}</span>
      </button>`; }).join('')}</div>` : '<div class="empty-note">Nothing to avoid with these filters. Every PC here is fair for its price.</div>'}
  </section>`;
}

function upgradeCard(d) {
  const list = d.upgrades;
  return `<section class="card">
    <div class="between"><h2>Upgrade instead?</h2><span class="badge b-lab">Second memory stick</span></div>
    <div class="hint">Single-stick PCs with a free slot, scored again with a matching second stick (RAM prices from late 2026).</div>
    ${list.length ? `<div class="stack" style="gap:12px">${list.map(u => { const p = pcById(u.id); const mx = Math.max(u.after.eff_gbps, 1);
      return `<div class="upg">
        <div class="row" style="gap:10px">${pcPicture(p, 'thumb')}<div class="grow1"><b>${esc(p.name)}</b><div class="small muted">${rm(p.price_rm)} + ${rm(u.stick_rm)} for ${esc(u.stick)} = <b style="color:var(--ink)">${rm(u.total_rm)}</b></div></div>
        <span class="badge ${u.worth_it ? 'b-measured' : 'b-simulated'}">${u.worth_it ? 'Worth it' : 'Not worth it'}</span></div>
        <div class="bars2">
          <div class="b-row"><span>Now</span><div><i class="growx" style="width:${100 * u.before.eff_gbps / mx}%;background:var(--gray)"></i></div><b>${u.before.eff_gbps} GB/s</b></div>
          <div class="b-row"><span>Upgraded</span><div><i class="growx" style="width:100%;background:var(--accent);animation-delay:.15s"></i></div><b>${u.after.eff_gbps} GB/s</b></div>
        </div>
        <div class="sm muted">${esc(u.text)}</div>
      </div>`; }).join('')}</div>` : '<div class="empty-note">No single-stick PCs with a free slot in these results.</div>'}
  </section>`;
}

function allList(d, avoidIds) {
  const b = S.buy;
  let rows = [...d.all];
  if (b.hideAvoid) rows = rows.filter(p => !avoidIds.has(p.id));
  if (b.sort === 'match') rows.sort((x, y) => (x.over_budget - y.over_budget) || (y.rank - x.rank) || (y.score - x.score) || (x.price_rm - y.price_rm));
  if (b.sort === 'price') rows.sort((x, y) => x.price_rm - y.price_rm);
  if (b.sort === 'speed') rows.sort((x, y) => y.eff_gbps - x.eff_gbps);
  const picks = Object.fromEntries(d.options.map(o => [o.id, TIER[o.tier].title]));
  return `<section class="card" id="all-pcs">
    <div class="between"><h2>All ${d.all.length} PCs</h2>
      <div class="row" style="gap:8px">${[['match', 'Best match'], ['price', 'Price'], ['speed', 'AI speed']].map(([k, l]) => `<button class="pill ${b.sort === k ? 'on' : ''}" data-act="bsort" data-key="${k}">${l}</button>`).join('')}
      <button class="switch sm ${b.hideAvoid ? 'on' : ''}" data-act="bhide" role="switch" aria-checked="${b.hideAvoid}"><span class="knob"></span>Hide PCs to avoid</button></div></div>
    <div class="pc-list">${rows.map((p, i) => `
      <button class="pc-row fade" style="animation-delay:${Math.min(i, 12) * 25}ms" data-act="pc" data-id="${p.id}">
        ${pcPicture(p, 'thumb')}
        <span class="grow1"><span class="row" style="gap:8px"><b>${esc(p.name)}</b>${picks[p.id] ? `<span class="badge b-lab">${picks[p.id]}</span>` : ''}${avoidIds.has(p.id) ? '<span class="badge b-red">Avoid</span>' : ''}${p.platform !== 'x86' ? `<span class="badge b-predicted">${p.platform === 'mac' ? 'macOS' : 'ARM'}</span>` : ''}</span>
        <span class="small muted">${esc(p.cpu)} · ${p.ram_gb} GB ${esc(p.mem_type)} · ${channelText(p).toLowerCase()}</span></span>
        <span class="pr-verdict">${levelDot(p)}<span class="sm">${esc(p.verdict)}</span></span>
        <span class="pr-speed sm muted">${wordsRange(p) || '—'}</span>
        <span class="pr-price"><b>${rm(p.price_rm)}</b>${p.over_budget ? '<span class="small" style="color:var(--red-ink)">over budget</span>' : ''}</span>
      </button>`).join('')}</div>
  </section>`;
}

function howBlock(d) {
  const e = d.efficiency;
  return `<section class="acc ${S.buy.howOpen ? 'open' : ''}" id="how">
    <button data-act="how" aria-expanded="${S.buy.howOpen}">How we worked this out ${icon.chev}</button>
    ${S.buy.howOpen ? `<div class="inner fade stack sm" style="gap:8px">
      <div>1. <b>Memory speed sets AI speed.</b> Spec bandwidth = memory speed (MT/s) × bus width ÷ 8000. One stick = 64-bit (single channel), two sticks or soldered dual = 128-bit, Ryzen AI Max = 256-bit.</div>
      <div>2. <b>Real-world share.</b> A real PC reaches about ${Math.round(e.mid * 100)}% of that (calibrated on tested machines). We also check ${Math.round(e.low * 100)}% and ${Math.round(e.high * 100)}%, so speeds are ranges. A verdict that changes inside that range is treated as unsafe.</div>
      ${d.mode && d.mode.kind === 'chosen'
        ? '<div>3. <b>Your models.</b> Every model you chose must fit in RAM (after 4 GB for Windows) and finish each task in time: 30 s or less per job is good, up to 2 minutes is slow. Quality is not part of the verdict: you saw it in the picker. Untested models are judged on fit and speed only.</div>'
        : `<div>3. <b>Each task.</b> Every tested model that fits in RAM (after 4 GB for Windows) is scored: time per job and whether its quality passes the task's bar. ${d.prefer === 'quality'
            ? 'You chose <b>More accurate</b>: we pick the model at the highest quality level that finishes in 2 minutes or less, then the quickest one at that level.'
            : 'You chose <b>Faster answers</b>: a quick model that is good enough beats a more accurate slow one.'} Quality levels compare each model with the best one we tested: within 4% counts as top quality, within 10% as near top. They are rounded because 200 test documents can't separate closer models.</div>`}
      <div>4. <b>Several tasks.</b> A PC is only as good as its weakest task.</div>
      <div>5. <b>Just right</b> = the cheapest PC at the best level you can reach within your budget. <b>Avoid</b> = another PC costs the same or less and does better. <b>Upgrade</b> = the same PC with a second memory stick, priced from data/upgrades.json.</div>
      <div class="muted">PC data comes from your research workbook (tools/import_pcs.py). Every number here is an estimate: no model was run on these PCs.</div></div>` : ''}
  </section>`;
}

/* ----- AI models: "let us pick" or "choose myself" ----- */
const SHORT_TASK = { summarise: 'Summarise', extract: 'Pull info', redact: 'Hide details' };
const gb = mb => (mb / 1024 * 1.048576).toFixed(1);  // MiB -> GB as shops write it
const pickedModels = () => (S.mdata ? S.mdata.models : []).filter(m => S.buy.models.has(m.id));
function modelChip(m, extra = '') {
  return `<span class="m-chip ${m.tested ? '' : 'untested'}">${m.tested ? '' : '<span class="m-warn" title="Quality not tested">!</span>'}${esc(m.name)}${extra}</span>`;
}
function modelBar() {
  const b = S.buy, pick = b.modelMode === 'pick' && b.models.size, ms = pickedModels();
  const need = ms.length ? Math.max(...ms.map(m => m.ram_need_gb)) : 0;
  return `<section class="card model-bar" id="model-bar">
    <div class="between"><b class="sm">4. Which AI models? <span class="faint" style="font-weight:500">Optional</span></b>
      ${pick ? `<span class="small muted">Needs at least <b style="color:var(--ink)">${need.toFixed(1)} GB</b> free RAM</span>` : ''}</div>
    <div class="seg2">
      <button class="opt mm ${!pick ? 'on' : ''}" data-act="mmode" data-key="auto" aria-pressed="${!pick}">
        <span class="mm-ic">✦</span><span><b>Let us pick the best</b><span class="small muted">For each task we use the quickest model that passed our tests. Best if you're not sure.</span></span></button>
      <button class="opt mm ${pick ? 'on' : ''}" data-act="mmode" data-key="pick" aria-pressed="${!!pick}">
        <span class="mm-ic">☰</span><span><b>Choose models myself</b><span class="small muted">Compare our benchmark results and pick the models the PC must run.</span></span></button>
    </div>
    ${pick ? `<div class="row m-picked">${ms.map(m => modelChip(m)).join('')}<button class="ghost sm" data-act="picker">Change models</button></div>`
      : `<div class="prefer"><div class="stack" style="gap:1px"><b class="sm">Speed or accuracy?</b><span class="small muted">When a more accurate model fits but takes longer, which should we pick?</span></div>
        <div class="ptabs" role="radiogroup" aria-label="Speed or accuracy">${[['speed', 'Faster answers'], ['quality', 'More accurate']].map(([k, l]) =>
          `<button role="radio" aria-checked="${b.prefer === k}" class="${b.prefer === k ? 'on' : ''}" data-act="bprefer" data-key="${k}">${l}</button>`).join('')}</div></div>`}
  </section>`;
}

function refCell(m) {
  const r = m.reference;
  if (!r) return '<span class="m-fact"><em>General quiz (MMLU)</em><b class="faint">No public score</b></span>';
  return `<span class="m-fact"><em>General quiz (MMLU)</em><b>${r.value}</b><span>${esc(r.variant || '')}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">source</a>` : ''}</span></span>`;
}
function scoreCell(m, t, top) {
  const q = m.quality[t.key], used = S.buy.tasks.has(t.key);
  const head = `<span class="m-cell-h"><b>${SHORT_TASK[t.key] || esc(t.label)}</b>${used ? '' : '<span class="m-notpicked">not one of your tasks</span>'}</span>`;
  if (!q) return `<span class="m-cell none ${used ? '' : 'dim'}">${head}<span class="small">Not tested</span></span>`;
  const w = Math.max(4, Math.min(100, 100 * q.score / top)), mark = Math.min(100, 100 * t.threshold / top);
  return `<span class="m-cell ${q.pass ? 'pass' : 'fail'} ${used ? '' : 'dim'}" title="${esc(t.metric)} ${q.score.toFixed(3)} (pass mark ${t.threshold})">${head}
    <span class="m-bar"><i class="growx" style="width:${w}%"></i><em style="left:${mark}%"></em></span>
    <span class="m-val"><b>${q.score.toFixed(2)}</b><span>${q.pass ? 'Passes' : 'Below pass mark'}</span></span>
    <span class="m-metric">${esc(t.metric)} · pass ≥ ${t.threshold}</span></span>`;
}
// one small verdict per task the user picked (all tasks if none picked): the only quality info in the closed row
function verdicts(m, tasks) {
  if (!m.tested) return '<span class="vd vd-warn">Quality not tested</span>';
  const keys = tasks.filter(t => S.buy.tasks.has(t.key));
  return (keys.length ? keys : tasks).map(t => {
    const q = m.quality[t.key], ok = q && q.pass;
    return `<span class="vd ${ok ? 'vd-ok' : ''}" title="${q ? `${esc(t.metric)} ${q.score.toFixed(2)} (pass ≥ ${t.threshold})` : 'Not tested'}">${ok ? '✓' : '–'} ${SHORT_TASK[t.key]}</span>`;
  }).join('');
}
function modelDetail(m, tasks, tops) {
  return `<div class="m-detail" id="md-${esc(m.id)}">
    ${m.tested ? `<div class="m-scores">${tasks.map(t => scoreCell(m, t, tops[t.key])).join('')}</div>
      <div class="m-key"><span><i class="k-pass"></i>Passes</span><span><i class="k-fail"></i>Below pass mark</span><span><i class="k-mark"></i>Pass mark</span><span>Scored on 200 real documents per task</span></div>`
      : `<div class="note warn small"><b>Not benchmarked on your tasks.</b> Memory and speed are still predicted from the file size, the same way as for tested models.</div>`}
    <div class="m-facts">
      <span class="m-fact"><em>Model</em><b>${m.params_b ? m.params_b + 'B' : '—'}</b><span>${esc(m.quant || '')} · ${gb(m.file_mb)} GB file${m.maker ? ' · ' + esc(m.maker) : ''}</span></span>
      <span class="m-fact"><em>Memory</em><b>${m.ram_need_gb.toFixed(1)} GB</b><span>${m.min_pc_ram_gb ? m.min_pc_ram_gb + ' GB PC or more' : 'Too big for our PCs'}</span></span>
      ${refCell(m)}
    </div>
    ${m.note ? `<div class="small" style="color:var(--amber-ink)">${esc(m.note)}</div>` : ''}
    ${!m.tested && m.lib_id ? `<button type="button" class="link small" data-act="bench-model" data-lib="${esc(m.lib_id)}" style="align-self:flex-start">Benchmark it on this PC →</button>` : ''}
  </div>`;
}
function modelRow(m, tasks, tops) {
  const on = S.picker.draft.has(m.id), open = S.picker.open === m.id;
  const meta = [m.params_b ? m.params_b + 'B' : '', gb(m.file_mb) + ' GB'].filter(Boolean).join(' · ');
  return `<div class="mrow ${on ? 'on' : ''} ${open ? 'open' : ''} ${m.tested ? '' : 'untested'}" data-row="${esc(m.id)}">
    <label class="m-main">
      <input type="checkbox" data-mpick="${esc(m.id)}" ${on ? 'checked' : ''} aria-label="Pick ${esc(m.name)}">
      <span class="tick ${on ? 'on' : ''}"><span>✓</span></span>
      <span class="m-name"><span class="m-title"><b>${esc(m.name)}</b>${m.badges.map(x => `<span class="m-tag ${x.text.startsWith('Best') ? 'best' : ''}">${esc(x.text)}</span>`).join('')}</span>
        <span class="m-meta">${meta}${m.on_your_pc ? ' · <span class="m-here">on your PC</span>' : ''}${m.kind === 'yours' ? ' · <span class="m-here">found on your PC</span>' : ''}</span></span>
      <span class="m-vds">${verdicts(m, tasks)}</span>
      <span class="m-ram"><b>${m.ram_need_gb.toFixed(1)} GB</b><span>RAM</span></span>
    </label>
    <button type="button" class="m-exp" data-act="picker-row" data-id="${esc(m.id)}" aria-expanded="${open}" aria-controls="md-${esc(m.id)}" aria-label="${open ? 'Hide' : 'Show'} details for ${esc(m.name)}">${icon.chev}</button>
    ${open ? modelDetail(m, tasks, tops) : ''}
  </div>`;
}
function pickerFoot() {
  const d = S.mdata, picks = d.models.filter(m => S.picker.draft.has(m.id));
  if (!picks.length) return `<div class="grow1 sm muted">Tick at least one model.</div>
    <button class="ghost" data-act="picker-suggest">Suggest for my tasks</button><button class="btn" disabled>Use these models</button>`;
  const need = Math.max(...picks.map(m => m.ram_need_gb)), b = S.buy;
  const pcs = d.pcs.filter(p => (b.kind === 'any' || p.kind === b.kind) && (b.other || p.platform === 'x86') && p.ram_gb - d.os_reserve_gb >= need)
    .sort((x, y) => x.price_rm - y.price_rm);
  const untested = picks.filter(m => !m.tested).length;
  const cover = [...S.buy.tasks].map(k => { const ok = picks.some(m => m.quality[k] && m.quality[k].pass);
    return `<span class="cov ${ok ? 'ok' : ''}">${ok ? '✓' : '–'} ${SHORT_TASK[k]}</span>`; }).join('');
  return `<div class="grow1 stack" style="gap:3px;min-width:0">
      <span class="row small" style="gap:6px"><b class="sm">${picks.length} model${picks.length > 1 ? 's' : ''} · ${need.toFixed(1)} GB RAM</b>${cover}${untested ? `<span class="cov">${untested} untested</span>` : ''}</span>
      <span class="small muted">${pcs.length ? `Cheapest PC with enough memory: <b style="color:var(--ink)">${esc(pcs[0].name)}, ${rm(pcs[0].price_rm)}</b>` : 'No PC on our list has enough memory with these filters.'}</span></div>
    <button class="ghost" data-act="picker-clear">Clear</button>
    <button class="btn" data-act="picker-use">Use ${picks.length === 1 ? 'this model' : `these ${picks.length}`} <span class="arrow">→</span></button>`;
}
function pickerTops() {
  const d = S.mdata, tested = d.models.filter(m => m.tested);
  return Object.fromEntries(d.tasks.map(t => [t.key, Math.max(t.threshold, ...tested.map(m => (m.quality[t.key] || {}).score || 0)) * 1.08]));
}
function pickerTabs() {
  const d = S.mdata, tested = d.models.filter(m => m.tested), more = d.models.filter(m => !m.tested);
  const tab = (key, label, arr) => { const on = (key === 'more') === !!S.picker.more, n = arr.filter(m => S.picker.draft.has(m.id)).length;
    return `<button role="tab" aria-selected="${on}" class="${on ? 'on' : ''}" data-act="picker-tab" data-tab="${key}">${label} <span class="tab-n">${arr.length}</span>${n ? `<span class="tab-sel" title="${n} ticked">${n}</span>` : ''}</button>`; };
  return tab('tested', 'Benchmarked', tested) + tab('more', 'Not tested', more);
}
function pickerView() {
  const d = S.mdata, tasks = d.tasks, tops = pickerTops();
  const tested = d.models.filter(m => m.tested), more = d.models.filter(m => !m.tested);
  const list = S.picker.more ? more : tested;
  return `<div class="modal-bg" data-act="picker-close"></div>
  <div class="modal picker" role="dialog" aria-modal="true" aria-labelledby="picker-title">
    <div class="modal-head between">
      <div><h2 id="picker-title">Choose AI models</h2>
      <div class="sm muted">The PC you buy must run every model you tick.</div></div>
      <button class="ghost sm" data-act="picker-close" aria-label="Close">✕</button></div>
    <div class="picker-bar">
      <div class="ptabs" role="tablist">${pickerTabs()}</div>
      <span class="small faint">${S.picker.more ? 'Fit and speed only' : `Showing ${S.buy.tasks.size ? 'your tasks' : 'all tasks'} · open a row for scores`}</span>
    </div>
    <div class="modal-body">
      ${S.picker.more ? `<div class="note warn small"><b>Quality unknown.</b> We haven't benchmarked these on your tasks. Models on this PC have a "Benchmark it" link in their details that moves them into the Benchmarked list. ${esc(d.reference_note || '')}</div>` : ''}
      <div class="mgrid">${list.map(m => modelRow(m, tasks, tops)).join('')}</div>
    </div>
    <div class="modal-foot" id="picker-foot">${pickerFoot()}</div>
  </div>`;
}
function rerenderPicker() {
  const r = $('#modal-root'), b = r.querySelector('.modal-body'), y = b ? b.scrollTop : 0;
  r.innerHTML = pickerView(); const nb = r.querySelector('.modal-body'); if (nb) nb.scrollTop = y;
}
// open/close one row in place: no full re-render, so the window keeps its size and scroll position
function togglePickerRow(id) {
  const d = S.mdata, tops = pickerTops(), prev = S.picker.open;
  S.picker.open = prev === id ? null : id;
  const swap = mid => { const el = document.querySelector(`.mrow[data-row="${CSS.escape(mid)}"]`), m = d.models.find(x => x.id === mid);
    if (el && m) el.outerHTML = modelRow(m, d.tasks, tops); };
  const body = $('#modal-root .modal-body'), keep = document.querySelector(`.mrow[data-row="${CSS.escape(id)}"]`);
  const before = keep ? keep.getBoundingClientRect().top : 0;
  if (prev && prev !== id) swap(prev);
  swap(id);
  const now = document.querySelector(`.mrow[data-row="${CSS.escape(id)}"]`);
  if (!now || !body) return;
  body.scrollTop += now.getBoundingClientRect().top - before;            // closing a row above must not move this one
  if (S.picker.open) {                                                    // then make sure the opened panel is visible
    const br = body.getBoundingClientRect(), nr = now.getBoundingClientRect();
    if (nr.bottom > br.bottom - 8) body.scrollTo({ top: body.scrollTop + Math.min(nr.bottom - br.bottom + 8, nr.top - br.top - 8), behavior: 'smooth' });
  }
  const btn = now.querySelector('.m-exp'); if (btn) btn.focus({ preventScroll: true });
}
async function openPicker() {
  const root = $('#modal-root'); if (!root) return;
  if (!S.mdata) {
    root.innerHTML = `<div class="modal-bg"></div><div class="modal"><div class="modal-body row">${icon.spin}<span class="muted">Loading models…</span></div></div>`;
    try { S.mdata = await api(`/api/models`); } catch (e) { root.innerHTML = ''; return toast(e.message); }
  }
  S.picker.draft = new Set(S.buy.models);
  S.picker.open = null;
  const sel = S.mdata.models.filter(m => S.buy.models.has(m.id));
  S.picker.more = sel.length > 0 && sel.every(m => !m.tested);          // start on the tab that holds the current picks
  root.innerHTML = pickerView();
  document.body.classList.add('no-scroll');
  setTimeout(() => { const c = root.querySelector('.modal-head [data-act="picker-close"]'); if (c) c.focus(); }, 50);
}
function closePicker() {
  const root = $('#modal-root'); if (root) root.innerHTML = '';
  if (!S.buy.open) document.body.classList.remove('no-scroll');
}
function refreshModelBar() { const m = $('#model-bar'); if (m) m.outerHTML = modelBar(); }

function runChain(p, d) {
  if (p.models_on_pc) {
    return `<div class="chain"><span class="chain-h">How your models run here</span>${p.models_on_pc.map(m => `
      <div class="chain-row">${modelChip(m)}<span class="chain-arrow">→</span>
      ${m.fits ? `<span class="small muted">${m.ram_need_gb.toFixed(1)} GB</span><span class="chain-t lv-${m.rank === 3 ? 'green' : 'amber'}">${m.job_range[0]}–${m.job_range[1]} s</span>`
               : `<span class="chain-t lv-red span2">won't fit (needs ${m.ram_need_gb.toFixed(1)} GB)</span>`}</div>`).join('')}</div>`;
  }
  const alts = d.tasks.filter(t => p.tasks[t.key].rank >= 2 && p.tasks[t.key].alt);
  let alt = '';
  if (alts.length) {
    const t = alts[0], r = p.tasks[t.key], up = r.alt.q_level > r.q_level;
    alt = `<div class="chain-alt"><span>${up ? 'More accurate' : 'Quicker'}: <b>${esc(r.alt.model)}</b> for ${SHORT_TASK[t.key]}, ${jobText(r.alt.job_range)}</span>${qMeter(r.alt.q_level, false)}${alts.length > 1 ? `<span class="faint">+${alts.length - 1}</span>` : ''}</div>`;
  }
  return `<div class="chain q"><div class="chain-hd"><span class="chain-h">How it runs your tasks</span><span class="chain-key">time · quality</span></div>${d.tasks.map(t => { const r = p.tasks[t.key];
    return `<div class="chain-row"><span class="chain-task">${SHORT_TASK[t.key] || esc(t.label)}</span>
      ${r.model && r.rank >= 2 ? `<span class="m-chip">${esc(r.model)}</span>` : ''}
      ${r.rank === 0 ? '<span class="chain-t lv-red span2">no model fits</span>' : r.rank === 1 ? '<span class="chain-t lv-amber span2">no model that fits passes</span>'
        : `<span class="chain-t lv-${r.rank === 3 ? 'green' : 'amber'}">${jobText(r.job_range)}</span>${qMeter(r.q_level, false)}`}</div>`; }).join('')}${alt}</div>`;
}
function modeBanner(d) {
  const m = d.mode; if (!m || m.kind !== 'chosen') return '';
  return `<div class="mode-banner fade">
    <div class="between"><div class="row" style="gap:8px"><b>Checking PCs for your models:</b>${m.models.map(x => modelChip(x)).join('')}</div>
      <button class="link" data-act="picker">Change</button></div>
    <div class="small muted">Every model must run. PCs are judged on memory and speed. Quality is shown in the model picker.</div>
    ${m.quality_notes.map(n => `<div class="small" style="color:var(--amber-ink)">! ${esc(n)}</div>`).join('')}
    ${m.untested.length ? `<div class="small" style="color:var(--amber-ink)">! Quality not tested: ${esc(m.untested.join(', '))}. Results for ${m.untested.length > 1 ? 'these' : 'it'} cover fit and speed only.</div>` : ''}
  </div>`;
}

/* ----- detail drawer ----- */
function openDrawer(id) {
  S.buy.open = id;
  const p = pcById(id), root = $('#drawer-root'); if (!p || !root) return;
  const d = S.buy.data, av = d.avoid.find(a => a.id === id), up = d.upgrades.find(u => u.id === id);
  const opt = d.options.find(o => o.id === id);
  root.innerHTML = `<div class="drawer-bg" data-act="drawer-close"></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(p.name)}">
    <div class="between drawer-top"><span class="small muted" style="font-weight:600">${esc(p.type)} · ${esc(p.id)}</span><button class="ghost sm" data-act="drawer-close" aria-label="Close">✕</button></div>
    ${pcPicture(p, 'pic big')}
    <div><h2 style="font-size:24px">${esc(p.name)}</h2><div class="small muted">${esc(p.sku || '')}</div></div>
    <div class="row" style="gap:10px;align-items:baseline"><span class="disp" style="font-size:30px;font-weight:700">${rm(p.price_rm)}</span><span class="small muted">${esc(p.price_type || '')} · ${esc(p.price_checked || '')}</span></div>
    ${opt ? `<div class="badge b-lab" style="align-self:flex-start">${TIER[opt.tier].title} pick</div>` : ''}
    <div class="verdict-line big">${levelDot(p)}<b>${esc(p.verdict)}</b>${p.borderline ? '<span class="badge b-simulated">Borderline</span>' : ''}</div>
    ${av ? `<div class="note bad"><b>Avoid:</b> ${esc(av.text)} <button class="link" data-act="pc" data-id="${av.better_id}">See it</button></div>` : ''}
    ${up ? `<div class="note ${up.worth_it ? 'good' : ''}"><b>Upgrade tip:</b> ${esc(up.text)}</div>` : ''}
    <h3>Memory: the part that decides AI speed</h3>
    ${Charts.memDiagram(p)}
    <div class="sm muted">${esc(p.ram_layout)} · ${esc(p.mem_type)}-${p.mem_mts} · spec ${p.spec_gbps} GB/s → about ${p.eff_range[0]}–${p.eff_range[1]} GB/s in real AI use.</div>
    ${p.models_on_pc ? `<h3>Your models on this PC</h3>
    <div class="tbl"><table><tr><th>Model</th><th>RAM needed</th><th>Per job<br><span style="font-weight:500;text-transform:none">slowest task</span></th><th>Verdict</th></tr>
      ${p.models_on_pc.map(m => `<tr><td>${esc(m.name)}${m.tested ? '' : ' <span class="badge b-simulated">Quality not tested</span>'}</td><td>${m.ram_need_gb.toFixed(1)} GB</td><td>${m.job_range ? `${m.job_range[0]}–${m.job_range[1]} s` : '—'}</td><td>${levelDot({ level: m.rank === 3 ? 'green' : m.rank === 0 ? 'red' : 'amber' })} ${m.rank === 3 ? 'Good' : m.rank === 2 ? 'Slow' : m.rank === 1 ? 'Too slow' : "Won't fit"}</td></tr>`).join('')}
    </table></div>` : `<h3>Your tasks on this PC</h3>
    <div class="tbl"><table><tr><th>Task</th><th>Best model</th><th>Per job</th><th>Quality</th><th>Verdict</th></tr>
      ${d.tasks.map(t => { const r = p.tasks[t.key]; return `<tr><td>${SHORT_TASK[t.key] || esc(t.label)}</td><td>${r.model ? esc(r.model) : '—'}</td><td>${r.job_range ? jobText(r.job_range) : '—'}</td>
        <td>${r.rank >= 2 ? `${qMeter(r.q_level)}<div class="small muted" title="${esc(t.metric)}, pass mark ${t.threshold}">score ${r.quality.toFixed(2)}</div>` : '—'}</td>
        <td>${levelDot(r)} ${r.rank === 3 ? 'Good' : r.rank === 2 ? 'Slow' : r.rank === 1 ? 'Not accurate' : "Won't fit"}</td></tr>`; }).join('')}
    </table></div>
    ${d.tasks.filter(t => p.tasks[t.key].rank >= 2 && p.tasks[t.key].alt).map(t => { const r = p.tasks[t.key], up = r.alt.q_level > r.q_level;
      return `<div class="note alt-note">${qMeter(r.alt.q_level, false)}<span><b>${up ? 'More accurate option' : 'Quicker option'} for ${esc(t.label)}:</b> ${esc(r.alt.model)}, ${jobText(r.alt.job_range)} per job, ${QL[r.alt.q_level].toLowerCase()}. Choose "${up ? 'More accurate' : 'Faster answers'}" in step 4 to pick it.</span></div>`; }).join('')}`}
    <h3>Why</h3>${whyList(p.why)}
    <h3>Specifications</h3>
    <div class="specs">
      <div><span>Processor</span><span>${cpuChip(p)}</span></div>
      <div><span>Cores / threads</span><span>${p.cores} / ${p.threads}</span></div>
      <div><span>RAM</span><span>${p.ram_gb} GB ${esc(p.mem_type)}-${p.mem_mts}</span></div>
      <div><span>Memory channels</span><span>${channelText(p)} (${p.bus_bits}-bit)</span></div>
      <div><span>Upgradeable</span><span>${esc(p.upgradeable || '—')}</span></div>
      ${p.models_on_pc ? `<div><span>Your biggest model needs</span><span>${p.fits.need_gb.toFixed(1)} GB of ${Math.max(0, p.ram_gb - 4)} GB free</span></div>` : `<div><span>Biggest test model</span><span>${esc(p.fits.biggest || 'none')}</span></div>`}
      <div><span>Data confidence</span><span>${esc(p.confidence)}</span></div>
    </div>
    ${p.notes ? `<div class="sm muted">${esc(p.notes)}</div>` : ''}
    ${p.sources.length ? `<h3>Sources</h3><ul class="srcs">${p.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}</ul>` : ''}
  </aside>`;
  document.body.classList.add('no-scroll');
  setTimeout(() => { const c = root.querySelector('[data-act="drawer-close"].ghost'); if (c) c.focus(); }, 50);
}
function closeDrawer() {
  S.buy.open = null;
  const root = $('#drawer-root'); if (!root || !root.firstChild) return;
  root.classList.add('closing');
  setTimeout(() => { root.innerHTML = ''; root.classList.remove('closing'); }, 220);
  document.body.classList.remove('no-scroll');
}

async function loadBuy() {
  clearTimeout(timers.buy);
  timers.buy = setTimeout(async () => {
    const b = S.buy;
    try {
      const ms = b.modelMode === 'pick' && b.models.size ? `&models=${encodeURIComponent([...b.models].join(','))}` : '';
      b.data = await api(`/api/buy?tasks=${[...b.tasks].join(',')}&budget=${b.budget}&kind=${b.kind}&other=${b.other ? 1 : 0}${ms}${ms ? '' : `&prefer=${b.prefer}`}`);
      const out = $('#buy-out'); if (out && S.screen === 'buy') out.innerHTML = buyOut();
      const sw = document.querySelector('[data-act="bother"]');
      if (sw) sw.innerHTML = `<span class="knob"></span>Include Mac and ARM laptops${!b.other && b.data.hidden_other ? ` <span class="faint">(${b.data.hidden_other} hidden)</span>` : ''}`;
    } catch (e) { toast(e.message); }
  }, 180);
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act;
  if (a === 'go') return go(el.dataset.to);
  if (a === 'task') { S.sel[el.dataset.key] = !S.sel[el.dataset.key]; el.classList.toggle('on'); el.setAttribute('aria-pressed', S.sel[el.dataset.key]); return refreshSetupBits(); }
  if (a === 'mode') { S.mode = el.dataset.mode; const seg = el.closest('.segment'); seg.classList.toggle('right', S.mode === 'quality'); seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el)); return refreshEstimate(); }
  if (a === 'pick-fit') { S.lib.models.filter(m => !m.error && fitOf(m) !== 'no').forEach(m => S.chosen.add(m.id)); return refreshSetupBits(); }
  if (a === 'pick-none') { S.chosen.clear(); return refreshSetupBits(); }
  if (a === 'start') return startTest();
  if (a === 'cancel') { await api('/api/test/cancel', {}); toast('Test cancelled.'); return go('setup'); }
  if (a === 'add-file' || a === 'add-folder') {
    toast(a === 'add-file' ? 'Choose a .gguf file in the window that opened.' : 'Choose a folder in the window that opened.');
    try {
      const d = await api(a === 'add-file' ? '/api/library/add' : '/api/folders/add', { browse: true });
      if (d.cancelled) return toast('Nothing added.');
      S.lib = await api('/api/library');
      if (a === 'add-file') { const m = S.lib.models.find(x => x.path === d.added); if (m && !m.error && fitOf(m) !== 'no') S.chosen.add(m.id); toast('Model added.'); }
      else toast('Folder added.');
      return render(false), refreshEstimate();
    } catch (err) { return toast(err.message); }
  }
  if (a === 'remove-file' || a === 'remove-folder') {
    e.preventDefault();
    await api(a === 'remove-file' ? '/api/library/remove' : '/api/folders/remove', { path: el.dataset.path });
    S.lib = await api('/api/library'); return render(false), refreshEstimate();
  }
  if (a === 'rescan') { S.lib = null; render(false); return loadSetup(); }
  if (a === 'rtask') { S.ui.task = el.dataset.key; document.querySelectorAll('[data-act="rtask"]').forEach(b => { b.classList.toggle('on', b === el); b.setAttribute('aria-selected', b === el); });
    $('#w-task').innerHTML = taskWidgets(); $('#w-speed').innerHTML = speedWidget(); startTyping(); if (S.ui.details) $('#w-details .inner').innerHTML = detailsTable(); return; }
  if (a === 'ram') { S.ui.ram = el.dataset.id; document.querySelectorAll('[data-act="ram"]').forEach(b => b.classList.toggle('on', b === el)); return updateRam(); }
  if (a === 'speed') { S.ui.speed = el.dataset.id; $('#w-speed').innerHTML = speedWidget(); return startTyping(); }
  if (a === 'replay') return startTyping();
  if (a === 'details') { S.ui.details = !S.ui.details; const w = $('#w-details'); w.outerHTML = `<section class="acc ${S.ui.details ? 'open' : ''}" id="w-details"><button data-act="details" aria-expanded="${S.ui.details}">Show all numbers (for technical users) ${icon.chev}</button>${S.ui.details ? `<div class="inner fade">${detailsTable()}</div>` : ''}</section>`; return; }
  if (a === 'print') return window.print();
  if (a === 'btask') {
    const k = el.dataset.key, t = S.buy.tasks;
    if (t.has(k) && t.size === 1) return toast('Pick at least one task.');
    t.has(k) ? t.delete(k) : t.add(k);
    const on = t.has(k); el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); el.querySelector('.tick').classList.toggle('on', on);
    return loadBuy();
  }
  if (a === 'bkind') {
    S.buy.kind = el.dataset.key;
    el.parentElement.querySelectorAll('[data-act="bkind"]').forEach(b => { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', b === el); });
    return loadBuy();
  }
  if (a === 'bother') { S.buy.other = !S.buy.other; el.classList.toggle('on', S.buy.other); el.setAttribute('aria-checked', S.buy.other); return loadBuy(); }
  if (a === 'bsort' || a === 'bhide') {
    if (a === 'bsort') S.buy.sort = el.dataset.key; else S.buy.hideAvoid = !S.buy.hideAvoid;
    const d = S.buy.data, cur = $('#all-pcs');
    if (d && cur) cur.outerHTML = allList(d, new Set(d.avoid.map(x => x.id)));
    return;
  }
  if (a === 'bprefer') { if (S.buy.prefer === el.dataset.key) return; S.buy.prefer = el.dataset.key; refreshModelBar(); return loadBuy(); }
  if (a === 'bchart') { S.buy.chart = el.dataset.key; const d = S.buy.data, w = $('#worth'); if (d && w) w.outerHTML = worthCard(d, new Set(d.avoid.map(x => x.id))); return; }
  if (a === 'mmode') {
    if (el.dataset.key === 'auto') { S.buy.modelMode = 'auto'; refreshModelBar(); return loadBuy(); }
    if (!S.buy.models.size) return openPicker();
    S.buy.modelMode = 'pick'; refreshModelBar(); return loadBuy();
  }
  if (a === 'picker') return openPicker();
  if (a === 'picker-close') return closePicker();
  if (a === 'picker-tab') { const m = el.dataset.tab === 'more'; if (m === !!S.picker.more) return; S.picker.more = m; S.picker.open = null; rerenderPicker(); $('#modal-root .modal-body').scrollTop = 0; return; }
  if (a === 'picker-row') return togglePickerRow(el.dataset.id);
  if (a === 'picker-clear') { S.picker.draft.clear(); document.querySelectorAll('[data-mpick]').forEach(c => { c.checked = false; c.closest('.mrow').classList.remove('on'); c.closest('.mrow').querySelector('.tick').classList.remove('on'); }); $('#picker-foot').innerHTML = pickerFoot(); $('.ptabs').innerHTML = pickerTabs(); return; }
  if (a === 'picker-suggest') {
    // the smallest tested model that passes each picked task (cheapest hardware that does the job)
    const tested = S.mdata.models.filter(m => m.tested);
    S.buy.tasks.forEach(k => { const ok = tested.filter(m => m.quality[k] && m.quality[k].pass).sort((x, y) => x.file_mb - y.file_mb); if (ok[0]) S.picker.draft.add(ok[0].id); });
    S.picker.more = false; rerenderPicker();
    return toast('Ticked the smallest model that passes each of your tasks.');
  }
  if (a === 'picker-use') {
    S.buy.models = new Set(S.picker.draft); S.buy.modelMode = 'pick';
    closePicker(); refreshModelBar(); return loadBuy();
  }
  if (a === 'bench-recheck') { S.bench = null; $('#bench-status').outerHTML = benchStatus(); S.bench = await api('/api/bench/status?fresh=1'); $('#bench-status').outerHTML = benchStatus(); return refreshEstimate(); }
  if (a === 'bench-update') {
    try { const o = await api('/api/bench/update', {}); S.mdata = null; S.cat = await api('/api/catalogue'); S.lib = await api('/api/library'); refreshSetupBits();
      toast(o.added.length || o.updated.length ? `Quality table updated: ${[...o.added, ...o.updated].join(', ')}` : `Quality table rebuilt: ${o.models} models, nothing new.`); }
    catch (err) { toast(err.message); }
    return;
  }
  if (a === 'outputs-hide') { S.outputs = null; el.closest('.note').remove(); return; }
  if (a === 'bench-model') {
    closePicker(); S.chosen = new Set([el.dataset.lib]); S.mode = 'quality';
    TASKS.forEach(t => { S.sel[t.key] = S.buy.tasks.has(t.key); });
    toast('Picked for a full quality benchmark. Check the time estimate, then start.');
    return go('setup');
  }
  if (a === 'pc') { e.preventDefault(); return openDrawer(el.dataset.id); }
  if (a === 'drawer-close') return closeDrawer();
  if (a === 'how') { S.buy.howOpen = !S.buy.howOpen; const h = $('#how'); if (h && S.buy.data) h.outerHTML = howBlock(S.buy.data); return; }
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('#modal-root') && $('#modal-root').firstChild) return closePicker();
  if (S.buy.open) closeDrawer();
});

document.addEventListener('change', e => {
  const mp = e.target.dataset.mpick;
  if (mp) {
    e.target.checked ? S.picker.draft.add(mp) : S.picker.draft.delete(mp);
    const row = e.target.closest('.mrow'); row.classList.toggle('on', e.target.checked); row.querySelector('.tick').classList.toggle('on', e.target.checked);
    $('#picker-foot').innerHTML = pickerFoot(); $('.ptabs').innerHTML = pickerTabs(); return;
  }
  const id = e.target.dataset.pick;
  if (id) { e.target.checked ? S.chosen.add(id) : S.chosen.delete(id); return refreshSetupBits(); }
  if (e.target.dataset.input === 'cmpA' || e.target.dataset.input === 'cmpB') {
    S.ui[e.target.dataset.input] = e.target.value; $('#w-cmp').innerHTML = compareWidget();
  }
});

document.addEventListener('input', e => {
  const k = e.target.dataset.input;
  if (k === 'search') { S.search = e.target.value; $('#lib').innerHTML = libList(); }
  if (k === 'budget') { S.buy.budget = +e.target.value; $('#budget-text').textContent = 'Up to ' + rm(S.buy.budget); loadBuy(); }
});

/* ---------- start ---------- */
(async function init() {
  render(true);
  try {
    const [cat, lib] = await Promise.all([api('/api/catalogue'), api('/api/library')]);
    S.cat = cat; S.lib = lib;
    lib.models.filter(m => !m.error && m.in_catalogue).slice(0, 5).forEach(m => S.chosen.add(m.id));
    const j = await api('/api/test/status');
    if (j.state === 'running') { S.job = j; return go('running'); }
    if (S.screen === 'home') render(false);
  } catch (e) { toast('Could not reach the app server. Is app.py still running?'); }
})();
