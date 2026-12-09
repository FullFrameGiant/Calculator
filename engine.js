/*
 * engine.js — 計算機核心邏輯（不碰 DOM，可在 Node 測試）
 *
 * 數值模型
 *   - 每個數字以 BigInt 存「數學值」v。
 *   - 位寬 N bit 時，合法範圍 = -2^(N-1) … 2^N - 1
 *     （正數可用滿 N bit 無號範圍，負數用 N bit 二補數範圍）。
 *   - Dec 顯示數學值（負數帶負號）；Hex / Bin 顯示 N bit pattern，
 *     負數以二補數顯示（例如 32-bit 的 -1 = FFFFFFFF）。
 *   - 超出範圍 → Overflow。
 *
 * 組（group）
 *   - 最多 2 組，每組是一串 token：{t:'num', v, fixed?} 與 {t:'op', op}。
 *   - fixed = 計算結果或從另一組帶入的值：接著按數字會整個換掉，而不是接在後面。
 *   - 運算子優先順序：× ÷ 先於 + −；除法整數捨去（向 0 取整）。
 */
(function (root) {
  'use strict';

  const BASE = { hex: 16n, dec: 10n, bin: 2n };
  const WIDTHS = [8, 16, 32];
  const MAX_GROUPS = 2;
  const OP_GLYPH = { '+': '+', '-': '−', '*': '×', '/': '÷' };

  /* ---------- 範圍與格式 ---------- */

  function limits(width) {
    const n = BigInt(width);
    return { min: -(1n << (n - 1n)), max: (1n << n) - 1n };
  }

  function inRange(v, width) {
    const l = limits(width);
    return v >= l.min && v <= l.max;
  }

  function digitAllowed(d, base) {
    return d >= 0 && d < Number(BASE[base]);
  }

  /** 單一數字 → 字串；超出範圍回傳 null。Bin 每 4 bit 以空白分隔。 */
  function fmtNum(v, base, width) {
    if (!inRange(v, width)) return null;
    if (base === 'dec') return v.toString(10);
    const n = BigInt(width);
    const u = v < 0n ? (1n << n) + v : v;
    if (base === 'hex') {
      let s = u.toString(16).toUpperCase();
      if (v < 0n) s = s.padStart(width / 4, '0');
      return s;
    }
    let s = u.toString(2);
    s = v < 0n ? s.padStart(width, '0') : s.padStart(Math.ceil(s.length / 4) * 4, '0');
    return s.match(/.{4}/g).join(' ');
  }

  /* ---------- 狀態 ---------- */

  function newGroup() {
    return { tokens: [], err: null };
  }

  function createState() {
    return { groups: [newGroup()], active: 0, base: 'hex', width: 32 };
  }

  const current = (s) => s.groups[s.active];
  const lastTok = (g) => g.tokens[g.tokens.length - 1];

  function isAwaiting(g) {
    const last = lastTok(g);
    return !g.err && !!last && last.t === 'op';
  }

  function otherIndex(s) {
    return s.groups.length === 2 ? 1 - s.active : -1;
  }

  /* ---------- 計算 ---------- */

  function evaluate(tokens) {
    const t = tokens.slice();
    while (t.length && t[t.length - 1].t === 'op') t.pop();
    if (!t.length) return null;
    const vals = [t[0].v];
    const ops = [];
    for (let i = 1; i < t.length; i += 2) {
      const op = t[i].op;
      const b = t[i + 1].v;
      if (op === '*') vals[vals.length - 1] *= b;
      else if (op === '/') {
        if (b === 0n) throw new Error('DIV0');
        vals[vals.length - 1] /= b; // BigInt 除法：向 0 捨去
      } else {
        ops.push(op);
        vals.push(b);
      }
    }
    let r = vals[0];
    for (let i = 0; i < ops.length; i++) r = ops[i] === '+' ? r + vals[i + 1] : r - vals[i + 1];
    return r;
  }

  /** 某一組目前的值（可帶入另一組用）；空的、錯誤、超出範圍 → null */
  function groupValue(s, i) {
    const g = s.groups[i];
    if (!g || g.err || !g.tokens.length) return null;
    let r;
    try {
      r = evaluate(g.tokens);
    } catch (e) {
      return null;
    }
    return r !== null && inRange(r, s.width) ? r : null;
  }

  /* ---------- 按鍵動作（回傳結果代碼給 UI） ---------- */
  // 'ok' | 'ignored' | 'overflow' | 'divzero' | 'max' | 'removed' | 'inserted' | 'focus'

  function inputDigit(s, d) {
    if (!digitAllowed(d, s.base)) return 'ignored';
    const g = current(s);
    const b = BASE[s.base];
    const D = BigInt(d);
    if (g.err) {
      g.err = null;
      g.tokens = [];
    }
    const last = lastTok(g);
    if (!last || last.t === 'op') {
      g.tokens.push({ t: 'num', v: D });
      return 'ok';
    }
    if (last.fixed) {
      g.tokens[g.tokens.length - 1] = { t: 'num', v: D };
      return 'ok';
    }
    const nv = last.v < 0n ? last.v * b - D : last.v * b + D;
    if (!inRange(nv, s.width)) return 'overflow';
    last.v = nv;
    return 'ok';
  }

  function inputOp(s, op) {
    if (!OP_GLYPH[op]) return 'ignored';
    const g = current(s);
    if (g.err) return 'ignored';
    const last = lastTok(g);
    if (last && last.t === 'op') {
      last.op = op; // 連按運算子 → 換掉
      return 'ok';
    }
    if (!last) {
      // 空的組直接按運算子：以另一組的值當左運算元（沒有就用 0）
      const o = otherIndex(s);
      const ov = o >= 0 ? groupValue(s, o) : null;
      g.tokens.push({ t: 'num', v: ov !== null ? ov : 0n, fixed: ov !== null });
    }
    g.tokens.push({ t: 'op', op });
    return 'ok';
  }

  function equals(s) {
    const g = current(s);
    if (g.err || !g.tokens.length) return 'ignored';
    let r;
    try {
      r = evaluate(g.tokens);
    } catch (e) {
      g.err = 'Error';
      g.tokens = [];
      return 'divzero';
    }
    if (r === null) {
      g.tokens = [];
      return 'ok';
    }
    if (!inRange(r, s.width)) {
      g.err = 'Overflow';
      g.tokens = [];
      return 'overflow';
    }
    g.tokens = [{ t: 'num', v: r, fixed: true }];
    return 'ok';
  }

  function del(s) {
    const g = current(s);
    if (g.err) {
      g.err = null;
      g.tokens = [];
      return 'ok';
    }
    if (!g.tokens.length) {
      // 這組已經空了 → 刪掉這一行、回到上一組
      if (s.groups.length > 1) {
        s.groups.splice(s.active, 1);
        s.active = Math.max(0, s.active - 1);
        return 'removed';
      }
      return 'ignored';
    }
    const last = lastTok(g);
    if (last.t === 'op') {
      g.tokens.pop();
      return 'ok';
    }
    delete last.fixed;
    const b = BASE[s.base];
    const mag = last.v < 0n ? -last.v : last.v;
    if (mag < b) g.tokens.pop();
    else last.v = last.v / b;
    return 'ok';
  }

  function negate(s) {
    const g = current(s);
    if (g.err) return 'ignored';
    const last = lastTok(g);
    if (!last || last.t !== 'num' || last.v === 0n) return 'ignored';
    const nv = -last.v;
    if (!inRange(nv, s.width)) return 'overflow';
    last.v = nv;
    return 'ok';
  }

  function next(s) {
    const g = current(s);
    if (g.err || !g.tokens.length) return 'ignored';
    if (g.tokens.some((t) => t.t === 'op')) {
      const r = equals(s);
      if (g.err) return r; // 算出來是 Overflow / Error 就停在這組
    }
    if (s.active < s.groups.length - 1) {
      s.active++;
      return 'ok';
    }
    if (s.groups.length >= MAX_GROUPS) return 'max';
    s.groups.push(newGroup());
    s.active = s.groups.length - 1;
    return 'ok';
  }

  /** 點某一組：正在等運算元（算式結尾是運算子）→ 帶入那組的值；否則切換到那組編輯 */
  function tapGroup(s, i) {
    if (i < 0 || i >= s.groups.length || i === s.active) return 'ignored';
    const g = current(s);
    if (isAwaiting(g)) {
      const v = groupValue(s, i);
      if (v === null) return 'ignored';
      g.tokens.push({ t: 'num', v, fixed: true });
      return 'inserted';
    }
    s.active = i;
    return 'focus';
  }

  function clearAll(s) {
    s.groups = [newGroup()];
    s.active = 0;
    return 'ok';
  }

  function setBase(s, base) {
    if (!BASE[base]) return 'ignored';
    s.base = base;
    return 'ok';
  }

  function setWidth(s, width) {
    if (!WIDTHS.includes(width)) return 'ignored';
    s.width = width;
    return 'ok';
  }

  function cycleWidth(s) {
    const i = WIDTHS.indexOf(s.width);
    s.width = WIDTHS[(i + 1) % WIDTHS.length];
    return 'ok';
  }

  /* ---------- 顯示 ---------- */

  /**
   * 某一組在某個進制下要顯示的內容
   * kind: 'empty' | 'err' | 'expr'
   * parts: [{t:'num'|'op', text}]，copy: 複製用純文字（Bin 不含空白）
   */
  function lineOf(s, i, base) {
    const g = s.groups[i];
    if (g.err) return { kind: 'err', text: g.err, copy: g.err };
    if (!g.tokens.length) return { kind: 'empty', text: '0', copy: '0' };
    const parts = [];
    for (const t of g.tokens) {
      if (t.t === 'op') {
        parts.push({ t: 'op', text: OP_GLYPH[t.op] });
      } else {
        const f = fmtNum(t.v, base, s.width);
        if (f === null) return { kind: 'err', text: 'Overflow', copy: 'Overflow' };
        parts.push({ t: 'num', text: f });
      }
    }
    const text = parts.map((p) => (p.t === 'op' ? ` ${p.text} ` : p.text)).join('').trim();
    const copy = parts
      .map((p) => (p.t === 'op' ? ` ${p.text} ` : p.text.replace(/ /g, '')))
      .join('')
      .trim();
    return { kind: 'expr', parts, text, copy };
  }

  /* ---------- 存檔 ---------- */

  function serialize(s) {
    return JSON.stringify({
      v: 1,
      base: s.base,
      width: s.width,
      active: s.active,
      groups: s.groups.map((g) => ({
        err: g.err,
        tokens: g.tokens.map((t) =>
          t.t === 'op' ? { t: 'op', op: t.op } : { t: 'num', v: t.v.toString(), fixed: !!t.fixed }
        ),
      })),
    });
  }

  function deserialize(str) {
    try {
      const o = JSON.parse(str);
      if (!o || o.v !== 1) return createState();
      const s = createState();
      if (BASE[o.base]) s.base = o.base;
      if (WIDTHS.includes(o.width)) s.width = o.width;
      const groups = (o.groups || []).slice(0, MAX_GROUPS).map((g) => {
        const tokens = [];
        for (const t of g.tokens || []) {
          const expectNum = tokens.length % 2 === 0;
          if (expectNum && t.t === 'num' && /^-?\d+$/.test(t.v)) {
            const tok = { t: 'num', v: BigInt(t.v) };
            if (t.fixed) tok.fixed = true;
            tokens.push(tok);
          } else if (!expectNum && t.t === 'op' && OP_GLYPH[t.op]) {
            tokens.push({ t: 'op', op: t.op });
          } else break;
        }
        const err = g.err === 'Overflow' || g.err === 'Error' ? g.err : null;
        return { tokens: err ? [] : tokens, err };
      });
      if (groups.length) s.groups = groups;
      s.active = Number.isInteger(o.active) && o.active >= 0 && o.active < s.groups.length ? o.active : 0;
      return s;
    } catch (e) {
      return createState();
    }
  }

  const api = {
    BASE,
    WIDTHS,
    MAX_GROUPS,
    limits,
    inRange,
    digitAllowed,
    fmtNum,
    createState,
    current,
    isAwaiting,
    evaluate,
    groupValue,
    inputDigit,
    inputOp,
    equals,
    del,
    negate,
    next,
    tapGroup,
    clearAll,
    setBase,
    setWidth,
    cycleWidth,
    lineOf,
    serialize,
    deserialize,
  };

  root.CalcEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
