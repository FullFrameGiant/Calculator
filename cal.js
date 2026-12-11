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

  function render() {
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

    angleChip.textContent = state.angle.toUpperCase();
    fmtChip.textContent = state.fmt.toUpperCase();

    panel.classList.toggle('shift', shift);
    $$('.has-2nd', fnBox).forEach((b) => (b.textContent = shift ? b.dataset.l2 : b.dataset.l));

    fit();
    save();
  }

  function fit() {
    if (panel.hidden) return;
    [exprEl, resultEl].forEach((line) => {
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
    resultEl.classList.remove('shake');
    void resultEl.offsetWidth;
    resultEl.classList.add('shake');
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
    const r = S.press(state, id);
    render();
    if (r === 'error') shake();
    else if (r === 'full') toast('算式太長了');
  }

  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button.key');
    if (b) press(b);
  });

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
    const line = e.target.closest('.cal-line');
    if (!line) return;
    hold = { line, t: performance.now(), x: e.clientX, y: e.clientY };
  });
  display.addEventListener('pointermove', (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) hold = null;
  });
  display.addEventListener('pointercancel', () => (hold = null));
  display.addEventListener('contextmenu', (e) => e.preventDefault());
  display.addEventListener('pointerup', () => {
    if (!hold) return;
    const h = hold;
    hold = null;
    if (performance.now() - h.t < LONG_PRESS_MS) return;
    let text = null;
    if (h.line.dataset.copy === 'expr') {
      if (state.tokens.length) text = S.exprText(state.tokens);
    } else {
      const r = state.done ? state.result : state.tokens.length ? S.evaluate(state.tokens, state) : null;
      if (r && r.ok) text = S.plainText(r.value);
    }
    if (text) copy(text, h.line);
  });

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

  /* ---------- 實體鍵盤（電腦上測試用） ---------- */
  const KEYMAP = {
    Enter: '=', '=': '=', Backspace: 'del', Escape: 'ac',
    '+': '+', '-': '-', '*': '*', '/': '/', '^': '^', '(': '(', ')': ')', '.': '.',
  };
  document.addEventListener('keydown', (e) => {
    if (panel.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    const id = /^[0-9]$/.test(e.key) ? e.key : KEYMAP[e.key];
    if (!id) return;
    e.preventDefault();
    const btn = $(`.key[data-k="${CSS.escape(id)}"]`, panel);
    if (btn) {
      btn.classList.add('kbd');
      setTimeout(() => btn.classList.remove('kbd'), 110);
      press(btn);
    } else {
      S.press(state, id);
      render();
    }
  });

  document.addEventListener('tabchange', (e) => {
    if (e.detail === 'cal') requestAnimationFrame(render);
  });
  window.addEventListener('resize', () => requestAnimationFrame(fit));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  render();
  window.__cal = { get state() { return state; }, render };
})();
