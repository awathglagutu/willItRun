/* Small SVG chart builders. Each returns an SVG string; all text is escaped. */
const C = {
  ink: '#15171C', muted: '#5E6168', faint: '#9A9CA2', line: '#E2E0DA', grid: '#EEECE7',
  accent: '#3B4BDB', green: '#2E8B57', amber: '#D99A2B', red: '#C8402F', gray: '#B9B7B0',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const Charts = {
  /* Horizontal bars: time per job. items: {label, value, color, dashed, note} */
  barsH({ items, unit = 's', markers = [], max, width = 640, labelW = 170 }) {
    const W = width, rowH = 38, left = labelW, right = 74, top = 22;
    const H = top + items.length * rowH + 26;
    const mx = max || niceMax(Math.max(...items.map(i => i.value), ...markers.map(m => m.value)) * 1.05);
    const x = v => left + (W - left - right) * Math.min(v, mx) / mx;
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">`;
    markers.forEach(m => {
      s += `<line x1="${x(m.value)}" x2="${x(m.value)}" y1="${top - 8}" y2="${H - 22}" stroke="${m.color || C.faint}" stroke-dasharray="4 4"/>`;
      s += `<text x="${x(m.value)}" y="${top - 12}" font-size="11" fill="${m.color || C.muted}" text-anchor="middle">${esc(m.label)}</text>`;
    });
    items.forEach((it, i) => {
      const y = top + i * rowH, w = Math.max(3, x(it.value) - left);
      s += `<text x="${left - 12}" y="${y + 21}" font-size="13" fill="${C.ink}" text-anchor="end">${esc(it.label)}</text>`;
      s += `<rect class="growx" style="animation-delay:${i * 60}ms" x="${left}" y="${y + 6}" width="${w}" height="22" rx="6" fill="${it.dashed ? '#fff' : it.color}" stroke="${it.color}" stroke-width="${it.dashed ? 2 : 0}" ${it.dashed ? 'stroke-dasharray="5 4"' : ''}><title>${esc(it.title || it.label)}</title></rect>`;
      s += `<text class="fade" x="${left + w + 8}" y="${y + 21}" font-size="13" font-weight="600" fill="${C.ink}">${esc(it.text ?? (Math.round(it.value) + ' ' + unit))}</text>`;
    });
    return s + '</svg>';
  },

  /* Scatter: x = seconds per job, y = quality. points: {x, y, label, filled, color} */
  scatter({ points, threshold, xMaxGood, xLabel, yLabel }) {
    const W = 470, H = 330, l = 50, r = 16, t = 16, b = 46;
    const xm = niceMax(Math.max(...points.map(p => p.x), xMaxGood || 0) * 1.1);
    const ys = points.map(p => p.y).concat(threshold || 0);
    const ymin = Math.max(0, Math.floor((Math.min(...ys) - 0.04) * 20) / 20), ymax = Math.ceil((Math.max(...ys) + 0.03) * 20) / 20;
    const X = v => l + (W - l - r) * v / xm, Y = v => t + (H - t - b) * (1 - (v - ymin) / ((ymax - ymin) || 1));
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Speed versus quality">`;
    if (threshold != null && xMaxGood) {
      s += `<rect class="fade" x="${l}" y="${t}" width="${X(xMaxGood) - l}" height="${Math.max(0, Y(threshold) - t)}" fill="${C.green}" opacity=".08"/>`;
      s += `<text x="${l + 8}" y="${t + 16}" font-size="12" font-weight="600" fill="${C.green}">Sweet spot: quick and good enough</text>`;
    }
    for (let i = 0; i <= 4; i++) {
      const v = ymin + (ymax - ymin) * i / 4, xv = xm * i / 4;
      s += `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/>`;
      s += `<text x="${l - 8}" y="${Y(v) + 4}" font-size="11" fill="${C.muted}" text-anchor="end">${v.toFixed(2)}</text>`;
      s += `<text x="${X(xv)}" y="${H - b + 18}" font-size="11" fill="${C.muted}" text-anchor="middle">${Math.round(xv)}s</text>`;
    }
    if (threshold != null) {
      s += `<line x1="${l}" x2="${W - r}" y1="${Y(threshold)}" y2="${Y(threshold)}" stroke="${C.green}" stroke-dasharray="5 4"/>`;
      s += `<text x="${W - r}" y="${Y(threshold) - 6}" font-size="11" fill="${C.green}" text-anchor="end">good enough</text>`;
    }
    s += `<text x="${(l + W - r) / 2}" y="${H - 6}" font-size="12" fill="${C.muted}" text-anchor="middle">${esc(xLabel)} →</text>`;
    s += `<text x="14" y="${(t + H - b) / 2}" font-size="12" fill="${C.muted}" text-anchor="middle" transform="rotate(-90 14 ${(t + H - b) / 2})">${esc(yLabel)} →</text>`;
    const placed = [];
    [...points].sort((a, b) => b.y - a.y).forEach(p => {
      let ly = Y(p.y) + 4;
      while (placed.some(q => Math.abs(q.x - X(p.x)) < 110 && Math.abs(q.y - ly) < 14)) ly += 14;
      placed.push({ x: X(p.x), y: ly }); p._ly = ly;
    });
    points.forEach((p, i) => {
      const cx = X(p.x), cy = Y(p.y);
      const blocked = points.some(o => o !== p && X(o.x) > cx && X(o.x) - cx < 110 && Math.abs(Y(o.y) - p._ly + 4) < 12);
      const flip = cx > W - 130 || (blocked && cx > 120);
      const above = blocked && !flip;
      if (above) p._ly = cy - 13;
      s += `<circle class="pt pop" style="animation-delay:${i * 70}ms" cx="${cx}" cy="${cy}" r="7" fill="${p.filled ? p.color : '#fff'}" stroke="${p.color}" stroke-width="2.5"><title>${esc(p.label)}: ${Math.round(p.x)} s per job, quality ${p.y.toFixed(3)}</title></circle>`;
      s += `<text class="fade" x="${above ? cx : cx + (flip ? -12 : 12)}" y="${p._ly}" font-size="12.5" fill="${C.ink}" text-anchor="${above ? 'middle' : flip ? 'end' : 'start'}">${esc(p.label)}</text>`;
    });
    return s + '</svg>';
  },

  /* Vertical bars with 95% confidence whiskers. items: {label, value, ci:[lo,hi], color} */
  quality({ items, threshold, yLabel }) {
    const W = 470, H = 320, l = 44, r = 12, t = 16, b = 70;
    const ymax = niceMax(Math.max(...items.map(i => (i.ci ? i.ci[1] : i.value)), threshold || 0) * 1.1);
    const Y = v => t + (H - t - b) * (1 - v / ymax), bw = (W - l - r) / items.length;
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Quality per model">`;
    for (let i = 0; i <= 4; i++) {
      const v = ymax * i / 4;
      s += `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${l - 6}" y="${Y(v) + 4}" font-size="11" fill="${C.muted}" text-anchor="end">${v.toFixed(2)}</text>`;
    }
    items.forEach((it, i) => {
      const x = l + i * bw + bw * 0.2, w = bw * 0.6, cx = x + w / 2;
      s += `<rect class="rise" style="animation-delay:${i * 70}ms" x="${x}" y="${Y(it.value)}" width="${w}" height="${Y(0) - Y(it.value)}" rx="6" fill="${it.color}"><title>${esc(it.label)}: ${it.value.toFixed(3)}${it.ci ? ` (95% range ${it.ci[0].toFixed(3)} to ${it.ci[1].toFixed(3)})` : ''}</title></rect>`;
      if (it.ci) s += `<g class="fade"><line x1="${cx}" x2="${cx}" y1="${Y(it.ci[0])}" y2="${Y(it.ci[1])}" stroke="${C.ink}" stroke-width="1.5"/><line x1="${cx - 6}" x2="${cx + 6}" y1="${Y(it.ci[0])}" y2="${Y(it.ci[0])}" stroke="${C.ink}" stroke-width="1.5"/><line x1="${cx - 6}" x2="${cx + 6}" y1="${Y(it.ci[1])}" y2="${Y(it.ci[1])}" stroke="${C.ink}" stroke-width="1.5"/></g>`;
      const lines = String(it.label).split(' ');
      const half = Math.ceil(lines.length / 2);
      s += `<text x="${cx}" y="${H - b + 18}" font-size="11.5" fill="${C.ink}" text-anchor="middle">${esc(lines.slice(0, half).join(' '))}</text>`;
      s += `<text x="${cx}" y="${H - b + 33}" font-size="11.5" fill="${C.ink}" text-anchor="middle">${esc(lines.slice(half).join(' '))}</text>`;
      if (it.tag) s += `<text x="${cx}" y="${H - b + 50}" font-size="10.5" fill="${C.muted}" text-anchor="middle">${esc(it.tag)}</text>`;
    });
    if (threshold != null) s += `<line x1="${l}" x2="${W - r}" y1="${Y(threshold)}" y2="${Y(threshold)}" stroke="${C.green}" stroke-dasharray="5 4" stroke-width="1.5"/><text x="${W - r}" y="${Y(threshold) - 6}" font-size="11" fill="${C.green}" text-anchor="end">good enough</text>`;
    s += `<text x="12" y="${(t + H - b) / 2}" font-size="12" fill="${C.muted}" text-anchor="middle" transform="rotate(-90 12 ${(t + H - b) / 2})">${esc(yLabel)}</text>`;
    return s + '</svg>';
  },

  /* Radar ("stat screen") for two models. axes: [names], series: [{name, color, values 0..1}] */
  radar({ axes, series }) {
    const W = 420, H = 340, cx = W / 2, cy = 168, R = 118, n = axes.length;
    const pt = (i, v) => [cx + R * v * Math.sin(2 * Math.PI * i / n), cy - R * v * Math.cos(2 * Math.PI * i / n)];
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Model comparison">`;
    [0.25, 0.5, 0.75, 1].forEach(f => {
      s += `<polygon points="${axes.map((_, i) => pt(i, f).join(',')).join(' ')}" fill="none" stroke="${C.grid}"/>`;
    });
    axes.forEach((a, i) => {
      const [x, y] = pt(i, 1), [lx, ly] = pt(i, 1.2);
      s += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${C.grid}"/>`;
      s += `<text x="${lx}" y="${ly + 4}" font-size="12" fill="${C.ink}" text-anchor="${Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end'}">${esc(a)}</text>`;
    });
    series.forEach((sr, k) => {
      const pts = sr.values.map((v, i) => pt(i, Math.max(0.04, v)).join(',')).join(' ');
      s += `<polygon class="pop" style="animation-delay:${k * 120}ms;transform-origin:${cx}px ${cy}px;transform-box:view-box" points="${pts}" fill="${sr.color}" fill-opacity=".16" stroke="${sr.color}" stroke-width="2.5" stroke-linejoin="round"><title>${esc(sr.name)}</title></polygon>`;
    });
    return s + '</svg>';
  },

  /* Where this PC sits among others. items: {name, value, you, sample} */
  strip({ items, unit = 'GB/s' }) {
    const W = 640, H = 120, l = 20, r = 20, y = 62;
    const vals = items.map(i => i.value), mn = Math.floor(Math.min(...vals) / 5) * 5, mx = Math.ceil(Math.max(...vals) / 5) * 5 || 1;
    const X = v => l + (W - l - r) * (v - mn) / ((mx - mn) || 1);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Your PC compared with other PCs">`;
    s += `<line x1="${l}" x2="${W - r}" y1="${y}" y2="${y}" stroke="${C.line}" stroke-width="6" stroke-linecap="round"/>`;
    s += `<text x="${l}" y="${H - 6}" font-size="11" fill="${C.muted}">Slower · ${mn} ${unit}</text><text x="${W - r}" y="${H - 6}" font-size="11" fill="${C.muted}" text-anchor="end">${mx} ${unit} · Faster</text>`;
    const sorted = [...items].sort((a, b) => a.value - b.value);
    sorted.forEach((it, i) => {
      const x = X(it.value), up = i % 2 === 0;
      if (it.you) {
        s += `<circle class="pop" cx="${x}" cy="${y}" r="11" fill="${C.accent}" stroke="#fff" stroke-width="3"><title>Your PC: ${it.value} ${unit}</title></circle>`;
        s += `<text x="${x}" y="${y - 20}" font-size="13" font-weight="700" fill="${C.accent}" text-anchor="middle">Your PC</text>`;
      } else {
        s += `<circle class="pop" style="animation-delay:${i * 60}ms" cx="${x}" cy="${y}" r="7" fill="${it.sample ? '#fff' : C.ink}" stroke="${it.sample ? C.gray : C.ink}" stroke-width="2"><title>${esc(it.name)}: ${it.value} ${unit}${it.sample ? ' (sample)' : ''}</title></circle>`;
        s += `<text x="${x}" y="${up ? y + 26 : y - 16}" font-size="11" fill="${C.muted}" text-anchor="middle">${esc(it.name.length > 26 ? it.name.slice(0, 25) + '…' : it.name)}</text>`;
      }
    });
    return s + '</svg>';
  },

  /* Memory layout drawing: sticks or soldered chips, and the lanes they use to reach the processor. */
  memDiagram(p) {
    const W = 460, H = 170, lay = String(p.ram_layout || '').toLowerCase(), n = Math.max(1, Math.round(p.bus_bits / 64));
    const soldered = /soldered|onboard|unified|lpddr/.test(lay + ' ' + String(p.mem_type).toLowerCase()) && !/sodimm|stick/.test(lay);
    const upg = String(p.upgradeable || '').toLowerCase().startsWith('yes');
    let slots;
    if (soldered) slots = Array.from({ length: n }, () => ({ kind: 'chip', filled: true, label: `${+(p.ram_gb / n).toFixed(1)} GB` }));
    else if (n === 1) slots = upg ? [{ kind: 'stick', filled: true, label: `${p.ram_gb} GB` }, { kind: 'stick', filled: false, label: 'empty' }]
      : [{ kind: 'stick', filled: true, label: `${p.ram_gb} GB` }];
    else slots = Array.from({ length: n }, () => ({ kind: 'stick', filled: true, label: `${+(p.ram_gb / n).toFixed(1)} GB` }));
    const n2 = slots.length, rowGap = Math.min(44, 120 / n2), top = H / 2 - (rowGap * (n2 - 1)) / 2;
    const cpuX = 330, cpuY = H / 2 - 42;
    let s = `<svg class="chart memd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${slots.filter(x => x.filled).length} memory channel(s) in use">`;
    s += `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14" fill="#F7F6F2" stroke="${C.line}"/>`;
    slots.forEach((sl, i) => {
      const y = top + i * rowGap, x0 = 28, len = sl.kind === 'chip' ? 34 : 170, x1 = x0 + len;
      const ty = cpuY + 20 + (n2 === 1 ? 22 : i * (44 / (n2 - 1)));
      s += `<path class="fade" d="M${x1},${y} C ${x1 + 60},${y} ${cpuX - 60},${ty} ${cpuX},${ty}" fill="none" stroke="${sl.filled ? C.accent : C.gray}" stroke-width="${sl.filled ? 5 : 3}" ${sl.filled ? '' : 'stroke-dasharray="6 6"'} opacity="${sl.filled ? 0.85 : 0.7}"/>`;
      if (sl.kind === 'chip') {
        s += `<rect class="pop" style="animation-delay:${i * 90}ms" x="${x0}" y="${y - 15}" width="34" height="30" rx="5" fill="${C.ink}"/><rect x="${x0 + 7}" y="${y - 9}" width="20" height="18" rx="2" fill="none" stroke="#4A4D55"/>`;
        s += `<text x="${x0 + 46}" y="${y + 4}" font-size="12" fill="${C.ink}">${esc(sl.label)} soldered</text>`;
      } else {
        s += `<g class="pop" style="animation-delay:${i * 90}ms"><rect x="${x0}" y="${y - 13}" width="${len}" height="26" rx="4" fill="${sl.filled ? '#2E7D4F' : '#fff'}" stroke="${sl.filled ? '#1F6B40' : C.gray}" stroke-width="2" ${sl.filled ? '' : 'stroke-dasharray="5 4"'}/>`;
        if (sl.filled) for (let k = 0; k < 6; k++) s += `<rect x="${x0 + 10 + k * 26}" y="${y - 8}" width="18" height="16" rx="2" fill="#15171C"/>`;
        else s += `<text x="${x0 + len / 2}" y="${y + 4}" font-size="11.5" text-anchor="middle" fill="${C.muted}">empty slot</text>`;
        s += '</g>';
        if (sl.filled) s += `<text x="${x0 + len - 6}" y="${y - 17}" font-size="11" text-anchor="end" fill="${C.ink}">${esc(sl.label)}</text>`;
      }
    });
    s += `<rect x="${cpuX}" y="${cpuY}" width="96" height="80" rx="10" fill="#fff" stroke="${C.ink}" stroke-width="2"/><text x="${cpuX + 48}" y="${cpuY + 36}" font-size="13" font-weight="700" text-anchor="middle" fill="${C.ink}">CPU</text>`;
    s += `<text x="${cpuX + 48}" y="${cpuY + 56}" font-size="11" text-anchor="middle" fill="${C.muted}">${n === 1 ? '1 channel' : n + ' channels'}</text>`;
    s += `<text x="${cpuX + 48}" y="${cpuY + 102}" font-size="11.5" text-anchor="middle" font-weight="600" fill="${C.accent}">${p.spec_gbps} GB/s</text>`;
    return s + '</svg>';
  },

  sparkline(values, color = C.accent) {
    const W = 260, H = 48;
    if (!values || values.length < 2) return `<svg class="chart" viewBox="0 0 ${W} ${H}" aria-hidden="true"></svg>`;
    const mx = Math.max(...values) * 1.15, mn = Math.min(...values) * 0.85;
    const pts = values.map((v, i) => `${(W * i / (values.length - 1)).toFixed(1)},${(H - 4 - (H - 8) * (v - mn) / ((mx - mn) || 1)).toFixed(1)}`);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><polygon points="0,${H} ${pts.join(' ')} ${W},${H}" fill="${color}" opacity=".08"/></svg>`;
  },

  /* Price vs score for every PC in the list. points: {x price, y score, label, tier} */
  priceScore({ points, budget, ticks, frontier, yTitle }) {
    // ticks: [{v, label}] for a stepped (level) axis; frontier: draw the best value reachable at each price
    // as a step line instead of joining every dot (what more money actually buys).
    const W = 640, H = 300, l = ticks ? 70 : 46, r = 20, t = 18, b = 42;
    const xs = points.map(p => p.x), xmn = Math.floor(Math.min(...xs, budget) / 1000) * 1000, xmx = Math.ceil(Math.max(...xs, budget) / 1000) * 1000;
    const ymn = ticks ? 0 : Math.max(0, Math.floor((Math.min(...points.map(p => p.y)) - 8) / 10) * 10), step = 10;
    const pad = ticks ? 8 : 0;
    const X = v => l + (W - l - r) * (v - xmn) / ((xmx - xmn) || 1), Y = v => t + pad + (H - t - b - 2 * pad) * (1 - (v - ymn) / (100 - ymn));
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Price versus how well the task runs">`;
    if (ticks) ticks.forEach(k => { s += `<line x1="${l}" x2="${W - r}" y1="${Y(k.v)}" y2="${Y(k.v)}" stroke="${C.grid}"/><text x="${l - 8}" y="${Y(k.v) + 4}" font-size="11" fill="${C.muted}" text-anchor="end">${esc(k.label)}</text>`; });
    else for (let v = ymn; v <= 100.01; v += step) s += `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${l - 8}" y="${Y(v) + 4}" font-size="11" fill="${C.muted}" text-anchor="end">${Math.round(v)}</text>`;
    for (let v = xmn; v <= xmx; v += 1000) s += `<text x="${X(v)}" y="${H - b + 18}" font-size="11" fill="${C.muted}" text-anchor="middle">${v / 1000}k</text>`;
    s += `<rect class="fade" x="${X(budget)}" y="${t}" width="${Math.max(0, W - r - X(budget))}" height="${H - t - b}" fill="${C.red}" opacity=".05"/>`;
    s += `<line x1="${X(budget)}" x2="${X(budget)}" y1="${t}" y2="${H - b}" stroke="${C.red}" stroke-dasharray="5 4"/><text x="${X(budget) + 6}" y="${H - b - 8}" font-size="11" fill="${C.red}">your budget</text>`;
    const sorted = [...points].sort((a, b) => a.x - b.x);
    if (frontier) {
      let best = -1, path = '';
      sorted.forEach((p, i) => {
        if (p.y <= best) return;
        path += i === 0 || best < 0 ? `M${X(p.x)},${Y(p.y)}` : `H${X(p.x)}V${Y(p.y)}`;
        best = p.y;
      });
      path += `H${W - r}`;
      s += `<path class="fade" d="${path}" fill="none" stroke="${C.ink}" stroke-width="1.5" stroke-linejoin="round" opacity=".55"/>`;
    } else {
      s += `<polyline class="fade" points="${sorted.map(p => `${X(p.x)},${Y(p.y)}`).join(' ')}" fill="none" stroke="${C.gray}" stroke-width="1.5"/>`;
    }
    sorted.forEach((p, i) => {
      const hl = !!p.tier, jr = p.tier === 'JUST RIGHT' || p.tier === 'just_right', col = jr ? C.accent : (hl ? C.ink : (p.avoid ? C.red : C.gray));
      const fill = hl ? col : (p.avoid ? '#F3C9C1' : '#fff');
      s += `<circle class="pt pop" ${p.id ? `data-act="pc" data-id="${esc(p.id)}" style="cursor:pointer;animation-delay:${i * 40}ms"` : `style="animation-delay:${i * 40}ms"`} cx="${X(p.x)}" cy="${Y(p.y)}" r="${hl ? 8 : 5.5}" fill="${fill}" stroke="${col}" stroke-width="2"><title>${esc(p.label)}: RM ${p.x.toLocaleString()} · ${esc(p.value || `score ${p.y}`)}${p.avoid ? ' · avoid' : ''}</title></circle>`;
      const below = !jr && Y(p.y) + 24 < H - b - 2;   // label under the dot unless that hits the price axis
      if (hl) s += `<text class="fade" x="${X(p.x) < l + 40 ? X(p.x) - 6 : X(p.x)}" y="${below ? Y(p.y) + 24 : Y(p.y) - 14}" font-size="12" font-weight="600" fill="${col}" text-anchor="${X(p.x) < l + 40 ? 'start' : 'middle'}">${esc(p.tierLabel)}</text>`;
    });
    s += `<text x="${(l + W - r) / 2}" y="${H - 6}" font-size="12" fill="${C.muted}" text-anchor="middle">Price (RM) →</text>`;
    if (!ticks) s += `<text x="12" y="${(t + H - b) / 2}" font-size="12" fill="${C.muted}" text-anchor="middle" transform="rotate(-90 12 ${(t + H - b) / 2})">${esc(yTitle || 'How well it runs (0–100) →')}</text>`;
    return s + '</svg>';
  },
};
window.Charts = Charts;
window.esc = esc;
window.CHART_COLORS = C;
