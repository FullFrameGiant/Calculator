/*
 * sci.js — Cal. 分頁的計算核心（不碰 DOM，可在 Node 測試）
 *
 * 輸入模型：每按一個鍵就加一個 token（例如 '7'、'.'、'sin'、'si_k'、'par'），
 * del 一次刪一個 token。按 = 時把 token 轉成數字與符號，再用遞迴下降解析計算。
 *
 * 優先順序（高 → 低）
 *   1. 後置：x² x³ 1/x x! 和 SI 字首（f p n μ m k M G）
 *   2. xʸ、ʸ√x（右結合）
 *   3. 負號（−、±）
 *   4. ∥ 並聯：a∥b = ab/(a+b)
 *   5. × ÷，以及省略乘號（2π、3(4+5)、2sin(30)）
 *   6. + −
 * 少打的右括號在計算時自動補上。
 */
(function (root) {
  'use strict';

  /* ---------- token 定義 ---------- */
  // t: digit | exp | neg | bin | post | fn | const | open | close
  const T = {};
  '0123456789'.split('').forEach((d) => (T[d] = { t: 'digit', d }));
  T['.'] = { t: 'digit', d: '.' };
  T.E = { t: 'exp', d: 'E' };
  T.neg = { t: 'neg', d: '−' };

  T['+'] = { t: 'bin', d: '+' };
  T['-'] = { t: 'bin', d: '−' };
  T['*'] = { t: 'bin', d: '×' };
  T['/'] = { t: 'bin', d: '÷' };
  T['^'] = { t: 'bin', d: '^' };
  T.root = { t: 'bin', d: 'ˣ√' };
  T.par = { t: 'bin', d: '\u2009‖\u2009' };

  T.sq = { t: 'post', d: '²' };
  T.cube = { t: 'post', d: '³' };
  T.inv = { t: 'post', d: '⁻¹' };
  T.fact = { t: 'post', d: '!' };

  const SI = { f: -15, p: -12, n: -9, u: -6, m: -3, k: 3, M: 6, G: 9 };
  const SI_GLYPH = { f: 'f', p: 'p', n: 'n', u: 'μ', m: 'm', k: 'k', M: 'M', G: 'G' };
  Object.keys(SI).forEach((s) => (T['si_' + s] = { t: 'post', d: SI_GLYPH[s], si: SI[s] }));

  const FN = {
    sin: 'sin(', cos: 'cos(', tan: 'tan(',
    asin: 'sin⁻¹(', acos: 'cos⁻¹(', atan: 'tan⁻¹(',
    log: 'log(', ln: 'ln(', log2: 'log₂(',
    pow10: '10^(', powe: 'e^(', pow2: '2^(',
    sqrt: '√(', cbrt: '∛(',
    db: 'dB(', idb: 'dB⁻¹(',
  };
  Object.keys(FN).forEach((f) => (T[f] = { t: 'fn', d: FN[f] }));

  T.pi = { t: 'const', d: 'π' };
  T.e = { t: 'const', d: 'e' };
  T.ans = { t: 'const', d: 'Ans' };
  T['('] = { t: 'open', d: '(' };
  T[')'] = { t: 'close', d: ')' };

  const MAX_TOKENS = 120;
  const info = (id) => T[id] || { t: '?' };
  const opens = (id) => info(id).t === 'open' || info(id).t === 'fn';

  /* ---------- 狀態 ---------- */

  function createState() {
    return { tokens: [], ans: 0, angle: 'deg', fmt: 'eng', done: false, result: null };
  }

  /* ---------- 輸入輔助 ---------- */

  // tokens[k] 是不是數字字面值的一部分（含 E 後面的正負號）
  function isNumChar(tokens, k) {
    const id = tokens[k];
    const t = info(id).t;
    if (t === 'digit' || t === 'exp') return true;
    return (id === '-' || id === '+' || id === 'neg') && tokens[k - 1] === 'E';
  }

  function numberStart(tokens, k) {
    let s = k;
    while (s - 1 >= 0 && isNumChar(tokens, s - 1)) s--;
    return s;
  }

  /** 結尾在 k 的運算元從哪裡開始；沒有就回傳 -1 */
  function operandStart(tokens, k) {
    if (k < 0) return -1;
    const id = tokens[k];
    const t = info(id).t;
    if (t === 'post') return operandStart(tokens, k - 1);
    if (t === 'const') return k;
    if (t === 'close') {
      let depth = 0;
      for (let m = k; m >= 0; m--) {
        if (info(tokens[m]).t === 'close') depth++;
        else if (opens(tokens[m]) && --depth === 0) return m;
      }
      return -1;
    }
    if (isNumChar(tokens, k)) return numberStart(tokens, k);
    return -1;
  }

  function openCount(tokens) {
    let n = 0;
    for (const id of tokens) {
      if (opens(id)) n++;
      else if (info(id).t === 'close') n--;
    }
    return n;
  }

  // 最後一個 token 後面能不能接運算子 / 後置（也就是運算元已經結束）
  function endsOperand(tokens) {
    const last = tokens[tokens.length - 1];
    if (last === undefined) return false;
    const t = info(last).t;
    if (t === 'exp') return false;
    if (isNumChar(tokens, tokens.length - 1)) {
      // "2E-" 這種還沒打完
      return t === 'digit';
    }
    return t === 'post' || t === 'const' || t === 'close';
  }

  function append(s, id) {
    const toks = s.tokens;
    const def = info(id);
    if (def.t === '?') return 'ignored';
    if (toks.length >= MAX_TOKENS) return 'full';
    const last = toks[toks.length - 1];
    const lt = last === undefined ? null : info(last).t;

    if (def.t === 'bin') {
      if (last === undefined) {
        if (id === '-') toks.push(id);
        else toks.push('ans', id); // 直接按運算子 → 接著 Ans 算
        return 'ok';
      }
      if (last === 'E') {
        if (id === '-' || id === '+') toks.push(id); // 指數正負號
        return 'ok';
      }
      if (lt === 'open' || lt === 'fn') {
        if (id === '-') toks.push(id);
        return 'ok';
      }
      if (lt === 'bin' || lt === 'neg') {
        if (isNumChar(toks, toks.length - 1)) return 'ignored'; // "2E-" 後面不能接運算子
        if (id === '-' && last !== '-' && last !== 'neg') {
          toks.push(id); // 2×−3
          return 'ok';
        }
        while (toks.length && ['bin', 'neg'].includes(info(toks[toks.length - 1]).t)) toks.pop();
        if (!toks.length) {
          if (id === '-') toks.push(id);
          else toks.push('ans', id);
          return 'ok';
        }
        toks.push(id);
        return 'ok';
      }
      if (!endsOperand(toks)) return 'ignored';
      toks.push(id);
      return 'ok';
    }

    if (def.t === 'post') {
      if (last === undefined) {
        toks.push('ans', id);
        return 'ok';
      }
      if (!endsOperand(toks)) return 'ignored';
      if (def.si !== undefined && info(last).si !== undefined) {
        toks[toks.length - 1] = id; // 換 SI 字首
        return 'ok';
      }
      toks.push(id);
      return 'ok';
    }

    if (id === '.' || id === 'E') {
      const k = toks.length - 1;
      if (k >= 0 && isNumChar(toks, k)) {
        const seg = toks.slice(numberStart(toks, k));
        if (seg.includes('E')) return 'ignored';
        if (id === '.' && seg.includes('.')) return 'ignored';
      }
      toks.push(id);
      return 'ok';
    }

    if (def.t === 'close') {
      if (openCount(toks) <= 0 || !endsOperand(toks)) return 'ignored';
      toks.push(id);
      return 'ok';
    }

    if (def.t === 'digit' && (last === '-' || last === '+') && toks[toks.length - 2] === 'E') {
      toks.push(id);
      return 'ok';
    }

    toks.push(id);
    return 'ok';
  }

  /** ± ：切換最後一個運算元的正負號；E 後面則是切換指數的正負號 */
  function toggleNeg(s) {
    const toks = s.tokens;
    const k = toks.length - 1;
    const last = toks[k];
    if (last === 'E') {
      toks.push('neg');
      return 'ok';
    }
    if ((last === 'neg' || last === '-') && toks[k - 1] === 'E') {
      toks.pop();
      return 'ok';
    }
    const start = operandStart(toks, k);
    if (start < 0) {
      if (last === 'neg') toks.pop();
      else if (toks.length < MAX_TOKENS) toks.push('neg');
      return 'ok';
    }
    if (toks[start - 1] === 'neg') toks.splice(start - 1, 1);
    else toks.splice(start, 0, 'neg');
    return 'ok';
  }

  /* ---------- 按鍵 ---------- */

  function press(s, id) {
    if (id === 'ac') return clear(s);
    if (id === 'del') return del(s);
    if (id === '=') return equals(s);

    if (s.done) {
      const t = info(id).t;
      s.done = false;
      s.result = null;
      if (t === 'bin' || t === 'post') s.tokens = ['ans'];
      else if (id === 'neg') s.tokens = ['ans'];
      else if (t === 'close') {
        s.done = true;
        return 'ignored';
      } else s.tokens = [];
    }
    if (id === 'neg') return toggleNeg(s);
    return append(s, id);
  }

  function del(s) {
    if (s.done) {
      s.done = false;
      s.result = null;
    }
    if (!s.tokens.length) return 'ignored';
    s.tokens.pop();
    return 'ok';
  }

  function clear(s) {
    s.tokens = [];
    s.done = false;
    s.result = null;
    return 'ok';
  }

  function equals(s) {
    if (!s.tokens.length) return 'ignored';
    const r = evaluate(s.tokens, s);
    s.result = r;
    s.done = true;
    if (r.ok) s.ans = r.value;
    return r.ok ? 'ok' : 'error';
  }

  function toggleAngle(s) {
    s.angle = s.angle === 'deg' ? 'rad' : 'deg';
    if (s.done && s.result) s.result = evaluate(s.tokens, s);
    return 'ok';
  }

  function cycleFmt(s) {
    s.fmt = s.fmt === 'norm' ? 'eng' : s.fmt === 'eng' ? 'sci' : 'norm';
    return 'ok';
  }

  /* ---------- 計算 ---------- */

  class CalcError extends Error {
    constructor(kind) {
      super(kind);
      this.kind = kind; // 'Syntax' | 'Math'
    }
  }
  const SYNTAX = () => new CalcError('Syntax');
  const MATH = () => new CalcError('Math');

  function scale10(x, p) {
    if (p === 0) return x;
    return p > 0 ? x * Math.pow(10, p) : x / Math.pow(10, -p);
  }

  function lex(tokens) {
    const out = [];
    let i = 0;
    while (i < tokens.length) {
      const id = tokens[i];
      const t = info(id).t;
      if (t === 'digit' || t === 'exp') {
        let mant = '';
        while (i < tokens.length && info(tokens[i]).t === 'digit') mant += tokens[i++];
        let expStr = '';
        if (tokens[i] === 'E') {
          i++;
          let sign = '';
          if (tokens[i] === '-' || tokens[i] === 'neg') {
            sign = '-';
            i++;
          } else if (tokens[i] === '+') i++;
          let digits = '';
          while (i < tokens.length && /^[0-9]$/.test(tokens[i])) digits += tokens[i++];
          if (!digits) throw SYNTAX();
          expStr = 'e' + sign + digits;
          if (mant === '') mant = '1';
        }
        if (mant === '.' || (mant.match(/\./g) || []).length > 1) throw SYNTAX();
        const v = parseFloat(mant + expStr);
        if (!isFinite(v)) throw MATH();
        // SI 字首直接接在數字後面：用字串指數避免浮點誤差（4.7n → 4.7e-9）
        out.push({ k: 'num', v, src: mant + expStr });
        continue;
      }
      if (t === 'bin') out.push({ k: 'bin', id });
      else if (t === 'neg') out.push({ k: 'neg' });
      else if (t === 'post') out.push({ k: 'post', id });
      else if (t === 'fn') out.push({ k: 'fn', id });
      else if (t === 'const') out.push({ k: 'const', id });
      else if (t === 'open') out.push({ k: 'open' });
      else if (t === 'close') out.push({ k: 'close' });
      else throw SYNTAX();
      i++;
    }
    // 自動補右括號
    let depth = 0;
    for (const x of out) {
      if (x.k === 'open' || x.k === 'fn') depth++;
      else if (x.k === 'close' && --depth < 0) throw SYNTAX();
    }
    while (depth-- > 0) out.push({ k: 'close' });
    return out;
  }

  function trig(fnId, x, deg) {
    if (deg) {
      const d = ((x % 360) + 360) % 360;
      if (fnId === 'sin') {
        if (d === 0 || d === 180) return 0;
        if (d === 90) return 1;
        if (d === 270) return -1;
      } else if (fnId === 'cos') {
        if (d === 90 || d === 270) return 0;
        if (d === 0) return 1;
        if (d === 180) return -1;
      } else {
        if (d === 0 || d === 180) return 0;
        if (d === 90 || d === 270) throw MATH();
      }
    }
    const r = deg ? (x * Math.PI) / 180 : x;
    const v = fnId === 'sin' ? Math.sin(r) : fnId === 'cos' ? Math.cos(r) : Math.tan(r);
    return Math.abs(v) < 1e-15 * Math.max(1, Math.abs(r)) ? 0 : v;
  }

  function applyFn(id, x, ctx) {
    const deg = ctx.angle === 'deg';
    const toAng = (r) => (deg ? (r * 180) / Math.PI : r);
    switch (id) {
      case 'sin':
      case 'cos':
      case 'tan':
        return trig(id, x, deg);
      case 'asin':
      case 'acos':
        if (x < -1 || x > 1) throw MATH();
        return toAng(id === 'asin' ? Math.asin(x) : Math.acos(x));
      case 'atan':
        return toAng(Math.atan(x));
      case 'log':
        if (x <= 0) throw MATH();
        return Math.log10(x);
      case 'ln':
        if (x <= 0) throw MATH();
        return Math.log(x);
      case 'log2':
        if (x <= 0) throw MATH();
        return Math.log2(x);
      case 'pow10':
        return Math.pow(10, x);
      case 'powe':
        return Math.exp(x);
      case 'pow2':
        return Math.pow(2, x);
      case 'sqrt':
        if (x < 0) throw MATH();
        return Math.sqrt(x);
      case 'cbrt':
        return Math.cbrt(x);
      case 'db':
        if (x <= 0) throw MATH();
        return 20 * Math.log10(x);
      case 'idb':
        return Math.pow(10, x / 20);
    }
    throw SYNTAX();
  }

  function applyPost(id, x) {
    const def = info(id);
    if (def.si !== undefined) return scale10(x, def.si);
    switch (id) {
      case 'sq':
        return x * x;
      case 'cube':
        return x * x * x;
      case 'inv':
        if (x === 0) throw MATH();
        return 1 / x;
      case 'fact': {
        if (x < 0 || x > 170 || !Number.isInteger(x)) throw MATH();
        let r = 1;
        for (let n = 2; n <= x; n++) r *= n;
        return r;
      }
    }
    throw SYNTAX();
  }

  function power(b, e) {
    const v = Math.pow(b, e);
    if (Number.isNaN(v)) throw MATH();
    return v;
  }

  function nthRoot(n, x) {
    if (n === 0) throw MATH();
    if (x < 0) {
      if (Number.isInteger(n) && Math.abs(n) % 2 === 1) return -Math.pow(-x, 1 / n);
      throw MATH();
    }
    return Math.pow(x, 1 / n);
  }

  function parallel(a, b) {
    if (a === 0 || b === 0) return 0;
    if (a + b === 0) throw MATH();
    return (a * b) / (a + b);
  }

  function parse(lx, ctx) {
    let i = 0;
    const peek = () => lx[i];
    const isBin = (x, ids) => x && x.k === 'bin' && ids.includes(x.id);
    const startsOperand = (x) => x && (x.k === 'num' || x.k === 'const' || x.k === 'open' || x.k === 'fn');

    function add() {
      let v = mul();
      while (isBin(peek(), ['+', '-'])) {
        const op = lx[i++].id;
        const r = mul();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    function mul() {
      let v = par();
      for (;;) {
        const x = peek();
        if (isBin(x, ['*', '/'])) {
          i++;
          const r = par();
          if (x.id === '/') {
            if (r === 0) throw MATH();
            v = v / r;
          } else v = v * r;
        } else if (startsOperand(x)) {
          v = v * par(); // 省略乘號
        } else break;
      }
      return v;
    }
    function par() {
      let v = unary();
      while (isBin(peek(), ['par'])) {
        i++;
        v = parallel(v, unary());
      }
      return v;
    }
    function unary() {
      const x = peek();
      if (x && (x.k === 'neg' || isBin(x, ['-']))) {
        i++;
        return -unary();
      }
      if (isBin(x, ['+'])) {
        i++;
        return unary();
      }
      return pow();
    }
    function pow() {
      const b = postfix();
      const x = peek();
      if (isBin(x, ['^', 'root'])) {
        i++;
        const e = unary(); // 右結合
        return x.id === '^' ? power(b, e) : nthRoot(b, e);
      }
      return b;
    }
    function postfix() {
      let v = primary();
      for (;;) {
        const x = peek();
        if (!x || x.k !== 'post') break;
        i++;
        const def = info(x.id);
        // 數字直接接 SI 字首：用字串組指數，避免 4.7×1e-9 的浮點誤差
        const prev = lx[i - 2];
        if (def.si !== undefined && prev && prev.k === 'num') v = scaleExact(prev.src, def.si);
        else v = applyPost(x.id, v);
      }
      return v;
    }
    function primary() {
      const x = lx[i++];
      if (!x) throw SYNTAX();
      if (x.k === 'num') return x.v;
      if (x.k === 'const') return x.id === 'pi' ? Math.PI : x.id === 'e' ? Math.E : ctx.ans;
      if (x.k === 'open' || x.k === 'fn') {
        const v = add();
        const c = lx[i++];
        if (!c || c.k !== 'close') throw SYNTAX();
        return x.k === 'fn' ? applyFn(x.id, v, ctx) : v;
      }
      throw SYNTAX();
    }

    const v = add();
    if (i !== lx.length) throw SYNTAX();
    return v;
  }

  // "4.7" + n(−9) → 4.7e-9；"1.5e3" + k → 1.5e6
  function scaleExact(src, p) {
    const m = src.match(/^([^e]*)(?:e(-?\d+))?$/);
    const e = (m[2] ? parseInt(m[2], 10) : 0) + p;
    return parseFloat(m[1] + 'e' + e);
  }

  function evaluate(tokens, ctx) {
    try {
      if (!tokens.length) throw SYNTAX();
      const v = parse(lex(tokens), ctx);
      if (!isFinite(v) || Number.isNaN(v)) throw MATH();
      return { ok: true, value: v === 0 ? 0 : v };
    } catch (e) {
      if (e instanceof CalcError) return { ok: false, err: e.kind === 'Math' ? 'Math Error' : 'Syntax Error' };
      throw e;
    }
  }

  /* ---------- 顯示 ---------- */

  const PREFIX_BY_EXP = { '-15': 'f', '-12': 'p', '-9': 'n', '-6': 'μ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };

  function splitExp(x) {
    const [m, e] = x.toExponential(9).split('e');
    return [Number(m), Number(e)];
  }

  const clean = (x) => String(Number(x.toPrecision(10)));

  /**
   * 數字 → { mant, exp, prefix }
   *   norm：一般寫法，太大/太小改用 ×10ⁿ
   *   eng ：工程記號，指數是 3 的倍數並換成 SI 字首（1.5k、470n）
   *   sci ：科學記號 d.ddd×10ⁿ
   */
  function formatNumber(x, fmt) {
    if (x === 0) return { mant: '0', exp: null, prefix: '' };
    const ax = Math.abs(x);
    if (fmt === 'norm') {
      if (Number.isInteger(x) && ax < 1e15) return { mant: String(x), exp: null, prefix: '' };
      if (ax >= 1e-6 && ax < 1e12) return { mant: clean(x), exp: null, prefix: '' };
    }
    const [m, e] = splitExp(x);
    if (fmt === 'eng') {
      const e3 = Math.floor(e / 3) * 3;
      const mant = clean(m * Math.pow(10, e - e3));
      const pre = PREFIX_BY_EXP[e3];
      if (pre !== undefined) return { mant, exp: null, prefix: pre };
      return { mant, exp: e3, prefix: '' };
    }
    return { mant: clean(m), exp: e, prefix: '' };
  }

  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

  function formatText(x, fmt) {
    const f = formatNumber(x, fmt);
    const mant = f.mant.replace('-', '−');
    if (f.exp === null) return mant + f.prefix;
    return mant + '×10' + String(f.exp).split('').map((c) => SUP[c]).join('');
  }

  /** 複製用：完整精度的一般數字（可直接貼到 Excel） */
  function plainText(x) {
    return String(Number(x.toPrecision(12)));
  }

  // 省略乘號的地方補一個「·」讓算式好讀：10k·1n、π·2、(…)·3
  // ansText：要把 Ans 換成實際數字時傳入（計算紀錄用）
  function exprText(tokens, ansText) {
    let out = '';
    tokens.forEach((id, k) => {
      const t = info(id).t;
      const pt = k > 0 ? info(tokens[k - 1]).t : null;
      if ((pt === 'post' || pt === 'const' || pt === 'close') && (t === 'digit' || t === 'exp' || t === 'const')) out += '·';
      out += id === 'ans' && ansText != null ? ansText : info(id).d;
    });
    return out;
  }

  /* ---------- 存檔 ---------- */

  function serialize(s) {
    return JSON.stringify({ v: 1, tokens: s.tokens, ans: s.ans, angle: s.angle, fmt: s.fmt, done: s.done });
  }

  function deserialize(str) {
    const s = createState();
    try {
      const o = JSON.parse(str);
      if (!o || o.v !== 1) return s;
      if (Array.isArray(o.tokens)) s.tokens = o.tokens.filter((id) => T[id]).slice(0, MAX_TOKENS);
      if (typeof o.ans === 'number' && isFinite(o.ans)) s.ans = o.ans;
      if (o.angle === 'rad') s.angle = 'rad';
      if (['norm', 'eng', 'sci'].includes(o.fmt)) s.fmt = o.fmt;
      if (o.done && s.tokens.length) {
        s.done = true;
        s.result = evaluate(s.tokens, s);
      }
    } catch (e) {}
    return s;
  }

  const api = {
    T,
    createState,
    press,
    toggleAngle,
    cycleFmt,
    evaluate,
    openCount,
    formatNumber,
    formatText,
    plainText,
    exprText,
    serialize,
    deserialize,
  };
  root.SciEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
