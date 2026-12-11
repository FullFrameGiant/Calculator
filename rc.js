/* rc.js — 電阻 / 電容 計算核心（不碰 DOM，Node 可測）
 *
 * 數值一律用「整數 m × 10^e」表示，避免浮點誤差：
 *   電阻：單位 Ω      例 4.7 kΩ  → { m: 47, e: 2 }
 *   電容：單位 pF     例 100 nF  → { m: 1,  e: 5 }
 *
 * 色碼依 IEC 60062:2016；電容耐壓字碼依 EIA；薄膜電容耐壓色依常見 polyester（Type L）表。
 */
(function (root) {
  'use strict';

  /* ---------- 顏色 ---------- */
  const COLORS = [
    { id: 'black', zh: '黑', hex: '#1f2026', fg: '#fff' },
    { id: 'brown', zh: '棕', hex: '#8b5a2b', fg: '#fff' },
    { id: 'red', zh: '紅', hex: '#e53935', fg: '#fff' },
    { id: 'orange', zh: '橙', hex: '#fb8c00', fg: '#fff' },
    { id: 'yellow', zh: '黃', hex: '#fdd835', fg: '#2b3a55' },
    { id: 'green', zh: '綠', hex: '#43a047', fg: '#fff' },
    { id: 'blue', zh: '藍', hex: '#1e88e5', fg: '#fff' },
    { id: 'violet', zh: '紫', hex: '#8e24aa', fg: '#fff' },
    { id: 'grey', zh: '灰', hex: '#9aa0a6', fg: '#fff' },
    { id: 'white', zh: '白', hex: '#ffffff', fg: '#2b3a55' },
    { id: 'gold', zh: '金', hex: '#d4a72c', fg: '#2b3a55' },
    { id: 'silver', zh: '銀', hex: '#c3c8cf', fg: '#2b3a55' },
    { id: 'none', zh: '無', hex: null, fg: '#2b3a55' },
  ];
  const COLOR = {};
  COLORS.forEach((c) => (COLOR[c.id] = c));
  const DIGIT_COLORS = COLORS.slice(0, 10).map((c) => c.id);

  /* ---------- 數字工具 ---------- */
  function norm(m, e) {
    if (!m) return { m: 0, e: 0 };
    while (m % 10 === 0) {
      m /= 10;
      e++;
    }
    return { m, e };
  }
  function sig(m) {
    return m ? String(m).length : 1;
  }
  // 改寫成剛好 n 位有效數字（位數超過 n 就回 null）
  function toSig(m, e, n) {
    if (!m) return null;
    const x = norm(m, e);
    const s = sig(x.m);
    if (s > n) return null;
    return { m: x.m * Math.pow(10, n - s), e: x.e - (n - s) };
  }
  function toNum(m, e) {
    return e >= 0 ? m * Math.pow(10, e) : m / Math.pow(10, -e);
  }
  // 整數字串 d × 10^k → 十進位字串
  function shiftDec(d, k) {
    if (k >= 0) return d === '0' ? '0' : d + '0'.repeat(k);
    const pos = d.length + k;
    if (pos > 0) return d.slice(0, pos) + '.' + d.slice(pos);
    return '0.' + '0'.repeat(-pos) + d;
  }
  function groupInt(s) {
    const [i, f] = s.split('.');
    const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return f ? g + '.' + f : g;
  }
  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  const PFX = { '-15': 'f', '-12': 'p', '-9': 'n', '-6': 'μ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };

  // 精確 SI 格式：(m, e) 的單位指數 base（電阻 0；電容用 pF → -12）
  function fmtSI(m, e, unit, lo, hi) {
    if (!m) return '0 ' + unit;
    const x = norm(m, e);
    const d = String(x.m);
    const L = d.length - 1 + x.e;
    let P = Math.floor(L / 3) * 3;
    P = Math.min(hi, Math.max(lo, P));
    return shiftDec(d, x.e - P) + ' ' + PFX[P] + unit;
  }
  // 浮點 SI 格式（誤差範圍用）
  function fmtFloat(v, unit, lo, hi) {
    if (!v) return '0 ' + unit;
    let P = Math.floor(Math.floor(Math.log10(Math.abs(v)) + 1e-9) / 3) * 3;
    P = Math.min(hi, Math.max(lo, P));
    let s = Number((v / Math.pow(10, P)).toPrecision(6));
    if (Math.abs(s) >= 1000 && P < hi) {
      P += 3;
      s = Number((v / Math.pow(10, P)).toPrecision(6));
    }
    return String(s) + ' ' + PFX[P] + unit;
  }

  const resFmt = (m, e) => fmtSI(m, e, 'Ω', -3, 9);
  const capFmt = (m, e) => fmtSI(m, e - 12, 'F', -12, 0);
  const resFmtF = (v) => fmtFloat(v, 'Ω', -3, 9);
  const capFmtF = (pf) => fmtFloat(pf * 1e-12, 'F', -12, 0);

  // 固定單位的完整數字（換算用）：pF → shift 0、nF → -3、μF → -6
  function fixed(m, e, shift) {
    if (!m) return '0';
    const x = norm(m, e);
    return groupInt(shiftDec(String(x.m), x.e + shift));
  }

  /* ---------- 使用者輸入的數值 ---------- */
  // s：'4.7'、'.47'、'100'；pexp：單位前綴的 10 次方
  function parseValue(s, pexp) {
    if (!s || !/\d/.test(s)) return null;
    const parts = s.split('.');
    const fp = parts[1] || '';
    const digits = (parts[0] + fp).replace(/^0+/, '') || '0';
    if (digits.length > 12) return null;
    return norm(Number(digits), pexp - fp.length);
  }

  /* ---------- E 系列 ---------- */
  const E6 = [10, 15, 22, 33, 47, 68];
  const E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
  const E24 = [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91];
  const E96 = [
    100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165,
    169, 174, 178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280,
    287, 294, 301, 309, 316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475,
    487, 499, 511, 523, 536, 549, 562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806,
    825, 845, 866, 887, 909, 931, 953, 976,
  ];
  const E48 = E96.filter((_, i) => i % 2 === 0);
  const SERIES = {
    E6: E6.map((x) => x * 10),
    E12: E12.map((x) => x * 10),
    E24: E24.map((x) => x * 10),
    E48,
    E96,
  };
  const SERIES_ORDER = ['E6', 'E12', 'E24', 'E48', 'E96'];

  // 這個值屬於哪些 E 系列
  function eSeriesOf(m, e) {
    const x = toSig(m, e, 3);
    if (!x) return [];
    return SERIES_ORDER.filter((n) => SERIES[n].includes(x.m));
  }

  // 在某個 E 系列中最接近的上下兩個值
  function nearest(name, m, e) {
    const list = SERIES[name];
    const x = norm(m, e);
    if (!x.m) return null;
    const d = String(x.m);
    const L = d.length - 1 + x.e; // 最高位的 10 次方
    const base = L - 2; // 三位數 mantissa 的指數
    const mant = toNum(x.m, x.e - base); // 100 ≤ mant < 1000
    let lo = null;
    let hi = null;
    for (const v of list) {
      if (v <= mant + 1e-9) lo = v;
      if (v >= mant - 1e-9 && hi === null) hi = v;
    }
    const loV = norm(lo, base);
    const hiV = hi === null ? norm(100, base + 1) : norm(hi, base);
    const exact = lo !== null && Math.abs(lo - mant) < 1e-9;
    // 哪一個比較近（用比例）
    const v = toNum(x.m, x.e);
    const dl = v / toNum(loV.m, loV.e);
    const dh = toNum(hiV.m, hiV.e) / v;
    return { lo: loV, hi: hiV, exact, closest: exact ? loV : dl <= dh ? loV : hiV };
  }

  /* =====================================================
     電阻
     ===================================================== */
  const R_DIGIT = {};
  DIGIT_COLORS.forEach((c, i) => (R_DIGIT[c] = i));
  const R_MULT = Object.assign({}, R_DIGIT, { gold: -1, silver: -2 });
  const R_TOL = {
    brown: 1, red: 2, orange: 0.05, yellow: 0.02, green: 0.5, blue: 0.25, violet: 0.1, grey: 0.01,
    gold: 5, silver: 10, none: 20,
  };
  const TOL_LETTER = { 1: 'F', 2: 'G', 0.05: 'W', 0.02: 'P', 0.5: 'D', 0.25: 'C', 0.1: 'B', 0.01: 'L', 5: 'J', 10: 'K', 20: 'M' };
  const R_TCR = { black: 250, brown: 100, red: 50, orange: 15, yellow: 25, green: 20, blue: 10, violet: 5, grey: 1 };
  const R_ROLES = { 4: ['d', 'd', 'm', 't'], 5: ['d', 'd', 'd', 'm', 't'], 6: ['d', 'd', 'd', 'm', 't', 'c'] };
  const R_DEFAULT = {
    4: ['brown', 'black', 'red', 'gold'],
    5: ['brown', 'black', 'black', 'brown', 'brown'],
    6: ['brown', 'black', 'black', 'brown', 'brown', 'brown'],
  };

  const MULT_TXT = { '-3': '×0.001', '-2': '×0.01', '-1': '×0.1', 0: '×1', 1: '×10', 2: '×100', 3: '×1k', 4: '×10k', 5: '×100k', 6: '×1M', 7: '×10M', 8: '×100M', 9: '×1G' };
  const pctTxt = (p) => '±' + p + '%';

  // 某個角色可用的顏色與標籤
  function resRoleMap(role) {
    if (role === 'd') return R_DIGIT;
    if (role === 'm') return R_MULT;
    if (role === 't') return R_TOL;
    return R_TCR;
  }
  // 「無」誤差環只出現在 4 環（其實就是 3 環電阻）
  function resBandLabel(role, color, n) {
    const map = resRoleMap(role);
    if (!(color in map)) return null;
    if (color === 'none' && n && n !== 4) return null;
    const v = map[color];
    if (role === 'd') return String(v);
    if (role === 'm') return MULT_TXT[v];
    if (role === 't') return pctTxt(v);
    return v + 'ppm';
  }

  function resDecode(bands) {
    const roles = R_ROLES[bands.length];
    if (!roles) return { ok: false, err: '色環數不對' };
    let digits = '';
    let e = 0;
    let tol = null;
    let tcr = null;
    for (let i = 0; i < roles.length; i++) {
      const r = roles[i];
      const c = bands[i];
      const map = resRoleMap(r);
      if (!(c in map) || (c === 'none' && roles.length !== 4))
        return { ok: false, err: `第 ${i + 1} 環不能是${COLOR[c] ? COLOR[c].zh : c}色`, at: i };
      if (r === 'd') digits += map[c];
      else if (r === 'm') e = map[c];
      else if (r === 't') tol = map[c];
      else tcr = map[c];
    }
    const x = norm(Number(digits), e);
    return { ok: true, m: x.m, e: x.e, tol, tolLetter: TOL_LETTER[tol], tcr };
  }

  // 反過來讀是否也成立
  function resReverse(bands) {
    if (bands.includes('none')) return null;
    const rev = bands.slice().reverse();
    const r = resDecode(rev);
    return r.ok ? Object.assign(r, { bands: rev }) : null;
  }

  // 值 → 色環（不含誤差環）
  function resToBands(m, e, n) {
    if (!m) return null;
    const x = toSig(m, e, n);
    if (!x || x.e < -2 || x.e > 9) return null;
    const ds = String(x.m).split('').map((d) => DIGIT_COLORS[+d]);
    const mult = x.e === -1 ? 'gold' : x.e === -2 ? 'silver' : DIGIT_COLORS[x.e];
    return ds.concat([mult]);
  }

  /* ---------- SMD 電阻代碼 ---------- */
  const EIA_MULT = { Z: -3, Y: -2, R: -2, X: -1, S: -1, A: 0, B: 1, H: 1, C: 2, D: 3, E: 4, F: 5 };
  const EIA_LETTER = { '-3': 'Z', '-2': 'Y', '-1': 'X', 0: 'A', 1: 'B', 2: 'C', 3: 'D', 4: 'E', 5: 'F' };

  function eia96(code2, letter) {
    const idx = Number(code2);
    if (!(idx >= 1 && idx <= 96) || !(letter in EIA_MULT)) return null;
    const x = norm(E96[idx - 1], EIA_MULT[letter]);
    return x;
  }

  function smdDecode(raw) {
    const code = String(raw || '').toUpperCase();
    if (!code) return { empty: true };
    if (/^0+$/.test(code)) return { ok: true, m: 0, e: 0, kind: 'jumper', label: '0 Ω 跳線' };
    // EIA-96：兩位數 + 倍率字母
    let mm = code.match(/^(\d\d)([ZYXSABHCDEF])$/);
    if (mm) {
      const x = eia96(mm[1], mm[2]);
      if (!x) return { ok: false, err: 'EIA-96 代碼只有 01～96' };
      return { ok: true, m: x.m, e: x.e, kind: 'eia', label: 'EIA-96', tol: 1 };
    }
    // R 當小數點
    if (/^\d*R\d*$/.test(code)) {
      const [a, b] = code.split('R');
      if (code.length < 2 || (!a && !b)) return { partial: true, hint: '繼續輸入數字' };
      if (code.length === 2 && (!a || !b)) return { partial: true, hint: '繼續輸入數字' };
      const digits = (a + b).replace(/^0+/, '') || '0';
      const x = norm(Number(digits), -b.length);
      const res = { ok: true, m: x.m, e: x.e, kind: 'r', label: 'R＝小數點', tol: code.length >= 4 ? 1 : 5 };
      if (!x.m) return { ok: true, m: 0, e: 0, kind: 'jumper', label: '0 Ω 跳線' };
      // 「兩位數＋R」也可能是 EIA-96（R＝×0.01）
      mm = code.match(/^(\d\d)R$/);
      if (mm) {
        const alt = eia96(mm[1], 'R');
        if (alt) res.alt = { m: alt.m, e: alt.e, label: 'EIA-96' };
      }
      return res;
    }
    if (/^\d{3}$/.test(code)) {
      const x = norm(Number(code.slice(0, 2)), Number(code[2]));
      return { ok: true, m: x.m, e: x.e, kind: '3', label: '3 碼', tol: 5 };
    }
    if (/^\d{4}$/.test(code)) {
      const x = norm(Number(code.slice(0, 3)), Number(code[3]));
      return { ok: true, m: x.m, e: x.e, kind: '4', label: '4 碼', tol: 1 };
    }
    if (/^\d{1,2}$/.test(code)) return { partial: true, hint: '3 碼、4 碼，或兩位數＋EIA-96 字母' };
    return { ok: false, err: '看不懂這個代碼' };
  }

  // SMD 鍵盤：這個鍵現在能不能按
  function smdKeyOk(code, key) {
    code = String(code || '').toUpperCase();
    const hasR = code.includes('R');
    const hasL = /[ZYXSABHCDEF]/.test(code);
    if (key === 'del') return code.length > 0;
    if (key === 'ac') return code.length > 0;
    if (hasL) return false;
    if (/^\d$/.test(key)) return code.length < 4;
    if (key === 'R') return !hasR && code.length < 4;
    if (key in EIA_MULT) return /^\d\d$/.test(code);
    return false;
  }

  // 值 → 各種 SMD 標示
  function resToSmd(m, e) {
    const out = { s3: null, s4: null, eia: null };
    if (!m) {
      out.s3 = '000';
      out.s4 = '0000';
      return out;
    }
    const a = toSig(m, e, 2);
    if (a) {
      const d = String(a.m);
      if (a.e >= 0 && a.e <= 9) out.s3 = d + a.e;
      else if (a.e === -1) out.s3 = d[0] + 'R' + d[1];
      else if (a.e === -2) out.s3 = 'R' + d;
    }
    const b = toSig(m, e, 3);
    if (b) {
      const d = String(b.m);
      if (b.e >= 0 && b.e <= 9) out.s4 = d + b.e;
      else if (b.e === -1) out.s4 = d.slice(0, 2) + 'R' + d[2];
      else if (b.e === -2) out.s4 = d[0] + 'R' + d.slice(1);
      else if (b.e === -3) out.s4 = 'R' + d;
      const i = E96.indexOf(b.m);
      if (i >= 0 && b.e >= -3 && b.e <= 5) out.eia = pad2(i + 1) + EIA_LETTER[b.e];
    }
    return out;
  }

  /* =====================================================
     電容
     ===================================================== */
  // 代碼後面的誤差字母（≤10 pF 時 F、G 代表 ±1 pF、±2 pF）
  const CAP_TOL = [
    { c: 'B', abs: 0.1 },
    { c: 'C', abs: 0.25 },
    { c: 'D', abs: 0.5 },
    { c: 'F', pct: 1, smallAbs: 1 },
    { c: 'G', pct: 2, smallAbs: 2 },
    { c: 'J', pct: 5 },
    { c: 'K', pct: 10 },
    { c: 'M', pct: 20 },
    { c: 'Z', plus: 80, minus: 20 },
  ];
  const CAP_TOL_MAP = {};
  CAP_TOL.forEach((t) => (CAP_TOL_MAP[t.c] = t));

  // 前兩碼耐壓字碼（EIA，DC）
  const CAP_VOLT = [
    ['0G', 4], ['0J', 6.3], ['1A', 10], ['1C', 16], ['1E', 25], ['1V', 35], ['1H', 50], ['1J', 63], ['1K', 80],
    ['2A', 100], ['2C', 160], ['2D', 200], ['2E', 250], ['2F', 315], ['2V', 350], ['2G', 400], ['2W', 450],
    ['2H', 500], ['2J', 630], ['2K', 800], ['3A', 1000],
  ];
  const CAP_VOLT_MAP = {};
  CAP_VOLT.forEach(([c, v]) => (CAP_VOLT_MAP[c] = v));

  function voltTxt(v) {
    return v >= 1000 ? v / 1000 + ' kV' : v + ' V';
  }

  // 誤差物件：{ pct } / { abs (pF) } / { plus, minus (%) }
  function capTolOf(letter, pf) {
    const t = CAP_TOL_MAP[letter];
    if (!t) return null;
    if (t.abs !== undefined) return { abs: t.abs };
    if (t.plus !== undefined) return { plus: t.plus, minus: t.minus };
    if (t.smallAbs !== undefined && pf !== undefined && pf < 10) return { abs: t.smallAbs };
    return { pct: t.pct };
  }
  function tolText(t) {
    if (!t) return '';
    if (t.abs !== undefined) return '±' + t.abs + ' pF';
    if (t.plus !== undefined) return '+' + t.plus + '% / −' + t.minus + '%';
    return '±' + t.pct + '%';
  }
  // 誤差範圍（pF）
  function tolRange(pf, t) {
    if (!t) return null;
    if (t.abs !== undefined) return [Math.max(0, pf - t.abs), pf + t.abs];
    if (t.plus !== undefined) return [pf * (1 - t.minus / 100), pf * (1 + t.plus / 100)];
    return [pf * (1 - t.pct / 100), pf * (1 + t.pct / 100)];
  }

  // 電容代碼（不含誤差字母）：104、4R7、47、.1、0.047
  function capCodeDecode(raw) {
    const code = String(raw || '').toUpperCase();
    if (!code) return { empty: true };
    if (code.includes('.')) {
      if (!/^\d*\.\d*$/.test(code)) return { ok: false, err: '看不懂這個代碼' };
      if (!/\d/.test(code.split('.')[1] || '') && !/\d/.test(code.split('.')[0])) return { partial: true, hint: '繼續輸入數字' };
      const x = parseValue(code, 6); // μF → pF
      if (!x || !x.m) return { partial: true, hint: '繼續輸入數字' };
      return { ok: true, m: x.m, e: x.e, kind: 'uf', label: '有小數點＝μF' };
    }
    if (code.includes('R')) {
      if (!/^\d*R\d*$/.test(code)) return { ok: false, err: '看不懂這個代碼' };
      const [a, b] = code.split('R');
      if (!a || !b) return { partial: true, hint: '繼續輸入數字' };
      const x = norm(Number((a + b).replace(/^0+/, '') || '0'), -b.length);
      if (!x.m) return { ok: false, err: '0 pF？' };
      return { ok: true, m: x.m, e: x.e, kind: 'r', label: 'R＝小數點（pF）' };
    }
    if (/^\d{1,2}$/.test(code)) {
      const x = norm(Number(code), 0);
      if (!x.m) return { partial: true, hint: '繼續輸入數字' };
      return { ok: true, m: x.m, e: x.e, kind: 'pf', label: '直接標 pF' };
    }
    if (/^\d{3}$/.test(code)) {
      const k = Number(code[2]);
      if (k === 7) return { ok: false, err: '第 3 碼不會是 7' };
      const exp = k <= 6 ? k : k === 8 ? -2 : -1;
      const x = norm(Number(code.slice(0, 2)), exp);
      if (!x.m) return { ok: false, err: '0 pF？' };
      const how = k <= 6 ? `${code.slice(0, 2)} × 10${sup(k)} pF` : `${code.slice(0, 2)} × ${k === 8 ? '0.01' : '0.1'} pF`;
      return { ok: true, m: x.m, e: x.e, kind: '3', label: how };
    }
    return { ok: false, err: '看不懂這個代碼' };
  }
  function sup(n) {
    return String(n)
      .split('')
      .map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c])
      .join('');
  }

  function capKeyOk(code, key) {
    code = String(code || '').toUpperCase();
    const hasDot = code.includes('.');
    const hasR = code.includes('R');
    if (key === 'del' || key === 'ac') return code.length > 0;
    if (/^\d$/.test(key)) {
      if (hasDot) return code.length < 6;
      if (hasR) return code.length < 4;
      return code.length < 3;
    }
    if (key === 'R') return !hasR && !hasDot && code.length < 3;
    if (key === '.') return !hasR && !hasDot && code.length < 3;
    return false;
  }

  /* ---------- 薄膜電容色碼（由上往下：第1位、第2位、倍率 pF、誤差、耐壓） ---------- */
  const C_MULT = {
    black: 0, brown: 1, red: 2, orange: 3, yellow: 4, green: 5, blue: 6, grey: -2, white: -1, gold: -1, silver: -2,
  };
  const C_TOL = {
    black: { pct: 20 }, brown: { pct: 1 }, red: { pct: 2 }, orange: { pct: 3 }, yellow: { pct: 4 },
    green: { pct: 5 }, grey: { plus: 80, minus: 20 }, white: { pct: 10 }, gold: { pct: 5 }, silver: { pct: 10 },
  };
  const C_TOL_SMALL = { black: { abs: 2 }, brown: { abs: 0.1 }, red: { abs: 0.25 }, green: { abs: 0.5 }, white: { abs: 1 } };
  const C_VOLT = { brown: 100, red: 250, yellow: 400, blue: 630, none: null };
  const C_ROLES = ['d', 'd', 'm', 't', 'v'];
  const C_DEFAULT = ['brown', 'black', 'yellow', 'white', 'red'];

  function capRoleMap(role) {
    if (role === 'd') return R_DIGIT;
    if (role === 'm') return C_MULT;
    if (role === 't') return C_TOL;
    return C_VOLT;
  }
  function capBandLabel(role, color) {
    const map = capRoleMap(role);
    if (!(color in map)) return null;
    const v = map[color];
    if (role === 'd') return String(v);
    if (role === 'm') return MULT_TXT[v];
    if (role === 't') return tolText(v).replace(' / ', '/');
    return v === null ? '—' : voltTxt(v);
  }

  function capBandsDecode(bands) {
    let digits = '';
    let e = 0;
    let tcol = null;
    let volt = null;
    for (let i = 0; i < C_ROLES.length; i++) {
      const r = C_ROLES[i];
      const c = bands[i];
      const map = capRoleMap(r);
      if (!(c in map)) return { ok: false, err: `第 ${i + 1} 條不能是${COLOR[c] ? COLOR[c].zh : c}色`, at: i };
      if (r === 'd') digits += map[c];
      else if (r === 'm') e = map[c];
      else if (r === 't') tcol = c;
      else volt = map[c];
    }
    const x = norm(Number(digits), e);
    if (!x.m) return { ok: false, err: '0 pF？' };
    const pf = toNum(x.m, x.e);
    const tol = pf < 10 && C_TOL_SMALL[tcol] ? C_TOL_SMALL[tcol] : C_TOL[tcol];
    return { ok: true, m: x.m, e: x.e, tol, volt };
  }

  function capToBands(m, e) {
    const x = toSig(m, e, 2);
    if (!x) return null;
    let mult = null;
    if (x.e >= 0 && x.e <= 6) mult = DIGIT_COLORS[x.e];
    else if (x.e === -1) mult = 'white';
    else if (x.e === -2) mult = 'grey';
    if (!mult) return null;
    return String(x.m)
      .split('')
      .map((d) => DIGIT_COLORS[+d])
      .concat([mult]);
  }

  // 值（pF）→ 代碼
  function capToCode(m, e) {
    const out = { code: null, alts: [] };
    const x = toSig(m, e, 2);
    const pf = toNum(m, e);
    if (x) {
      const d = String(x.m);
      if (x.e >= 0 && x.e <= 6) out.code = d + x.e;
      else if (x.e === -1) out.code = d + '9';
      else if (x.e === -2) out.code = d + '8';
    }
    const n = norm(m, e);
    if (pf < 10 && x && x.e === -1) out.alts.push(String(x.m)[0] + 'R' + String(x.m)[1]);
    if (pf >= 1 && pf < 100 && n.e >= 0 && sig(n.m) + n.e <= 2) out.alts.push(String(toNum(n.m, n.e)));
    if (pf >= 1000 && pf < 1e8) {
      const uf = shiftDec(String(n.m), n.e - 6);
      if (uf.length <= 6) out.alts.push(uf.startsWith('0.') ? uf.slice(1) : uf);
    }
    return out;
  }

  const api = {
    COLORS, COLOR, DIGIT_COLORS,
    norm, toSig, toNum, sig, shiftDec, groupInt, fixed, parseValue,
    fmtSI, fmtFloat, resFmt, capFmt, resFmtF, capFmtF,
    SERIES, SERIES_ORDER, E96, eSeriesOf, nearest,
    R_ROLES, R_DEFAULT, R_TOL, R_TCR, TOL_LETTER, resBandLabel, resDecode, resReverse, resToBands,
    EIA_MULT, smdDecode, smdKeyOk, resToSmd,
    CAP_TOL, CAP_TOL_MAP, CAP_VOLT, CAP_VOLT_MAP, voltTxt, capTolOf, tolText, tolRange,
    capCodeDecode, capKeyOk, C_ROLES, C_DEFAULT, C_VOLT, capBandLabel, capBandsDecode, capToBands, capToCode,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RC = api;
})(typeof window !== 'undefined' ? window : globalThis);
