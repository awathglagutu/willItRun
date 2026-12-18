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
  buy: { task: 'summarise', budget: 4500, kind: 'laptop', data: null, howOpen: false },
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
        <button data-act="mode" data-mode="speed" aria-pressed="${S.mode === 'speed'}"><b>Speed check</b><span class="sm muted">About 1 minute per model. Quality comes from our test lab.</span></button>
        <button data-act="mode" data-mode="quality" aria-pressed="${S.mode === 'quality'}"><b>Speed + quality check</b><span class="sm muted">Also scores 30 samples per task for models that are new to us.</span></button>
      </div>
      <div class="estimate"><span>${icon.spin.replace('class="spin"', 'class="spin" id="est-spin" style="display:none"')}</span>
        <div><div class="sm muted">Estimated time on this PC</div><div class="disp" id="estimate">${S.estimate == null ? '—' : dur(S.estimate)}</div></div>
        <div class="sm muted" style="flex:1;min-width:200px">Prototype: the test is simulated and finishes in seconds. A real run would take the time shown.</div></div>
    </section>

    <div class="between">
      <button class="link" data-act="go" data-to="results">Skip the test and see predictions →</button>
      <button class="btn big" data-act="start" id="start-btn" ${nChosen && tasksOn ? '' : 'disabled'}>Start test${nChosen ? ` (${nChosen} model${nChosen > 1 ? 's' : ''})` : ''} <span class="arrow">→</span></button>
    </div>
    <div class="hint">Tip: plug in your charger and keep the PC awake during a real test.</div>
  </div>`;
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
      S.estimate = d.seconds;
      if ($('#estimate')) $('#estimate').textContent = `${dur(d.seconds)} for ${S.chosen.size} model${S.chosen.size > 1 ? 's' : ''}`;
    } catch (e) { el.textContent = '—'; }
    if ($('#est-spin')) $('#est-spin').style.display = 'none';
  }, 250);
}

async function startTest() {
  try {
    S.job = await api('/api/test/start', { ids: [...S.chosen], mode: S.mode, tasks: selectedTasks() });
    go('running');
  } catch (e) { toast(e.message); }
}

/* ---------- running ---------- */
function runningView() {
  return `<div class="run-card">
    <div class="ring"><svg width="150" height="150" viewBox="0 0 120 120" aria-hidden="true" style="transform:rotate(-90deg)"><circle cx="60" cy="60" r="54" fill="none" stroke="#EEECE7" stroke-width="9"/><circle id="ring" cx="60" cy="60" r="54" fill="none" stroke="#3B4BDB" stroke-width="9" stroke-linecap="round" stroke-dasharray="339.3" stroke-dashoffset="339.3" style="transition:stroke-dashoffset .4s linear"/></svg>
      <div class="pct disp" id="pct">0%</div></div>
    <div style="text-align:center"><h1 style="font-size:28px">Testing your PC…</h1><div class="sm muted" id="run-now" style="margin-top:6px">Getting ready…</div></div>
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
  if ($('#run-now')) $('#run-now').textContent = `Model ${idx + 1} of ${j.models.length} · ${cur.label || ''}`;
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
    <div class="hint" style="margin-top:12px;text-align:center">A real test of these models would take ${dur(j.real_estimate_s)}. This prototype simulates it.</div>`;
}

async function poll() {
  clearInterval(timers.poll);
  const tick = async () => {
    try {
      const j = await api('/api/test/status');
      S.job = j;
      if (S.screen !== 'running') return clearInterval(timers.poll);
      if (j.state === 'running') runningUpdate(j);
      else if (j.state === 'done') { runningUpdate(j); clearInterval(timers.poll); setTimeout(() => go('results'), 600); }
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
function buyView() {
  const b = S.buy;
  return `<div class="stack">
    <div><div class="eyebrow row">Help me buy <span class="badge b-simulated">Sample prices</span> <span class="badge b-predicted">All results estimated</span></div><h1 style="margin-top:6px">Find a PC that's just right</h1></div>
    <section class="card" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:24px">
      <div class="stack" style="gap:10px"><b class="sm">1. What will AI do?</b>
        ${TASKS.map(t => `<button class="opt ${b.task === t.key ? 'on' : ''}" data-act="btask" data-key="${t.key}" aria-pressed="${b.task === t.key}">${t.name}</button>`).join('')}</div>
      <div class="stack" style="gap:10px"><label for="budget" class="sm" style="font-weight:700">2. Your budget</label>
        <div class="disp" style="font-size:30px;font-weight:700" id="budget-text">Up to ${rm(b.budget)}</div>
        <input id="budget" type="range" min="1500" max="9000" step="100" value="${b.budget}" data-input="budget">
        <div class="between small muted"><span>RM 1,500</span><span>RM 9,000</span></div></div>
      <div class="stack" style="gap:10px"><b class="sm">3. Type of computer</b>
        ${['laptop', 'desktop'].map(k => `<button class="opt ${b.kind === k ? 'on' : ''}" data-act="bkind" data-key="${k}" aria-pressed="${b.kind === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
    </section>
    <div id="buy-out">${buyOut()}</div>
  </div>`;
}

function buyOut() {
  const d = S.buy.data;
  if (!d) return `<div class="grid3">${[1, 2, 3].map(() => '<div class="option"><span class="shimmer"></span><span class="shimmer" style="width:50%"></span></div>').join('')}</div>`;
  const label = { BUDGET: 'Budget', 'JUST RIGHT': 'Best value', OVERKILL: 'Overkill' };
  const just = d.options.find(o => o.tier === 'JUST RIGHT');
  const over = d.options.find(o => o.tier === 'OVERKILL');
  return `<div class="stack">
    <div class="grid3 stagger" style="padding-top:8px">${d.options.map(o => {
      const p = o.pick, col = o.level === 'green' ? 'var(--green-ink)' : o.level === 'amber' ? 'var(--amber-ink)' : 'var(--red-ink)';
      return `<div class="option lift ${o.tier === 'JUST RIGHT' ? 'best' : ''} ${o.over_budget && o.tier !== 'JUST RIGHT' ? 'dim' : ''}">
        ${o.tier === 'JUST RIGHT' ? '<span class="flag">Just right for you</span>' : ''}
        <div class="between"><span class="small muted" style="font-weight:700;letter-spacing:.06em">${label[o.tier].toUpperCase()}</span>${o.over_budget ? '<span class="badge b-red">Over budget</span>' : ''}</div>
        <div class="price disp">${rm(o.price_rm)}</div>
        <div class="sm" style="font-weight:600">${esc(o.name)}</div>
        <div class="stack sm" style="gap:4px"><span>CPU: ${esc(o.cpu)}</span><span>RAM: ${o.ram_gb} GB</span><span>Memory: ${esc(o.mem_type)}-${o.mem_mts} · ~${o.effective_gbps} GB/s for AI</span></div>
        <div class="sep"></div>
        ${p ? `<div class="sm">Best model: <b>${esc(p.model)}</b></div><div class="sm">About <b>${Math.round(p.job_s)} s</b> to ${esc(d.task.job)}</div><div class="sm">Speed: ${esc(o.speed_words)}</div>` : ''}
        <div class="sm" style="color:${col};font-weight:600">${esc(o.note)}</div>
      </div>`;
    }).join('')}</div>
    ${d.options.length < 3 ? '<div class="hint">No cheaper option can run this task, so there is no budget pick.</div>' : ''}
    <section class="card">
      <h2>Is spending more worth it?</h2>
      <div class="hint">Every PC in our list. Higher means the task runs better (quality and speed). The line flattens out: past a point, more money buys very little.</div>
      ${Charts.priceScore({ points: d.all.map(p => { const o = d.options.find(x => x.id === p.id); return { x: p.price_rm, y: p.score, label: p.name, tier: o && o.tier, tierLabel: o && label[o.tier] }; }), budget: d.budget })}
      ${over && just ? `<div style="font-size:16px;font-weight:600">"Best value" costs ${rm(d.saving_rm)} less than "Overkill", for ${d.gain_points <= 0 ? 'the same' : `only ${d.gain_points} points less on`} this task.</div>` : ''}
    </section>
    <section class="acc ${S.buy.howOpen ? 'open' : ''}">
      <button data-act="how" aria-expanded="${S.buy.howOpen}">How we worked this out ${icon.chev}</button>
      ${S.buy.howOpen ? `<div class="inner fade stack sm" style="gap:8px">
        <div>1. <b>Memory speed sets AI speed.</b> For each PC: spec-sheet bandwidth = memory speed × 8 bytes × 2 channels, then × ${d.efficiency} (the share a real PC reaches, calibrated from tested machines).</div>
        <div>2. <b>Speed for each model</b> = that bandwidth ÷ model file size. Time per job = reading time + writing time, using the average text length of this task in our tests.</div>
        <div>3. <b>Fit</b>: model + working memory must fit in RAM after keeping 4 GB for Windows and apps.</div>
        <div>4. <b>Quality</b> comes from the test lab (200 samples per task). "Good enough" means at least ${d.task.threshold} ${esc(d.task.metric)}.</div>
        <div>5. <b>Just right</b> = the cheapest PC where a good-enough model finishes a job in 30 seconds or less (or the best that is possible, if none can).</div>
        <div class="muted">Prices are samples in data/pcs.csv. Every result here is an estimate: no model was run on these PCs.</div></div>` : ''}
    </section>
  </div>`;
}

async function loadBuy() {
  clearTimeout(timers.buy);
  timers.buy = setTimeout(async () => {
    const b = S.buy;
    try {
      b.data = await api(`/api/buy?task=${b.task}&budget=${b.budget}&kind=${b.kind}`);
      const out = $('#buy-out'); if (out && S.screen === 'buy') out.innerHTML = buyOut();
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
  if (a === 'btask' || a === 'bkind') {
    S.buy[a === 'btask' ? 'task' : 'kind'] = el.dataset.key;
    el.parentElement.querySelectorAll(`[data-act="${a}"]`).forEach(b => { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', b === el); });
    return loadBuy();
  }
  if (a === 'how') { S.buy.howOpen = !S.buy.howOpen; $('#buy-out').innerHTML = buyOut(); }
});

document.addEventListener('change', e => {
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
