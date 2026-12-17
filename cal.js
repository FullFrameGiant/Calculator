/* cal.js — Cal. 分頁（工程計算機）的畫面與操作 */
(function () {
  'use strict';

  const S = window.SciEngine;
  const STORE_KEY = 'calSci.v1';
  const MIN_FONT = 11;
  const LONG_PRESS_MS = 450;

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const panel = $('.panel-cal');
  const exprEl = $('.cal-expr', panel);
  const resultEl = $('.cal-result', panel);
  const angleChip = $('[data-chip="angle"]', panel);
  const fmtChip = $('[data-chip="fmt"]', panel);
  const toastEl = $('.toast');

  /* ---------- 功能鍵定義：k = 按鍵 id，k2 / l2 = 按 2nd 之後 ---------- */
  const FN_ROWS = [
    [
      { k: 'shift', l: '2nd', cls: 'k-2nd' },
      { k: 'sin', l: 'sin', k2: 'asin', l2: 'sin⁻¹' },
      { k: 'cos', l: 'cos', k2: 'acos', l2: 'cos⁻¹' },
      { k: 'tan', l: 'tan', k2: 'atan', l2: 'tan⁻¹' },
      { k: 'log', l: 'log', k2: 'pow10', l2: '10ˣ' },
      { k: 'ln', l: 'ln', k2: 'powe', l2: 'eˣ' },
    ],
    [
      { k: 'sq', l: 'x²', k2: 'cube', l2: 'x³' },
      { k: 'sqrt', l: '√x', k2: 'cbrt', l2: '∛x' },
      { k: '^', l: 'xʸ', k2: 'root', l2: 'ʸ√x' },
      { k: 'inv', l: '1/x', k2: 'fact', l2: 'x!' },
      { k: 'pi', l: 'π', k2: 'e', l2: 'e' },
      { k: 'db', l: 'dB', k2: 'idb', l2: 'dB⁻¹' },
    ],
    [
      { k: '(', l: '(', cls: 'k-paren' },
      { k: ')', l: ')', cls: 'k-paren' },
      { k: 'par', l: '‖', cls: 'k-paren' },
      { k: 'log2', l: 'log₂', k2: 'pow2', l2: '2ˣ' },
      { k: 'E', l: '×10ˣ', cls: 'k-lav k-exp' },
      { k: 'ans', l: 'Ans', cls: 'k-ans' },
    ],
  ];
  const SI_KEYS = [
    ['si_f', 'f'], ['si_p', 'p'], ['si_n', 'n'], ['si_u', 'μ'],
    ['si_m', 'm'], ['si_k', 'k'], ['si_M', 'M'], ['si_G', 'G'],
  ];

  const fnBox = $('.cal-fn', panel);
  FN_ROWS.flat().forEach((d) => {
    const b = document.createElement('button');
    b.className = 'key fk ' + (d.cls || 'k-lav');
    b.dataset.k = d.k;
    if (d.k2) {
      b.dataset.k2 = d.k2;
      b.dataset.l = d.l;
      b.dataset.l2 = d.l2;
      b.classList.add('has-2nd');
    }
    b.textContent = d.l;
    fnBox.appendChild(b);
  });
  const siBox = $('.cal-si', panel);
  SI_KEYS.forEach(([k, l]) => {
    const b = document.createElement('button');
    b.className = 'key fk k-si';
    b.dataset.k = k;
    b.textContent = l;
    siBox.appendChild(b);
  });

  let state = load();
  let shift = false;

  /* ---------- 貨幣轉換：狀態 ---------- */
  const FX = window.FX;
  const CUR_KEY = 'calCur.v1';
  const RATE_KEY = 'calc.rates.v1';
  const curEls = {
    toggle: $('.cur-toggle', panel),
    rate: $('.cur-rate', panel),
    rows: $$('.cur-row', panel),
    sheet: $('.cur-sheet'),
    list: $('.cur-list'),
    info: $('.cur-info'),
    refresh: $('.cur-refresh'),
  };
  let cur = loadCur();
  let rates = loadRates();
  let loading = false;
  let sheetSide = 0;
  let sheetInHistory = false;

  function loadCur() {
    const c = { on: false, codes: ['USD', 'TWD'], active: 0, calc: S.createState() };
    try {
      const o = JSON.parse(localStorage.getItem(CUR_KEY) || 'null');
      if (o) {
        c.on = !!o.on;
        if (Array.isArray(o.codes) && o.codes.length === 2 && o.codes.every((x) => FX.BY[x]) && o.codes[0] !== o.codes[1]) c.codes = o.codes;
        c.active = o.active === 1 ? 1 : 0;
        if (o.calc) c.calc = S.deserialize(o.calc);
      }
    } catch (e) {}
    return c;
  }

  function loadRates() {
    try {
      const o = JSON.parse(localStorage.getItem(RATE_KEY) || 'null');
      if (o && o.v === 1 && o.rates) return o;
    } catch (e) {}
    return null;
  }

  function saveRates() {
    try {
      localStorage.setItem(RATE_KEY, JSON.stringify(rates));
    } catch (e) {}
  }

  const target = () => (cur.on ? cur.calc : state);
  const CUR_KEYS_OK = ['(', ')', 'ans', 'si_k', 'si_M'];
  const fnKeys = $$('.cal-fn .key, .cal-si .key', panel);

  /* ---------- 存取 ---------- */
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return S.deserialize(raw);
    } catch (e) {}
    return S.createState();
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, S.serialize(state));
      localStorage.setItem(
        CUR_KEY,
        JSON.stringify({ on: cur.on, codes: cur.codes, active: cur.active, calc: S.serialize(cur.calc) })
      );
    } catch (e) {}
  }

  /* ---------- 繪製 ---------- */
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function numberNode(x) {
    const f = S.formatNumber(x, state.fmt);
    const span = el('span', 'num', f.mant.replace('-', '−'));
    if (f.prefix) span.appendChild(el('span', 'si', f.prefix));
    if (f.exp !== null) {
      span.appendChild(el('span', 'x10', '×10'));
      span.appendChild(el('sup', null, String(f.exp).replace('-', '−')));
    }
    return span;
  }

  function renderCalc() {
    // 算式列
    const ex = $('.txt', exprEl);
    ex.textContent = '';
    if (state.tokens.length) {
      ex.appendChild(el('span', null, S.exprText(state.tokens)));
      const missing = S.openCount(state.tokens);
      if (missing > 0) ex.appendChild(el('span', 'ghost', ')'.repeat(missing)));
    }
    if (!state.done) ex.appendChild(el('i', 'caret'));
    else ex.appendChild(el('span', 'eq', ' ='));

    // 結果列：按 = 之後是結果；輸入中顯示即時預覽（淡色）
    const rs = $('.txt', resultEl);
    rs.textContent = '';
    resultEl.classList.remove('preview', 'err');
    if (state.done && state.result) {
      if (state.result.ok) rs.appendChild(numberNode(state.result.value));
      else {
        resultEl.classList.add('err');
        rs.textContent = state.result.err;
      }
    } else if (state.tokens.length) {
      const r = S.evaluate(state.tokens, state);
      if (r.ok) {
        resultEl.classList.add('preview');
        rs.appendChild(numberNode(r.value));
      }
    } else {
      resultEl.classList.add('preview');
      rs.textContent = '0';
    }
  }

  /* ---------- 貨幣轉換：繪製 ---------- */
  function curInput() {
    const c = cur.calc;
    if (c.done && c.result) return c.result.ok ? { v: c.result.value } : { v: null, err: c.result.err };
    if (!c.tokens.length) return { v: 0, empty: true };
    const r = S.evaluate(c.tokens, c);
    return { v: r.ok ? r.value : null };
  }

  function curOutput(inp) {
    if (inp.v === null || !rates) return null;
    return FX.convert(inp.v, cur.codes[cur.active], cur.codes[1 - cur.active], rates.rates);
  }

  function fmtWhen(ms, src) {
    if (!ms) return '';
    const d = new Date(ms);
    if (src === 'fawazahmed0') return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  }

  function renderCur() {
    const src = cur.active;
    const dst = 1 - src;
    const inp = curInput();
    const out = curOutput(inp);
    curEls.rows.forEach((row, side) => {
      row.classList.toggle('active', side === src);
      $('.code', row).textContent = cur.codes[side];
      const amt = $('.cur-amt', row);
      const txt = $('.txt', amt);
      txt.textContent = '';
      amt.classList.remove('dim', 'err');
      if (side === src) {
        const c = cur.calc;
        if (c.done && c.result) {
          if (c.result.ok) txt.textContent = FX.formatAmount(c.result.value, cur.codes[src]);
          else {
            amt.classList.add('err');
            txt.textContent = c.result.err;
          }
        } else if (c.tokens.length) {
          txt.appendChild(el('span', null, FX.groupDigits(S.exprText(c.tokens))));
          const missing = S.openCount(c.tokens);
          if (missing > 0) txt.appendChild(el('span', 'ghost', ')'.repeat(missing)));
        } else {
          amt.classList.add('dim');
          txt.textContent = '0';
        }
        if (!c.done) txt.appendChild(el('i', 'caret'));
      } else if (out === null) {
        amt.classList.add('dim');
        txt.textContent = !rates && loading ? '…' : '—';
      } else {
        txt.textContent = FX.formatAmount(out, cur.codes[dst]);
      }
    });

    let label;
    if (!rates) label = loading ? '取得匯率中…' : '無法取得匯率 ↻';
    else label = '匯率 ' + fmtWhen(rates.meta.fiatTime, rates.meta.fiatSrc) + (loading ? ' …' : ' ↻');
    curEls.rate.textContent = label;
  }

  function render() {
    panel.classList.toggle('cur-on', cur.on);
    curEls.toggle.classList.toggle('on', cur.on);
    curEls.toggle.textContent = cur.on ? 'currency ON' : 'currency OFF';
    // 貨幣模式：2nd ～ SI 字首列都不能按，只留 ( ) Ans 和 k M（千、百萬）
    fnKeys.forEach((b) => (b.disabled = cur.on && !CUR_KEYS_OK.includes(b.dataset.k)));
    if (cur.on) shift = false;
    curEls.rate.hidden = !cur.on;
    if (cur.on) renderCur();
    else renderCalc();

    angleChip.textContent = state.angle.toUpperCase();
    fmtChip.textContent = state.fmt.toUpperCase();

    panel.classList.toggle('shift', shift);
    $$('.has-2nd', fnBox).forEach((b) => (b.textContent = shift ? b.dataset.l2 : b.dataset.l));

    fit();
    save();
  }

  function fit() {
    if (panel.hidden) return;
    (cur.on ? $$('.cur-amt', panel) : [exprEl, resultEl]).forEach((line) => {
      line.style.fontSize = '';
      line.classList.remove('clip');
      const txt = line.firstElementChild;
      const avail = line.clientWidth - 6;
      if (!txt || avail <= 0) return;
      const w = txt.getBoundingClientRect().width;
      if (w <= avail) return;
      const base = parseFloat(getComputedStyle(line).fontSize);
      const fs = Math.max(MIN_FONT, Math.floor(((base * avail) / w) * 0.97 * 10) / 10);
      line.style.fontSize = fs + 'px';
      if (txt.getBoundingClientRect().width > avail + 0.5) line.classList.add('clip');
    });
  }

  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1400);
  }

  function shake() {
    const t = cur.on ? $('.cur-row.active .cur-amt', panel) : resultEl;
    if (!t) return;
    t.classList.remove('shake');
    void t.offsetWidth;
    t.classList.add('shake');
  }

  /* ---------- 按鍵 ---------- */
  function press(btn) {
    let id = btn.dataset.k;
    if (id === 'shift') {
      shift = !shift;
      render();
      return;
    }
    if (shift && btn.dataset.k2) id = btn.dataset.k2;
    if (shift) shift = false;
    if (cur.on) cur.calc.angle = state.angle;
    const prevAns = state.ans;
    const r = S.press(target(), id);
    if (id === '=' && r === 'ok' && !cur.on && state.result && state.result.ok) addHist(state.tokens, prevAns, state.result.value);
    render();
    if (r === 'error') shake();
    else if (r === 'full') toast('算式太長了');
  }

  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button.key');
    if (!b) return;
    if (b === ansKey && ansLong) {
      ansLong = false; // 長按已經打開紀錄，這次放開不算按 Ans
      return;
    }
    press(b);
  });

  /* ---------- 計算紀錄：長按 Ans ---------- */
  const HIST_KEY = 'calSci.hist.v1';
  const HIST_MAX = 20;
  const histEls = {
    sheet: $('.hist-sheet'),
    list: $('.hist-list'),
    count: $('.hist-count'),
    clear: $('.hist-clear'),
  };
  const ansKey = $('.cal-fn .key[data-k="ans"]', panel);
  let hist = loadHist();
  let ansHold = null;
  let ansLong = false;
  let histInHistory = false;
  let clearArmed = 0;

  function loadHist() {
    try {
      const a = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
      if (Array.isArray(a))
        return a
          .filter((h) => h && Array.isArray(h.t) && h.t.every((id) => S.T[id]) && typeof h.v === 'number' && isFinite(h.v))
          .slice(0, HIST_MAX);
    } catch (e) {}
    return [];
  }
  function saveHist() {
    try {
      localStorage.setItem(HIST_KEY, JSON.stringify(hist));
    } catch (e) {}
  }
  // 算式裡的 Ans 換成當時的數值
  function ansText(a) {
    const t = S.formatText(a, state.fmt);
    return a < 0 || t.includes('×') ? '(' + t + ')' : t;
  }
  function histExpr(h) {
    return S.exprText(h.t, ansText(h.a));
  }
  function addHist(tokens, prevAns, value) {
    // 只打一個數字就按 =，不算一筆計算
    if (tokens.every((id) => ['digit', 'exp', 'neg'].includes(S.T[id].t))) return;
    const rec = { t: tokens.slice(), a: tokens.includes('ans') ? prevAns : 0, v: value, at: Date.now() };
    const top = hist[0];
    if (top && top.v === rec.v && histExpr(top) === histExpr(rec)) top.at = rec.at;
    else hist.unshift(rec);
    if (hist.length > HIST_MAX) hist.length = HIST_MAX;
    saveHist();
  }

  function fmtTime(ms) {
    const d = new Date(ms);
    const now = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return hm;
    return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
  }

  function renderHist() {
    const list = histEls.list;
    list.textContent = '';
    histEls.count.textContent = hist.length ? `${hist.length} / ${HIST_MAX}` : '';
    if (!hist.length) {
      list.appendChild(el('div', 'hist-empty', '還沒有紀錄。\n按 = 算出來的結果會存在這裡，最多 20 筆。'));
    }
    hist.forEach((h, i) => {
      const b = el('button', 'hist-item');
      b.dataset.i = i;
      b.appendChild(el('span', 'hx', histExpr(h)));
      b.appendChild(el('span', 'tm', fmtTime(h.at)));
      const v = el('span', 'hv');
      v.appendChild(el('span', 'eq', '='));
      v.appendChild(numberNode(h.v));
      b.appendChild(v);
      list.appendChild(b);
    });
    histEls.clear.hidden = !hist.length;
    histEls.clear.textContent = '清除紀錄';
    histEls.clear.classList.remove('armed');
    clearArmed = 0;
  }

  function openHist() {
    shift = false;
    render();
    renderHist();
    histEls.sheet.hidden = false;
    histEls.list.scrollTop = 0;
    if (!histInHistory) {
      try {
        history.pushState({ calHist: true }, '');
        histInHistory = true;
      } catch (e) {}
    }
  }
  function closeHist(fromBack) {
    if (histEls.sheet.hidden) return;
    histEls.sheet.hidden = true;
    if (histInHistory) {
      histInHistory = false;
      if (!fromBack) history.back();
    }
  }
  window.addEventListener('popstate', () => {
    if (histInHistory && !(history.state && history.state.calHist)) {
      histInHistory = false;
      closeHist(true);
    }
  });

  // 數值 → 一串按鍵（4700 → 4 . 7 k；負數加括號）
  const SI_ID = { '-15': 'si_f', '-12': 'si_p', '-9': 'si_n', '-6': 'si_u', '-3': 'si_m', 3: 'si_k', 6: 'si_M', 9: 'si_G' };
  function valueKeys(v) {
    const ax = Math.abs(v);
    let keys = [];
    if (ax === 0) keys = ['0'];
    else {
      const e3 = Math.floor(Math.floor(Math.log10(ax) + 1e-12) / 3) * 3;
      const mant = Number((ax / Math.pow(10, e3)).toPrecision(12));
      if (e3 === 0 || (SI_ID[e3] && mant < 1000)) {
        keys = String(mant).split('');
        if (e3) keys.push(SI_ID[e3]);
      } else {
        keys = S.plainText(ax).replace('e+', 'e').split('').map((c) => (c === 'e' ? 'E' : c));
      }
    }
    return v < 0 ? ['(', '-'].concat(keys, [')']) : keys;
  }

  function insertValue(v) {
    const t = target();
    const toks = t.tokens;
    const last = toks[toks.length - 1];
    const lt = last === undefined ? null : S.T[last].t;
    if (!t.done && (last === 'E' || ((last === '-' || last === '+' || last === 'neg') && toks[toks.length - 2] === 'E'))) {
      toast('先把指數打完');
      return false;
    }
    // 接在數字或 ) 後面 → 自動補 ×
    const keys = (!t.done && ['digit', 'post', 'const', 'close'].includes(lt) ? ['*'] : []).concat(valueKeys(v));
    if (toks.length + keys.length > 120 && !t.done) {
      toast('算式太長了');
      return false;
    }
    if (cur.on) t.angle = state.angle;
    for (const k of keys) {
      if (S.press(t, k) === 'full') {
        toast('算式太長了');
        break;
      }
    }
    return true;
  }

  histEls.list.addEventListener('click', (e) => {
    const b = e.target.closest('.hist-item');
    if (!b) return;
    const h = hist[Number(b.dataset.i)];
    if (!h) return;
    if (insertValue(h.v)) {
      closeHist();
      render();
      toast('帶入 ' + S.formatText(h.v, state.fmt));
    }
  });
  histEls.sheet.addEventListener('click', (e) => {
    if (e.target === histEls.sheet || e.target.closest('.hist-close')) closeHist();
  });
  histEls.clear.addEventListener('click', () => {
    if (!clearArmed) {
      histEls.clear.textContent = '再按一次確認清除';
      histEls.clear.classList.add('armed');
      clearArmed = setTimeout(() => {
        clearArmed = 0;
        histEls.clear.textContent = '清除紀錄';
        histEls.clear.classList.remove('armed');
      }, 2500);
      return;
    }
    clearTimeout(clearArmed);
    hist = [];
    saveHist();
    renderHist();
    toast('已清除計算紀錄');
  });

  ansKey.addEventListener('pointerdown', (e) => {
    ansLong = false;
    clearTimeout(ansHold);
    const x = e.clientX;
    const y = e.clientY;
    ansKey._start = { x, y };
    ansHold = setTimeout(() => {
      ansHold = null;
      ansLong = true;
      openHist();
    }, LONG_PRESS_MS);
  });
  ansKey.addEventListener('pointermove', (e) => {
    const s = ansKey._start;
    if (ansHold && s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 12) {
      clearTimeout(ansHold);
      ansHold = null;
    }
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
    ansKey.addEventListener(ev, () => {
      clearTimeout(ansHold);
      ansHold = null;
    })
  );
  // Android 長按會跳出選單：擋掉（紀錄由上面的計時器打開）
  ansKey.addEventListener('contextmenu', (e) => e.preventDefault());

  angleChip.addEventListener('click', () => {
    S.toggleAngle(state);
    render();
    toast(state.angle === 'deg' ? '角度：DEG（度）' : '角度：RAD（弧度）');
  });

  fmtChip.addEventListener('click', () => {
    S.cycleFmt(state);
    render();
    const name = { norm: 'NORM 一般', eng: 'ENG 工程記號（SI 字首）', sci: 'SCI 科學記號' };
    toast('顯示：' + name[state.fmt]);
  });

  /* ---------- 長按複製 ---------- */
  let hold = null;
  const display = $('.cal-display', panel);

  display.addEventListener('pointerdown', (e) => {
    const line = e.target.closest('[data-copy]');
    if (!line) return;
    hold = { line, t: performance.now(), x: e.clientX, y: e.clientY };
  });
  display.addEventListener('pointermove', (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) hold = null;
  });
  display.addEventListener('pointercancel', () => (hold = null));
  // Android 長按會先觸發 contextmenu（iPhone 不會）：擋掉選單，直接在這裡複製
  display.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (hold && performance.now() - hold.t >= 300) {
      const h = hold;
      hold = null;
      copyFrom(h);
    }
  });
  display.addEventListener('pointerup', () => {
    if (!hold) return;
    const h = hold;
    hold = null;
    const kind = h.line.dataset.copy;
    if (performance.now() - h.t < LONG_PRESS_MS) {
      // 點另一列 → 改成在那一列輸入
      if (kind === 'cur0' || kind === 'cur1') switchActive(kind === 'cur0' ? 0 : 1);
      return;
    }
    copyFrom(h);
  });

  function copyFrom(h) {
    const kind = h.line.dataset.copy;
    let text = null;
    if (kind === 'cur0' || kind === 'cur1') {
      const side = kind === 'cur0' ? 0 : 1;
      const inp = curInput();
      const v = side === cur.active ? inp.v : curOutput(inp);
      if (v !== null && v !== undefined) text = FX.plainAmount(v, cur.codes[side]);
    } else if (kind === 'expr') {
      if (state.tokens.length) text = S.exprText(state.tokens);
    } else {
      const r = state.done ? state.result : state.tokens.length ? S.evaluate(state.tokens, state) : null;
      if (r && r.ok) text = S.plainText(r.value);
    }
    if (text) copy(text, h.line);
  }

  function copy(text, line) {
    const done = (ok) => {
      toast(ok ? `已複製 ${text}` : '無法複製');
      if (ok) {
        line.classList.add('copied');
        setTimeout(() => line.classList.remove('copied'), 500);
      }
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => done(true), () => done(legacyCopy(text)));
    } else done(legacyCopy(text));
  }

  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {}
    ta.remove();
    return ok;
  }

  /* ---------- 貨幣轉換：操作 ---------- */
  function switchActive(side) {
    if (side === cur.active) return;
    const out = curOutput(curInput());
    const c = S.createState();
    c.ans = cur.calc.ans;
    c.angle = state.angle;
    c.tokens = FX.tokensFromValue(out, cur.codes[side]);
    cur.calc = c;
    cur.active = side;
    render();
  }

  async function refreshRates(force) {
    if (loading) return;
    loading = true;
    render();
    let next = null;
    try {
      next = await FX.fetchRates(rates, force);
    } catch (e) {}
    loading = false;
    if (next && !next.failedAt && next !== rates) {
      rates = next;
      saveRates();
      if (force) toast('匯率已更新');
    } else if (next && next.failedAt) {
      if (force) toast('更新失敗，沿用 ' + fmtWhen(rates.meta.fiatTime, rates.meta.fiatSrc) + ' 的匯率');
    } else if (!next) {
      toast('無法取得匯率，請檢查網路');
    }
    render();
    if (!curEls.sheet.hidden) fillInfo();
  }

  curEls.toggle.addEventListener('click', () => {
    cur.on = !cur.on;
    shift = false;
    render();
    if (cur.on) refreshRates(false);
  });

  curEls.rate.addEventListener('click', () => refreshRates(true));

  $$('.cur-code', panel).forEach((b) => b.addEventListener('click', () => openSheet(Number(b.dataset.side))));

  function fillInfo() {
    const box = curEls.info;
    box.textContent = '';
    if (!rates) {
      box.textContent = '尚未取得匯率';
      return;
    }
    const m = rates.meta;
    const line = (label, src, when) => box.appendChild(el('div', null, `${label}：${src || '—'}${when ? ' · ' + when : ''}`));
    line('法幣', m.fiatSrc, fmtWhen(m.fiatTime, m.fiatSrc));
    line('黃金', 'fawazahmed0', m.fzDate ? m.fzDate.slice(5).replace('-', '/') : '');
    line('BTC', m.btcSrc, fmtWhen(m.btcTime, m.btcSrc));
    const a = el('a', null, 'Rates By Exchange Rate API');
    a.href = 'https://www.exchangerate-api.com';
    a.target = '_blank';
    a.rel = 'noopener';
    box.appendChild(a);
  }

  function openSheet(side) {
    sheetSide = side;
    const list = curEls.list;
    list.textContent = '';
    const otherCode = cur.codes[1 - side];
    FX.CURRENCIES.forEach((x) => {
      const b = el('button', 'cur-item');
      b.dataset.code = x.c;
      if (x.c === cur.codes[side]) b.classList.add('sel');
      else if (x.c === otherCode) b.classList.add('other');
      b.appendChild(el('span', 'flag' + (x.c === 'BTC' ? ' btc' : ''), x.f));
      const box = el('span', 'nm-box');
      box.appendChild(el('span', 'nm', x.n + '\u00a0\u00a0' + x.c));
      if (rates && x.c !== otherCode) {
        const r = FX.unitRate(x.c, otherCode, rates.rates);
        if (r !== null) box.appendChild(el('span', 'rt', '= ' + r.toLocaleString('en-US', { maximumSignificantDigits: 5 }) + ' ' + otherCode + (x.u ? ' / ' + x.u : '')));
      }
      b.appendChild(box);
      list.appendChild(b);
    });
    fillInfo();
    curEls.sheet.hidden = false;
    if (!sheetInHistory) {
      try {
        history.pushState({ curSheet: true }, '');
        sheetInHistory = true;
      } catch (e) {}
    }
  }

  // fromBack = 使用者按了返回鍵（Android）
  function closeSheet(fromBack) {
    if (curEls.sheet.hidden) return;
    curEls.sheet.hidden = true;
    if (sheetInHistory) {
      sheetInHistory = false;
      if (!fromBack) history.back();
    }
  }

  window.addEventListener('popstate', () => {
    if (!curEls.sheet.hidden) closeSheet(true);
    else sheetInHistory = false;
  });

  curEls.list.addEventListener('click', (e) => {
    const b = e.target.closest('.cur-item');
    if (!b) return;
    const code = b.dataset.code;
    const other = 1 - sheetSide;
    if (cur.codes[other] === code) cur.codes[other] = cur.codes[sheetSide]; // 選到另一邊的幣別 → 對調
    cur.codes[sheetSide] = code;
    closeSheet();
    render();
  });
  curEls.sheet.addEventListener('click', (e) => {
    if (e.target === curEls.sheet || e.target.closest('.cur-close')) closeSheet();
  });
  curEls.refresh.addEventListener('click', () => refreshRates(true));

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && cur.on && !panel.hidden) refreshRates(false);
  });
  window.addEventListener('online', () => {
    if (cur.on) refreshRates(false);
  });

  /* ---------- 實體鍵盤（電腦上測試用） ---------- */
  const KEYMAP = {
    Enter: '=', '=': '=', Backspace: 'del', Escape: 'ac',
    '+': '+', '-': '-', '*': '*', '/': '/', '^': '^', '(': '(', ')': ')', '.': '.',
  };
  document.addEventListener('keydown', (e) => {
    if (panel.hidden || !curEls.sheet.hidden || !histEls.sheet.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    const id = /^[0-9]$/.test(e.key) ? e.key : KEYMAP[e.key];
    if (!id) return;
    e.preventDefault();
    const btn = $(`.key[data-k="${CSS.escape(id)}"]`, panel);
    if (btn && btn.disabled) return;
    if (btn) {
      btn.classList.add('kbd');
      setTimeout(() => btn.classList.remove('kbd'), 110);
      press(btn);
    } else {
      S.press(target(), id);
      render();
    }
  });

  document.addEventListener('tabchange', (e) => {
    if (e.detail === 'cal') {
      requestAnimationFrame(render);
      if (cur.on) refreshRates(false);
    } else {
      closeSheet();
      closeHist();
    }
  });
  window.addEventListener('resize', () => requestAnimationFrame(fit));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  render();
  if (cur.on && !panel.hidden) refreshRates(false);
  window.__cal = { get state() { return state; }, get cur() { return cur; }, get rates() { return rates; }, get hist() { return hist; }, render, openHist };
})();
