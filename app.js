/* app.js — 畫面與操作 */
(function () {
  'use strict';

  const E = window.CalcEngine;
  const STORE_KEY = 'digitsCalc.v1';
  const MIN_FONT = 10; // px，自動縮字的下限
  const LONG_PRESS_MS = 450;
  const BASES = ['hex', 'dec', 'bin'];

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const panel = $('.panel-digits');
  const display = $('.display');
  const rows = {};
  BASES.forEach((b) => (rows[b] = $(`.row[data-base="${b}"]`, display)));
  const widthChip = $('.width-chip');
  const toastEl = $('.toast');
  const digitKeys = $$('[data-digit]', panel);

  let state = load();

  /* ---------- 存取 ---------- */
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return E.deserialize(raw);
    } catch (e) {}
    return E.createState();
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, E.serialize(state));
    } catch (e) {}
  }

  /* ---------- 繪製 ---------- */
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function render() {
    const two = state.groups.length > 1;
    display.classList.toggle('two', two);
    const awaiting = E.isAwaiting(E.current(state));

    for (const base of BASES) {
      const row = rows[base];
      row.classList.toggle('active', state.base === base);
      const lines = $('.lines', row);
      lines.textContent = '';

      state.groups.forEach((g, i) => {
        const L = E.lineOf(state, i, base);
        const line = el('div', 'line ' + (i === state.active ? 'cur' : 'other'));
        line.dataset.group = String(i);
        if (awaiting && i !== state.active && E.groupValue(state, i) !== null) line.classList.add('pick');

        const txt = el('span', 'txt');
        if (L.kind === 'expr') {
          for (const p of L.parts) {
            if (p.t === 'op') {
              txt.appendChild(el('span', 'op', p.text));
            } else if (base === 'bin') {
              const num = el('span', 'num');
              p.text.split(' ').forEach((nib) => num.appendChild(el('span', 'nib', nib)));
              txt.appendChild(num);
            } else {
              txt.appendChild(el('span', 'num', base === 'dec' ? p.text.replace('-', '−') : p.text));
            }
          }
        } else {
          txt.classList.add(L.kind);
          txt.textContent = L.text;
        }
        if (i === state.active && base === state.base) txt.appendChild(el('i', 'caret'));

        line.appendChild(txt);
        lines.appendChild(line);
      });
    }

    widthChip.textContent = state.width + '-bit';
    digitKeys.forEach((k) => {
      k.disabled = !E.digitAllowed(Number(k.dataset.digit), state.base);
    });

    fitLines();
    save();
  }

  /** 每一行自動縮字到一行放得下；縮到下限還放不下就從左邊淡出 */
  function fitLines() {
    $$('.line', display).forEach((line) => {
      line.style.fontSize = '';
      line.classList.remove('clip');
      const txt = line.firstElementChild;
      const avail = line.clientWidth - 8; // 扣掉 padding
      if (!txt || avail <= 0) return;
      const w = txt.getBoundingClientRect().width;
      if (w <= avail) return;
      const base = parseFloat(getComputedStyle(line).fontSize);
      const fs = Math.max(MIN_FONT, Math.floor(((base * avail) / w) * 0.97 * 10) / 10);
      line.style.fontSize = fs + 'px';
      if (txt.getBoundingClientRect().width > avail + 0.5) line.classList.add('clip');
    });
  }

  /* ---------- 回饋 ---------- */
  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1400);
  }

  function shakeCurrent() {
    $$('.line.cur', display).forEach((l) => {
      l.classList.remove('shake');
      void l.offsetWidth; // restart animation
      l.classList.add('shake');
    });
  }

  function handle(result) {
    render();
    switch (result) {
      case 'overflow':
        toast(`Overflow：超出 ${state.width}-bit 範圍`);
        shakeCurrent();
        break;
      case 'divzero':
        toast('不能除以 0');
        shakeCurrent();
        break;
      case 'max':
        toast('最多 2 組');
        shakeCurrent();
        break;
    }
  }

  /* ---------- 按鍵 ---------- */
  function press(k) {
    let r = 'ignored';
    if (k.dataset.digit != null) r = E.inputDigit(state, Number(k.dataset.digit));
    else if (k.dataset.op) r = E.inputOp(state, k.dataset.op);
    else {
      switch (k.dataset.act) {
        case 'del': r = E.del(state); break;
        case 'ac': r = E.clearAll(state); break;
        case 'eq': r = E.equals(state); break;
        case 'neg': r = E.negate(state); break;
        case 'next': r = E.next(state); break;
      }
    }
    handle(r);
  }

  panel.addEventListener('click', (e) => {
    const k = e.target.closest('button.key');
    if (k && !k.disabled) press(k);
  });

  // 點 Hex / Dec / Bin 標籤切換輸入進制
  $$('.label', display).forEach((lb) =>
    lb.addEventListener('click', () => {
      E.setBase(state, lb.dataset.base);
      render();
    })
  );

  widthChip.addEventListener('click', (e) => {
    e.stopPropagation();
    E.cycleWidth(state);
    render();
    toast(`位元寬度：${state.width}-bit`);
  });

  /* ---------- 點選 / 長按顯示行 ---------- */
  let hold = null;

  function clearHold() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold.line.classList.remove('held');
    hold = null;
  }

  display.addEventListener('pointerdown', (e) => {
    const line = e.target.closest('.line');
    if (!line) return;
    clearHold();
    hold = {
      line,
      g: Number(line.dataset.group),
      base: line.closest('.row').dataset.base,
      t: performance.now(),
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => line.classList.add('held'), 160),
    };
  });

  display.addEventListener('pointermove', (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) clearHold();
  });

  display.addEventListener('pointerup', () => {
    if (!hold) return;
    const h = hold;
    clearHold();
    if (performance.now() - h.t >= LONG_PRESS_MS) {
      copyLine(h.g, h.base, h.line);
      return;
    }
    const r = E.tapGroup(state, h.g);
    if (r !== 'ignored') render();
  });

  display.addEventListener('pointercancel', clearHold);
  // Android 長按會先觸發 contextmenu（iPhone 不會）：擋掉選單，直接在這裡複製
  display.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (hold && performance.now() - hold.t >= 300) {
      const h = hold;
      clearHold();
      copyLine(h.g, h.base, h.line);
    }
  });

  function copyLine(i, base, line) {
    if (i >= state.groups.length) return;
    const text = E.lineOf(state, i, base).copy;
    const done = (ok) => {
      toast(ok ? `已複製 ${text}` : '無法複製');
      if (ok && line.isConnected) {
        line.classList.add('copied');
        setTimeout(() => line.classList.remove('copied'), 500);
      }
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => done(true), () => done(legacyCopy(text)));
    } else {
      done(legacyCopy(text));
    }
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

  /* ---------- Tabs ---------- */
  const TAB_KEY = 'calc.tab';

  function showTab(name) {
    if (!$(`.tab[data-tab="${name}"]`)) name = 'cal';
    $$('.tab').forEach((t) => t.classList.toggle('is-on', t.dataset.tab === name));
    $$('.panel').forEach((p) => (p.hidden = p.dataset.panel !== name));
    try {
      localStorage.setItem(TAB_KEY, name);
    } catch (e) {}
    if (name === 'digits') requestAnimationFrame(fitLines);
    document.dispatchEvent(new CustomEvent('tabchange', { detail: name }));
  }

  $$('.tab').forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.tab)));

  let startTab = 'cal';
  try {
    startTab = localStorage.getItem(TAB_KEY) || 'cal';
  } catch (e) {}
  showTab(startTab);

  /* ---------- 實體鍵盤（電腦上測試用） ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || panel.hidden) return;
    const k = e.key;
    let sel = null;
    if (/^[0-9a-fA-F]$/.test(k)) sel = `[data-digit="${parseInt(k, 16)}"]`;
    else if ('+-*/'.includes(k)) sel = `[data-op="${k}"]`;
    else if (k === 'Enter' || k === '=') sel = '[data-act="eq"]';
    else if (k === 'Backspace') sel = '[data-act="del"]';
    else if (k === 'Escape') sel = '[data-act="ac"]';
    else if (k === 'n' || k === 'N' || k === 'Tab') sel = '[data-act="next"]';
    if (!sel) return;
    const btn = $(sel, panel);
    if (!btn || btn.disabled) return;
    e.preventDefault();
    btn.classList.add('kbd');
    setTimeout(() => btn.classList.remove('kbd'), 110);
    press(btn);
  });

  // 讓 iOS Safari 的 :active 按下效果生效
  document.addEventListener('touchstart', () => {}, { passive: true });

  window.addEventListener('resize', () => requestAnimationFrame(fitLines));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitLines);

  render();

  /* ---------- PWA：離線快取 ---------- */
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // 測試用
  window.__calc = { get state() { return state; }, render };
})();
