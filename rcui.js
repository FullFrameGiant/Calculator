/* rcui.js — Res / Cap 分頁（電阻 / 電容）介面 */
(function () {
  'use strict';

  const RC = window.RC;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const panel = $('.panel-rc');
  if (!panel || !RC) return;

  const homeEl = $('.rc-home', panel);
  const pageEl = $('.rc-page', panel);
  const segEl = $('.rc-seg', panel);
  const cardEl = $('.rc-card', panel);
  const tagsEl = $('.rc-tags', panel);
  const valEl = $('.rc-val', panel);
  const subEl = $('.rc-sub', panel);
  const hintEl = $('.rc-hint', panel);
  const bodyEl = $('.rc-body', panel);
  const toastEl = $('.toast');

  const ST_KEY = 'calc.rc.v1';
  const LONG_PRESS_MS = 450;

  const MODES = {
    res: [['band', '色環'], ['smd', 'SMD'], ['val', '數值→色碼']],
    cap: [['code', '代碼'], ['band', '色碼'], ['val', '數值→代碼']],
  };
  // 單位鍵：電阻以 Ω 為基準，電容以 pF 為基準
  const UNITS = {
    res: [[3, 'k'], [6, 'M'], [-3, 'm'], [9, 'G'], [0, 'Ω']],
    cap: [[0, 'p'], [3, 'n'], [6, 'μ'], [9, 'm'], [12, 'F']],
  };
  const UNIT_TXT = {
    res: { '-3': 'mΩ', 0: 'Ω', 3: 'kΩ', 6: 'MΩ', 9: 'GΩ' },
    cap: { 0: 'pF', 3: 'nF', 6: 'μF', 9: 'mF', 12: 'F' },
  };
  const R_ROLE_SHORT = { d: '', m: '×', t: '±', c: 'ppm' };
  const R_ROLE_NAME = { d: '位數', m: '倍率', t: '誤差', c: '溫度係數' };
  const C_ROLE_SHORT = { d: '', m: '×', t: '±', v: 'V' };
  const C_ROLE_NAME = { d: '位數', m: '倍率 (pF)', t: '誤差', v: '耐壓' };
  // 誤差 % → 字母；耐壓 V → EIA 字碼（色碼 → 代碼對照用）
  const PCT_LETTER = { 1: 'F', 2: 'G', 5: 'J', 10: 'K', 20: 'M' };
  const VOLT_CODE = {};
  RC.CAP_VOLT.forEach(([c, v]) => (VOLT_CODE[v] = c));

  /* ---------- 狀態 ---------- */
  function defaults() {
    return {
      res: {
        mode: 'band',
        n: 4,
        bands: { 4: RC.R_DEFAULT[4].slice(), 5: RC.R_DEFAULT[5].slice(), 6: RC.R_DEFAULT[6].slice() },
        sel: 0,
        smd: '',
        val: { s: '', p: 0 },
      },
      cap: { mode: 'code', code: '', tol: '', volt: '', bands: RC.C_DEFAULT.slice(), sel: 0, val: { s: '', p: 0 } },
    };
  }
  function load() {
    const d = defaults();
    try {
      const s = JSON.parse(localStorage.getItem(ST_KEY));
      if (!s || !s.res || !s.cap) return d;
      const r = s.res;
      const c = s.cap;
      if (MODES.res.some((m) => m[0] === r.mode)) d.res.mode = r.mode;
      if ([4, 5, 6].includes(r.n)) d.res.n = r.n;
      [4, 5, 6].forEach((n) => {
        if (r.bands && Array.isArray(r.bands[n]) && RC.resDecode(r.bands[n]).ok) d.res.bands[n] = r.bands[n];
      });
      if (typeof r.smd === 'string' && r.smd.length <= 4) d.res.smd = r.smd;
      if (r.val && typeof r.val.s === 'string' && UNIT_TXT.res[r.val.p] !== undefined) d.res.val = r.val;
      if (MODES.cap.some((m) => m[0] === c.mode)) d.cap.mode = c.mode;
      if (typeof c.code === 'string' && c.code.length <= 6) d.cap.code = c.code;
      if (RC.CAP_TOL_MAP[c.tol]) d.cap.tol = c.tol;
      if (RC.CAP_VOLT_MAP[c.volt]) d.cap.volt = c.volt;
      if (Array.isArray(c.bands) && RC.capBandsDecode(c.bands).ok) d.cap.bands = c.bands;
      if (c.val && typeof c.val.s === 'string' && UNIT_TXT.cap[c.val.p] !== undefined) d.cap.val = c.val;
    } catch (e) {}
    return d;
  }
  let st = load();
  let kind = null; // null = 選擇頁；'res' / 'cap'
  let inHistory = false;
  let jumps = []; // 這次 render 產生的「點了跳過去」動作

  function save() {
    try {
      localStorage.setItem(ST_KEY, JSON.stringify(st));
    } catch (e) {}
  }

  /* ---------- 小工具 ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const fmt = (k, m, e) => (k === 'res' ? RC.resFmt(m, e) : RC.capFmt(m, e));
  function curBands(k) {
    return k === 'res' ? st.res.bands[st.res.n] : st.cap.bands;
  }
  function roles(k) {
    return k === 'res' ? RC.R_ROLES[st.res.n] : RC.C_ROLES;
  }
  function bandLabel(k, role, color) {
    return k === 'res' ? RC.resBandLabel(role, color, st.res.n) : RC.capBandLabel(role, color);
  }
  function swStyle(id) {
    const c = RC.COLOR[id];
    return `--sw:${c.hex || 'transparent'};--fg:${c.fg}`;
  }
  function strip(bands) {
    return (
      '<span class="rc-strip">' +
      bands.map((b) => `<i class="c-${b}" style="${swStyle(b)}"></i>`).join('') +
      '</span><span class="rc-names">' +
      bands.map((b) => RC.COLOR[b].zh).join('') +
      '</span>'
    );
  }
  function jump(act) {
    jumps.push(act);
    return `data-j="${jumps.length - 1}"`;
  }
  // 數值 → 輸入框狀態（字串＋單位）
  function setVal(k, m, e) {
    const x = RC.norm(m, e);
    const d = String(x.m);
    const L = d.length - 1 + x.e;
    const keys = Object.keys(UNIT_TXT[k]).map(Number);
    let P = Math.floor(L / 3) * 3;
    P = Math.min(Math.max(...keys), Math.max(Math.min(...keys), P));
    st[k].val = { s: x.m ? RC.shiftDec(d, x.e - P) : '0', p: P };
  }
  function convLine(m, e, skipUnit) {
    const out = [];
    [['pF', 0], ['nF', -3], ['μF', -6]].forEach(([u, sh]) => {
      if (u === skipUnit) return;
      const s = RC.fixed(m, e, sh);
      if (s.length <= 13) out.push(s + ' ' + u);
    });
    return out.length ? '= ' + out.join(' = ') : '';
  }
  function eTag(m, e, list) {
    if (!m) return { t: '0 Ω 跳線', cls: 'info' };
    const s = RC.eSeriesOf(m, e).filter((n) => list.includes(n));
    return s.length ? { t: s[0] + ' 標準值', cls: 'ok' } : { t: '非 ' + list[list.length - 1] + ' 標準值', cls: 'no' };
  }
  const R_SERIES = ['E6', 'E12', 'E24', 'E48', 'E96'];
  const C_SERIES = ['E6', 'E12', 'E24'];

  /* ---------- 計算目前要顯示的結果 ---------- */
  function compute(k) {
    const s = st[k];
    if (k === 'res' && s.mode === 'band') {
      const bands = curBands('res');
      const r = RC.resDecode(bands);
      if (!r.ok) return { state: 'err', sub: [r.err] };
      const v = RC.toNum(r.m, r.e);
      const res = {
        state: 'ok', m: r.m, e: r.e, val: RC.resFmt(r.m, r.e), tol: '±' + r.tol + '%',
        tags: [eTag(r.m, r.e, R_SERIES)],
        sub: [r.m ? RC.resFmtF(v * (1 - r.tol / 100)) + ' ~ ' + RC.resFmtF(v * (1 + r.tol / 100)) : '0 Ω 跳線'],
      };
      if (r.tolLetter) res.tags.push({ t: '誤差碼 ' + r.tolLetter, cls: 'info' });
      if (r.tcr) res.sub[0] += ' · ' + r.tcr + ' ppm/K';
      // 不是標準值、但反過來讀是 → 提示可能讀反了
      if (r.m && !RC.eSeriesOf(r.m, r.e).length) {
        const rv = RC.resReverse(bands);
        if (rv && rv.m && RC.eSeriesOf(rv.m, rv.e).length)
          res.hint = { t: `可能讀反了？反過來是 ${RC.resFmt(rv.m, rv.e)} ±${rv.tol}%　⇄ 套用`, act: { to: 'rev' } };
      }
      return res;
    }
    if (k === 'res' && s.mode === 'smd') {
      const r = RC.smdDecode(s.smd);
      if (r.empty) return { state: 'empty', sub: ['輸入電阻上的代碼，例：472、4R7、1002、01C'] };
      if (r.partial) return { state: 'partial', sub: [r.hint] };
      if (!r.ok) return { state: 'err', sub: [r.err] };
      const res = {
        state: 'ok', m: r.m, e: r.e, val: RC.resFmt(r.m, r.e), tol: '',
        tags: [eTag(r.m, r.e, R_SERIES)],
        sub: [r.kind === 'jumper' ? '0 Ω 跳線' : r.label + (r.tol ? ` · 一般 ±${r.tol}%` : '')],
      };
      if (r.alt) res.hint = { t: `若是 EIA-96 標示：${RC.resFmt(r.alt.m, r.alt.e)}`, act: null };
      return res;
    }
    if (s.mode === 'val') {
      const x = RC.parseValue(s.val.s, s.val.p);
      const typed = (s.val.s || '') + ' ' + UNIT_TXT[k][s.val.p];
      if (!x) return { state: 'input', typed, sub: [k === 'res' ? '輸入阻值 → 色環、SMD 代碼' : '輸入容值 → 代碼、色碼'] };
      const res = { state: 'input', typed, m: x.m, e: x.e, tags: [eTag(x.m, x.e, k === 'res' ? R_SERIES : C_SERIES)] };
      if (k === 'res') res.sub = [x.m && (s.val.p !== 0 || s.val.s.includes('.')) ? '= ' + RC.fixed(x.m, x.e, 0) + ' Ω' : ''];
      else res.sub = [convLine(x.m, x.e, UNIT_TXT.cap[s.val.p])];
      if (!x.m && k === 'cap') res.tags = [];
      return res;
    }
    // 電容：代碼 / 色碼
    let r;
    let tol = null;
    let volt = null;
    if (s.mode === 'code') {
      r = RC.capCodeDecode(s.code);
      if (r.empty) return { state: 'empty', sub: ['輸入電容上的代碼，例：104、4R7、.1'], volt: s.volt };
      if (r.partial) return { state: 'partial', sub: [r.hint] };
      if (!r.ok) return { state: 'err', sub: [r.err] };
      tol = s.tol ? RC.capTolOf(s.tol, RC.toNum(r.m, r.e)) : null;
      volt = s.volt ? RC.CAP_VOLT_MAP[s.volt] : null;
    } else {
      r = RC.capBandsDecode(s.bands);
      if (!r.ok) return { state: 'err', sub: [r.err] };
      tol = r.tol;
      volt = r.volt;
    }
    const pf = RC.toNum(r.m, r.e);
    const unit = RC.capFmt(r.m, r.e).split(' ')[1];
    const line2 = [];
    if (tol) {
      const [a, b] = RC.tolRange(pf, tol);
      line2.push(RC.capFmtF(a) + ' ~ ' + RC.capFmtF(b));
    }
    if (volt) line2.push('耐壓 ' + RC.voltTxt(volt));
    const res = {
      state: 'ok', m: r.m, e: r.e, val: RC.capFmt(r.m, r.e), tol: tol ? RC.tolText(tol) : '',
      tags: [], sub: [convLine(r.m, r.e, unit), line2.join(' · ')],
    };
    if (s.mode === 'code' && r.label) res.tags.push({ t: r.label, cls: 'info' });
    else res.tags.push(eTag(r.m, r.e, C_SERIES));
    return res;
  }

  // 選擇頁上「上次」的摘要
  function summary(k) {
    const r = compute(k);
    if (r.m === undefined) return '';
    if (r.state === 'input') return fmt(k, r.m, r.e);
    return r.val + (r.tol ? ' ' + r.tol : '');
  }

  /* ---------- 圖 ---------- */
  const R_X = { 4: [112, 138, 164, 222], 5: [108, 130, 152, 174, 222], 6: [105, 125, 145, 165, 205, 227] };
  const R_W = { 4: 15, 5: 13, 6: 12 };
  const R_BODY =
    'M50 22H80C92 22 94 29 104 29H236C246 29 248 22 260 22H290A20 20 0 0 1 310 42V58A20 20 0 0 1 290 78H260C248 78 246 71 236 71H104C94 71 92 78 80 78H50A20 20 0 0 1 30 58V42A20 20 0 0 1 50 22Z';
  const DEFS =
    '<defs>' +
    '<linearGradient id="rcBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6e7c6"/><stop offset=".55" stop-color="#e5cc9c"/><stop offset="1" stop-color="#cdb07c"/></linearGradient>' +
    '<linearGradient id="rcGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6dc7c"/><stop offset=".5" stop-color="#d4a72c"/><stop offset="1" stop-color="#a87d12"/></linearGradient>' +
    '<linearGradient id="rcSilver" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1f3f6"/><stop offset=".5" stop-color="#c3c8cf"/><stop offset="1" stop-color="#8d949d"/></linearGradient>' +
    '<linearGradient id="rcMetal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f5f8"/><stop offset=".5" stop-color="#c9cfd7"/><stop offset="1" stop-color="#99a1ab"/></linearGradient>' +
    '<linearGradient id="rcDisc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7c75e"/><stop offset="1" stop-color="#df9426"/></linearGradient>' +
    '<linearGradient id="rcShine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
    '</defs>';
  function fillOf(id) {
    if (id === 'gold') return 'url(#rcGold)';
    if (id === 'silver') return 'url(#rcSilver)';
    return RC.COLOR[id].hex;
  }

  function resArt() {
    const bands = curBands('res');
    const n = bands.length;
    const X = R_X[n];
    const w = R_W[n];
    const rl = RC.R_ROLES[n];
    const sel = st.res.sel;
    let digit = 0;
    let s = `<svg viewBox="0 0 340 112" class="rc-svg">${DEFS}<clipPath id="rcClip"><path d="${R_BODY}"/></clipPath>`;
    s += '<path d="M4 50H336" stroke="#2b3a55" stroke-width="9" stroke-linecap="round"/><path d="M4 50H336" stroke="url(#rcMetal)" stroke-width="5.5" stroke-linecap="round"/>';
    s += `<path d="${R_BODY}" fill="url(#rcBody)"/><g clip-path="url(#rcClip)">`;
    bands.forEach((b, i) => {
      if (b !== 'none') s += `<rect x="${X[i] - w / 2}" y="0" width="${w}" height="100" fill="${fillOf(b)}"/>`;
    });
    s += '<rect x="30" y="22" width="280" height="22" fill="url(#rcShine)"/></g>';
    s += `<path d="${R_BODY}" fill="none" stroke="#2b3a55" stroke-width="2.6"/>`;
    // 選中的環
    const sx = X[sel];
    s += `<rect class="rc-selbox" x="${sx - w / 2 - 4}" y="14" width="${w + 8}" height="72" rx="7"/>`;
    s += `<path class="rc-selarrow" d="M${sx - 6} 3h12l-6 7z"/>`;
    // 標籤＋點擊區
    bands.forEach((b, i) => {
      const r = rl[i];
      const lab = r === 'd' ? String(++digit) : R_ROLE_SHORT[r];
      s += `<text x="${X[i]}" y="104" class="rc-blab${i === sel ? ' on' : ''}" text-anchor="middle">${lab}</text>`;
      const left = i ? (X[i - 1] + X[i]) / 2 : X[i] - 16;
      const right = i < n - 1 ? (X[i] + X[i + 1]) / 2 : X[i] + 16;
      s += `<rect class="rc-hit" data-band="${i}" x="${left}" y="0" width="${right - left}" height="112"/>`;
    });
    return s + '</svg>';
  }

  function filmArt() {
    const bands = st.cap.bands;
    const sel = st.cap.sel;
    const top = 6;
    const hs = [17, 17, 17, 17, 22];
    let s = `<svg viewBox="0 0 340 126" class="rc-svg">${DEFS}<clipPath id="rcFilm"><rect x="112" y="${top}" width="116" height="92" rx="12"/></clipPath>`;
    s += '<path d="M138 96v26M202 96v26" stroke="#2b3a55" stroke-width="8" stroke-linecap="round"/><path d="M138 96v26M202 96v26" stroke="url(#rcMetal)" stroke-width="4.5" stroke-linecap="round"/>';
    s += `<rect x="112" y="${top}" width="116" height="92" rx="12" fill="#e9e3d6"/><g clip-path="url(#rcFilm)">`;
    let y = top;
    const ys = [];
    bands.forEach((b, i) => {
      ys.push(y);
      if (b !== 'none') s += `<rect x="100" y="${y}" width="140" height="${hs[i]}" fill="${fillOf(b)}"/>`;
      y += hs[i];
    });
    s += `<rect x="112" y="${top}" width="34" height="92" fill="url(#rcShine)" opacity=".7"/></g>`;
    s += `<rect x="112" y="${top}" width="116" height="92" rx="12" fill="none" stroke="#2b3a55" stroke-width="2.6"/>`;
    // 分隔細線
    for (let i = 1; i < 5; i++) s += `<path d="M113 ${ys[i]}H227" stroke="#2b3a55" stroke-opacity=".18" stroke-width="1"/>`;
    const sy = ys[sel];
    s += `<rect class="rc-selbox" x="106" y="${sy - 2}" width="128" height="${hs[sel] + 4}" rx="6"/>`;
    s += `<path class="rc-selarrow" d="M92 ${sy + hs[sel] / 2 - 6}v12l8-6z"/>`;
    bands.forEach((b, i) => {
      const r = RC.C_ROLES[i];
      const lab = r === 'd' ? String(i + 1) : C_ROLE_SHORT[r];
      s += `<text x="252" y="${ys[i] + hs[i] / 2 + 4}" class="rc-blab${i === sel ? ' on' : ''}" text-anchor="middle">${lab}</text>`;
      s += `<rect class="rc-hit" data-band="${i}" x="60" y="${ys[i]}" width="220" height="${hs[i]}"/>`;
    });
    return s + '</svg>';
  }

  function smdArt() {
    const code = st.res.smd;
    const txt = code ? esc(code) : '<tspan class="rc-ph">•••</tspan>';
    return (
      `<svg viewBox="0 0 340 100" class="rc-svg">${DEFS}` +
      '<rect x="64" y="20" width="34" height="62" rx="5" fill="url(#rcMetal)" stroke="#2b3a55" stroke-width="2.5"/>' +
      '<rect x="242" y="20" width="34" height="62" rx="5" fill="url(#rcMetal)" stroke="#2b3a55" stroke-width="2.5"/>' +
      '<rect x="88" y="16" width="164" height="70" rx="7" fill="#26282f" stroke="#2b3a55" stroke-width="2.5"/>' +
      '<rect x="92" y="20" width="156" height="14" rx="5" fill="#fff" opacity=".08"/>' +
      `<text x="170" y="64" text-anchor="middle" class="rc-smdtxt">${txt}</text></svg>`
    );
  }

  function discArt() {
    const c = st.cap;
    const code = c.code ? esc(c.code) + (c.tol ? esc(c.tol) : '') : '<tspan class="rc-ph">•••</tspan>';
    const volt = c.volt ? esc(c.volt) : '';
    return (
      `<svg viewBox="0 0 340 104" class="rc-svg">${DEFS}` +
      '<path d="M150 76 144 102M190 76l6 26" stroke="#2b3a55" stroke-width="8" stroke-linecap="round"/><path d="M150 76 144 102M190 76l6 26" stroke="url(#rcMetal)" stroke-width="4.5" stroke-linecap="round"/>' +
      '<ellipse cx="170" cy="44" rx="62" ry="40" fill="url(#rcDisc)" stroke="#2b3a55" stroke-width="2.6"/>' +
      '<ellipse cx="148" cy="24" rx="26" ry="9" fill="#fff" opacity=".3"/>' +
      (volt ? `<text x="170" y="32" text-anchor="middle" class="rc-disctxt sm">${volt}</text>` : '') +
      `<text x="170" y="${volt ? 60 : 54}" text-anchor="middle" class="rc-disctxt">${code}</text></svg>`
    );
  }

  /* ---------- 版面（換模式時才重建） ---------- */
  function keyBtn(k, label, cls, sub) {
    return `<button class="key ${cls || 'k-white'}" data-k="${k}">${sub ? `<b>${label}</b><small>${sub}</small>` : label}</button>`;
  }
  function viewHTML() {
    const s = st[kind];
    if (s.mode === 'band') {
      const tools =
        kind === 'res'
          ? `<button class="rc-tool" data-act="rev">⇄ 反向</button><span class="rc-selname"></span>
             <div class="rc-mini">${[4, 5, 6].map((n) => `<button data-n="${n}">${n} 環</button>`).join('')}</div>`
          : `<span class="rc-tool flat">薄膜電容 ↓</span><span class="rc-selname"></span><span class="rc-tool flat ghost">由上往下讀</span>`;
      return `<div class="rc-tools">${tools}</div><div class="rc-art"></div><div class="rc-pal"></div><div class="rc-equiv"></div>`;
    }
    if (kind === 'res' && s.mode === 'smd') {
      const L = [['Z', '×0.001'], ['Y', '×0.01'], ['X', '×0.1'], ['A', '×1'], ['B', '×10'], ['C', '×100'], ['D', '×1k'], ['E', '×10k'], ['F', '×100k']];
      const g = (a) => a.map((k) => keyBtn(k, k, Number(k) % 2 ? 'k-gray' : 'k-white')).join('');
      const l = (a) => a.map(([k, sub]) => keyBtn(k, k, 'k-lav k-let', sub)).join('');
      return (
        '<div class="rc-art"></div><div class="rc-equiv"></div>' +
        '<div class="rc-keys rc-keys-smd">' +
        g(['7', '8', '9']) + l(L.slice(0, 3)) +
        g(['4', '5', '6']) + l(L.slice(3, 6)) +
        g(['1', '2', '3']) + l(L.slice(6, 9)) +
        keyBtn('R', 'R', 'k-blue k-r') + keyBtn('0', '0') + keyBtn('del', 'del', 'k-peach k-fn') +
        `<button class="key k-yellow k-fn wide3" data-k="ac">AC</button></div>`
      );
    }
    if (kind === 'cap' && s.mode === 'code') {
      const tols = RC.CAP_TOL.map((t) => {
        const sub = t.abs !== undefined ? t.abs + 'p' : t.plus !== undefined ? '+80%' : t.pct + '%';
        return `<button class="rc-chip" data-tol="${t.c}"><b>${t.c}</b><small>${sub}</small></button>`;
      }).join('');
      const volts = RC.CAP_VOLT.map(([c, v]) => `<button class="rc-chip v" data-volt="${c}"><b>${c}</b><small>${RC.voltTxt(v)}</small></button>`).join('');
      return (
        '<div class="rc-art"></div>' +
        `<div class="rc-row"><span class="rc-rowlab">誤差</span><div class="rc-chips rc-tolrow">${tols}</div></div>` +
        `<div class="rc-row"><span class="rc-rowlab">耐壓</span><div class="rc-chips rc-voltrow">${volts}</div></div>` +
        '<div class="rc-keys rc-keys-code">' +
        keyBtn('7', '7', 'k-gray') + keyBtn('8', '8') + keyBtn('9', '9', 'k-gray') + keyBtn('del', 'del', 'k-peach k-fn') +
        keyBtn('4', '4') + keyBtn('5', '5', 'k-gray') + keyBtn('6', '6') + keyBtn('ac', 'AC', 'k-yellow k-fn') +
        keyBtn('1', '1', 'k-gray') + keyBtn('2', '2') + keyBtn('3', '3', 'k-gray') + keyBtn('R', 'R', 'k-blue k-r') +
        `<button class="key k-white wide2" data-k="0">0</button>` + `<button class="key k-white wide2" data-k=".">.</button>` +
        '</div>'
      );
    }
    // 數值 → 代碼
    const U = UNITS[kind];
    const u = (i, cls) => `<button class="key k-lav k-unit ${cls || ''}" data-k="u:${U[i][0]}">${U[i][1]}</button>`;
    return (
      '<div class="rc-out"></div>' +
      '<div class="rc-keys rc-keys-val">' +
      keyBtn('7', '7', 'k-gray') + keyBtn('8', '8') + keyBtn('9', '9', 'k-gray') + keyBtn('del', 'del', 'k-peach k-fn') + keyBtn('ac', 'AC', 'k-yellow k-fn') +
      keyBtn('4', '4') + keyBtn('5', '5', 'k-gray') + keyBtn('6', '6') + u(0) + u(1) +
      keyBtn('1', '1', 'k-gray') + keyBtn('2', '2') + keyBtn('3', '3', 'k-gray') + u(2) + u(3) +
      `<button class="key k-white wide2" data-k="0">0</button>` + keyBtn('.', '.', 'k-white k-dot') + u(4, 'wide2') +
      '</div>'
    );
  }

  /* ---------- Render ---------- */
  function render() {
    jumps = [];
    if (!kind) {
      $$('.rc-last', homeEl).forEach((el) => {
        const t = summary(el.dataset.last);
        el.textContent = t ? '上次：' + t : '';
      });
      save();
      return;
    }
    const s = st[kind];
    $$('button', segEl).forEach((b) => b.classList.toggle('on', b.dataset.mode === s.mode));
    const view = kind + ':' + s.mode;
    if (bodyEl.dataset.view !== view) {
      bodyEl.dataset.view = view;
      bodyEl.className = 'rc-body v-' + kind + '-' + s.mode;
      bodyEl.innerHTML = viewHTML();
      const on = $(`[data-volt="${s.volt}"]`, bodyEl);
      if (s.volt && on) requestAnimationFrame(() => (on.parentNode.scrollLeft = on.offsetLeft - on.parentNode.clientWidth / 2 + on.offsetWidth / 2));
    }
    const r = compute(kind);
    renderCard(r);
    renderBody(r);
    save();
  }

  function renderCard(r) {
    const s = st[kind];
    cardEl.className = 'rc-card ' + kind + ' st-' + r.state + (r.hint ? ' has-hint' : '');
    tagsEl.innerHTML = (r.tags || []).map((t) => `<span class="rc-tag ${t.cls}">${esc(t.t)}</span>`).join('');
    let html;
    if (r.state === 'input') {
      const unit = UNIT_TXT[kind][s.val.p];
      html = `<span class="num${s.val.s ? '' : ' ph'}">${esc(s.val.s || '0')}</span><span class="caret"></span><span class="unit">${unit}</span>`;
    } else if (r.state === 'ok') {
      const [num, unit] = r.val.split(' ');
      html = `<span class="num">${esc(num)}</span><span class="unit">${esc(unit)}</span>` + (r.tol ? `<span class="tol">${esc(r.tol)}</span>` : '');
    } else if (r.state === 'err') {
      html = '<span class="num err">?</span>';
    } else {
      html = `<span class="num ph">${kind === 'res' ? '— Ω' : '— F'}</span>`;
    }
    $('.txt', valEl).innerHTML = html;
    subEl.innerHTML = (r.sub || []).filter((x) => x).map((x) => `<div>${esc(x)}</div>`).join('');
    if (r.hint) {
      hintEl.hidden = false;
      hintEl.textContent = r.hint.t;
      hintEl.classList.toggle('act', !!r.hint.act);
      hintEl.dataset.j = r.hint.act ? jumps.push(r.hint.act) - 1 : '';
    } else hintEl.hidden = true;
    fitVal();
  }

  // 太長就縮小字
  function fitVal() {
    const txt = $('.txt', valEl);
    txt.style.fontSize = '';
    const avail = valEl.clientWidth - 6;
    const w = txt.scrollWidth;
    if (avail > 0 && w > avail) txt.style.fontSize = Math.max(0.55, avail / w) + 'em';
  }

  function renderBody(r) {
    const s = st[kind];
    if (s.mode === 'band') {
      const bands = curBands(kind);
      const rl = roles(kind);
      if (s.sel >= bands.length) s.sel = bands.length - 1;
      const role = rl[s.sel];
      $('.rc-art', bodyEl).innerHTML = kind === 'res' ? resArt() : filmArt();
      const pos = kind === 'res' ? '環' : '條';
      const nameTbl = kind === 'res' ? R_ROLE_NAME : C_ROLE_NAME;
      let dn = 0;
      for (let i = 0; i <= s.sel; i++) if (rl[i] === 'd') dn++;
      $('.rc-selname', bodyEl).textContent = `第 ${s.sel + 1} ${pos}：` + (role === 'd' ? `第 ${dn} 位數` : nameTbl[role]);
      if (kind === 'res') $$('.rc-mini button', bodyEl).forEach((b) => b.classList.toggle('on', +b.dataset.n === st.res.n));
      $('.rc-pal', bodyEl).innerHTML = RC.COLORS.map((c) => {
        let lab = bandLabel(kind, role, c.id);
        const ok = lab !== null;
        if (ok && role === 't') lab = lab.replace('±', '').replace('%/', '/');
        if (ok && role === 'c') lab = lab.replace('ppm', '');
        if (ok && role === 'v') lab = lab.replace(' V', 'V').replace(' kV', 'kV');
        const len = ok ? (lab.length >= 7 ? 'l7' : 'l' + Math.min(5, lab.length)) : '';
        return `<button class="rc-sw c-${c.id}${bands[s.sel] === c.id ? ' on' : ''}" data-color="${c.id}" style="${swStyle(c.id)}"${ok ? '' : ' disabled'}><b class="${len}">${ok ? esc(lab) : ''}</b><i>${c.zh}</i></button>`;
      }).join('');
      renderEquiv(r);
      return;
    }
    if (kind === 'res' && s.mode === 'smd') {
      $('.rc-art', bodyEl).innerHTML = smdArt();
      renderEquiv(r);
      $$('.rc-keys .key', bodyEl).forEach((b) => (b.disabled = !RC.smdKeyOk(s.smd, b.dataset.k)));
      return;
    }
    if (kind === 'cap' && s.mode === 'code') {
      $('.rc-art', bodyEl).innerHTML = discArt();
      $$('[data-tol]', bodyEl).forEach((b) => b.classList.toggle('on', b.dataset.tol === s.tol));
      $$('[data-volt]', bodyEl).forEach((b) => b.classList.toggle('on', b.dataset.volt === s.volt));
      $$('.rc-keys .key', bodyEl).forEach((b) => (b.disabled = !RC.capKeyOk(s.code, b.dataset.k)));
      return;
    }
    // 數值 → 代碼
    const v = s.val;
    $$('.rc-keys .key', bodyEl).forEach((b) => {
      const k = b.dataset.k;
      if (k.startsWith('u:')) {
        b.classList.toggle('on', Number(k.slice(2)) === v.p);
        return;
      }
      const digits = v.s.replace(/\D/g, '').length;
      if (k === 'del' || k === 'ac') b.disabled = !v.s;
      else if (k === '.') b.disabled = v.s.includes('.') || digits >= 7;
      else b.disabled = digits >= 7;
    });
    $('.rc-out', bodyEl).innerHTML = kind === 'res' ? resOut(r) : capOut(r);
  }

  function row(label, content, j, cls) {
    return `<${j ? 'button' : 'div'} class="rc-orow${cls ? ' ' + cls : ''}"${j ? ' ' + j : ''}><span class="lab">${label}</span><span class="cnt">${content}</span>${j ? '<span class="go">›</span>' : ''}</${j ? 'button' : 'div'}>`;
  }
  function codeChip(label, code, act) {
    return `<button class="rc-code" ${jump(act)}><small>${label}</small>${esc(code)}</button>`;
  }
  function nearRow(k, name, m, e) {
    const n = RC.nearest(name, m, e);
    if (!n) return '';
    if (n.exact) return row(name, '<span class="rc-ok">✓ 是標準值</span>');
    const c = (x) => {
      const t = fmt(k, x.m, x.e);
      const best = x.m === n.closest.m && x.e === n.closest.e;
      return `<button class="rc-code near${best ? ' best' : ''}" ${jump({ to: 'val', m: x.m, e: x.e })}>${esc(t)}</button>`;
    };
    return row(name, `<span class="rc-near">${c(n.lo)}<em>‹ 你 ›</em>${c(n.hi)}</span>`);
  }

  function resOut(r) {
    if (r.m === undefined) return '<div class="rc-empty">輸入數值，下面會列出色環、SMD 代碼和最接近的標準值</div>';
    if (!r.m) return row('色環', '單一黑環') + row('SMD', '<span class="rc-codes">0 · 000 · 0000</span>');
    let html = '';
    const b4 = RC.resToBands(r.m, r.e, 2);
    const b5 = RC.resToBands(r.m, r.e, 3);
    html += b4
      ? row('4 環', strip(b4.concat('gold')) + '<span class="rc-t">±5%</span>', jump({ to: 'resband', n: 4, bands: b4.concat('gold') }))
      : row('4 環', `<span class="rc-na">${RC.toSig(r.m, r.e, 2) ? '超出色環範圍' : '有效位數太多，用 5 環'}</span>`);
    html += b5
      ? row('5 環', strip(b5.concat('brown')) + '<span class="rc-t">±1%</span>', jump({ to: 'resband', n: 5, bands: b5.concat('brown') }))
      : row('5 環', `<span class="rc-na">${RC.toSig(r.m, r.e, 3) ? '超出色環範圍' : '超過 3 位有效數字'}</span>`);
    const smd = RC.resToSmd(r.m, r.e);
    const chips = [];
    if (smd.s3) chips.push(codeChip('3碼', smd.s3, { to: 'smd', code: smd.s3 }));
    if (smd.s4) chips.push(codeChip('4碼', smd.s4, { to: 'smd', code: smd.s4 }));
    if (smd.eia) chips.push(codeChip('EIA-96', smd.eia, { to: 'smd', code: smd.eia }));
    html += row('SMD', chips.length ? `<span class="rc-codes">${chips.join('')}</span>` : '<span class="rc-na">無法用代碼表示</span>');
    html += nearRow('res', 'E24', r.m, r.e) + nearRow('res', 'E96', r.m, r.e);
    return html;
  }

  function capOut(r) {
    if (r.m === undefined || !r.m) return '<div class="rc-empty">輸入數值＋單位，下面會列出代碼、色碼和最接近的標準值</div>';
    let html = '';
    const c = RC.capToCode(r.m, r.e);
    const chips = [];
    if (c.code) chips.push(codeChip('代碼', c.code, { to: 'capcode', code: c.code }));
    c.alts.forEach((a) => chips.push(codeChip('也寫作', a, { to: 'capcode', code: a })));
    html += row('代碼', chips.length ? `<span class="rc-codes">${chips.join('')}</span>` : '<span class="rc-na">超過 2 位有效數字</span>');
    const b = RC.capToBands(r.m, r.e);
    html += b
      ? row('色碼', strip(b) + '<span class="rc-t">＋誤差、耐壓</span>', jump({ to: 'capband', bands: b }))
      : row('色碼', '<span class="rc-na">無法用色碼表示</span>');
    // 標準值：屬於最小的哪個 E 系列；再列出更粗一級系列裡最接近的值
    const order = ['E6', 'E12', 'E24'];
    const ins = RC.eSeriesOf(r.m, r.e).filter((n) => order.includes(n));
    if (ins.length) {
      const also = ins.length > 1 ? `<span class="rc-na">（${ins.slice(1).join('、')} 也有）</span>` : '';
      html += row('標準值', `<span class="rc-ok">✓ ${ins[0]}</span>` + also);
      const i = order.indexOf(ins[0]);
      if (i > 0) html += nearRow('cap', order[i - 1], r.m, r.e);
    } else html += nearRow('cap', 'E12', r.m, r.e) + nearRow('cap', 'E24', r.m, r.e);
    return html;
  }

  // 色環 / SMD / 色碼 頁面下方的「其他表示法」
  function renderEquiv(r) {
    const el = $('.rc-equiv', bodyEl);
    if (!el) return;
    if (r.state !== 'ok') {
      el.innerHTML = '';
      return;
    }
    let html = '<span class="lab">也就是</span>';
    if (kind === 'res' && st.res.mode === 'band') {
      const smd = RC.resToSmd(r.m, r.e);
      const chips = [];
      if (smd.s3) chips.push(codeChip('SMD', smd.s3, { to: 'smd', code: smd.s3 }));
      if (smd.s4) chips.push(codeChip('SMD', smd.s4, { to: 'smd', code: smd.s4 }));
      if (smd.eia) chips.push(codeChip('EIA-96', smd.eia, { to: 'smd', code: smd.eia }));
      html += chips.join('') || '<span class="rc-na">無 SMD 代碼</span>';
    } else if (kind === 'res') {
      const b4 = r.m ? RC.resToBands(r.m, r.e, 2) : null;
      const b5 = r.m ? RC.resToBands(r.m, r.e, 3) : null;
      if (b4) html += `<button class="rc-code strip" ${jump({ to: 'resband', n: 4, bands: b4.concat('gold') })}>${strip(b4.concat('gold'))}</button>`;
      if (b5) html += `<button class="rc-code strip" ${jump({ to: 'resband', n: 5, bands: b5.concat('brown') })}>${strip(b5.concat('brown'))}</button>`;
      if (!b4 && !b5) html += '<span class="rc-na">' + (r.m ? '無法用色環表示' : '單一黑環') + '</span>';
    } else {
      const c = RC.capToCode(r.m, r.e);
      const cb = RC.capBandsDecode(st.cap.bands);
      if (c.code) {
        const letter = cb.tol && cb.tol.pct !== undefined ? PCT_LETTER[cb.tol.pct] || '' : cb.tol && cb.tol.plus ? 'Z' : '';
        const vc = cb.volt ? VOLT_CODE[cb.volt] || '' : '';
        html += codeChip('代碼', vc + c.code + letter, { to: 'capcode', code: c.code, tol: letter, volt: vc });
      } else html += '<span class="rc-na">無 3 碼代碼</span>';
    }
    el.innerHTML = html;
  }

  /* ---------- 動作 ---------- */
  function doJump(a) {
    if (!a) return;
    if (a.to === 'rev') {
      const rv = RC.resReverse(curBands('res'));
      if (rv) st.res.bands[st.res.n] = rv.bands;
    } else if (a.to === 'smd') {
      st.res.mode = 'smd';
      st.res.smd = a.code;
    } else if (a.to === 'resband') {
      st.res.mode = 'band';
      st.res.n = a.n;
      st.res.bands[a.n] = a.bands.slice();
      st.res.sel = 0;
    } else if (a.to === 'capcode') {
      st.cap.mode = 'code';
      st.cap.code = a.code;
      if (a.tol !== undefined) st.cap.tol = a.tol;
      if (a.volt !== undefined) st.cap.volt = a.volt;
    } else if (a.to === 'capband') {
      st.cap.mode = 'band';
      st.cap.bands = a.bands.concat(st.cap.bands.slice(3));
      if (!RC.capBandsDecode(st.cap.bands).ok) st.cap.bands = a.bands.concat(RC.C_DEFAULT.slice(3));
      st.cap.sel = 3;
    } else if (a.to === 'val') {
      setVal(kind, a.m, a.e);
    }
    render();
  }

  function press(k) {
    const s = st[kind];
    if (s.mode === 'val') {
      const v = s.val;
      const digits = v.s.replace(/\D/g, '').length;
      if (k === 'ac') v.s = '';
      else if (k === 'del') v.s = v.s.slice(0, -1);
      else if (k === '.') {
        if (!v.s.includes('.') && digits < 7) v.s = (v.s || '0') + '.';
      } else if (/^\d$/.test(k)) {
        if (digits >= 7) return;
        v.s = v.s === '0' ? k : v.s + k;
      } else if (k.startsWith('u:')) v.p = Number(k.slice(2));
      render();
      return;
    }
    const field = kind === 'res' ? 'smd' : 'code';
    const ok = kind === 'res' ? RC.smdKeyOk : RC.capKeyOk;
    let c = s[field];
    if (k === 'ac') c = '';
    else if (k === 'del') c = c.slice(0, -1);
    else if (ok(c, k)) c += k;
    else return;
    s[field] = c;
    render();
  }

  function pickColor(id) {
    const s = st[kind];
    const bands = curBands(kind);
    const role = roles(kind)[s.sel];
    if (bandLabel(kind, role, id) === null) return;
    bands[s.sel] = id;
    if (s.sel < bands.length - 1) s.sel++;
    render();
  }

  function open(k) {
    kind = k;
    homeEl.hidden = true;
    pageEl.hidden = false;
    $('.rc-title', pageEl).textContent = k === 'res' ? '電阻' : '電容';
    segEl.innerHTML = MODES[k].map(([m, t]) => `<button data-mode="${m}" role="tab">${t}</button>`).join('');
    bodyEl.dataset.view = '';
    render();
    if (!inHistory) {
      try {
        history.pushState({ rc: k }, '');
        inHistory = true;
      } catch (e) {}
    }
  }
  function goHome() {
    kind = null;
    pageEl.hidden = true;
    homeEl.hidden = false;
    render();
  }
  function back() {
    if (inHistory) history.back();
    else goHome();
  }
  window.addEventListener('popstate', () => {
    if (inHistory && !(history.state && history.state.rc)) {
      inHistory = false;
      if (kind) goHome();
    }
  });
  if (history.state && history.state.rc) {
    try {
      history.replaceState(null, '');
    } catch (e) {}
  }

  panel.addEventListener('click', (e) => {
    const t = e.target;
    let el;
    if ((el = t.closest('[data-go]'))) return open(el.dataset.go);
    if (t.closest('.rc-back')) return back();
    if ((el = t.closest('[data-j]'))) {
      if (el.dataset.j !== '') doJump(jumps[+el.dataset.j]);
      return;
    }
    if ((el = t.closest('.rc-seg [data-mode]'))) {
      st[kind].mode = el.dataset.mode;
      return render();
    }
    if ((el = t.closest('[data-n]'))) {
      st.res.n = +el.dataset.n;
      return render();
    }
    if ((el = t.closest('[data-band]'))) {
      st[kind].sel = +el.dataset.band;
      return render();
    }
    if ((el = t.closest('.rc-sw'))) {
      if (!el.disabled) pickColor(el.dataset.color);
      return;
    }
    if ((el = t.closest('[data-act="rev"]'))) {
      const rv = RC.resReverse(curBands('res'));
      if (!rv) return toast('反過來讀不是有效的色環');
      st.res.bands[st.res.n] = rv.bands;
      toast('已反向：' + RC.resFmt(rv.m, rv.e) + ' ±' + rv.tol + '%');
      return render();
    }
    if ((el = t.closest('[data-tol]'))) {
      st.cap.tol = st.cap.tol === el.dataset.tol ? '' : el.dataset.tol;
      return render();
    }
    if ((el = t.closest('[data-volt]'))) {
      st.cap.volt = st.cap.volt === el.dataset.volt ? '' : el.dataset.volt;
      return render();
    }
    if ((el = t.closest('.rc-keys .key'))) {
      if (!el.disabled) press(el.dataset.k);
    }
  });

  /* ---------- 長按數值複製 ---------- */
  let hold = null;
  valEl.addEventListener('pointerdown', (e) => {
    hold = { t: performance.now(), x: e.clientX, y: e.clientY };
  });
  valEl.addEventListener('pointermove', (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) hold = null;
  });
  valEl.addEventListener('pointercancel', () => (hold = null));
  valEl.addEventListener('pointerup', () => {
    if (hold && performance.now() - hold.t >= LONG_PRESS_MS) copyVal();
    hold = null;
  });
  valEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (hold && performance.now() - hold.t >= 300) {
      hold = null;
      copyVal();
    }
  });
  function copyVal() {
    const r = compute(kind);
    if (r.m === undefined) return;
    const text = fmt(kind, r.m, r.e).replace(' ', '');
    const done = (ok) => {
      toast(ok ? '已複製 ' + text : '無法複製');
      if (ok) {
        valEl.classList.add('copied');
        setTimeout(() => valEl.classList.remove('copied'), 500);
      }
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => done(true), () => done(legacyCopy(text)));
    else done(legacyCopy(text));
  }
  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {}
    ta.remove();
    return ok;
  }

  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1400);
  }

  /* ---------- 實體鍵盤（電腦上測試用） ---------- */
  document.addEventListener('keydown', (e) => {
    if (panel.hidden || !kind || e.metaKey || e.ctrlKey || e.altKey) return;
    const s = st[kind];
    let k = e.key;
    if (k === 'Backspace') k = 'del';
    else if (k === 'Escape') {
      if (s.mode === 'band') return back();
      k = 'ac';
    }
    if (s.mode === 'band') {
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
        const n = curBands(kind).length;
        s.sel = Math.min(n - 1, Math.max(0, s.sel + (k === 'ArrowLeft' ? -1 : 1)));
        e.preventDefault();
        render();
      } else if (/^\d$/.test(k) && roles(kind)[s.sel] === 'd') {
        pickColor(RC.DIGIT_COLORS[+k]);
      }
      return;
    }
    if (s.mode === 'val') {
      const U = Object.fromEntries(UNITS[kind].map(([p, t]) => [t === 'μ' ? 'u' : t, p]));
      if (k in U) k = 'u:' + U[k];
      else if (kind === 'res' && (k === 'K')) k = 'u:3';
    } else if (kind === 'cap' && /^[a-zA-Z]$/.test(k) && k.toUpperCase() !== 'R') {
      const L = k.toUpperCase();
      if (RC.CAP_TOL_MAP[L]) {
        st.cap.tol = st.cap.tol === L ? '' : L;
        e.preventDefault();
        return render();
      }
      return;
    } else if (/^[a-zA-Z]$/.test(k)) k = k.toUpperCase();
    if (!/^(\d|\.|R|[ZYXSABHCDEF]|del|ac|u:-?\d+)$/.test(k)) return;
    e.preventDefault();
    const btn = $(`.rc-keys .key[data-k="${CSS.escape(k)}"]`, bodyEl);
    if (btn && btn.disabled) return;
    if (btn) {
      btn.classList.add('kbd');
      setTimeout(() => btn.classList.remove('kbd'), 110);
    }
    press(k);
  });

  document.addEventListener('tabchange', (e) => {
    if (e.detail === 'rc') requestAnimationFrame(() => (kind ? fitVal() : render()));
  });
  window.addEventListener('resize', () => kind && requestAnimationFrame(fitVal));

  render();
  window.__rc = { get st() { return st; }, get kind() { return kind; }, open, goHome, render, compute };
})();
