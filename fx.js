/*
 * fx.js — 貨幣轉換：幣別清單、抓匯率、換算、格式
 *
 * 匯率一律存成「1 USD = 多少該幣別」。
 *   - 法幣：ExchangeRate-API 開放端點（open.er-api.com），每天更新
 *   - 全部 14 種（含黃金 XAU、BTC）：fawazahmed0/exchange-api，每天更新；也當法幣備援
 *   - BTC：CoinGecko 即時價（備援 Binance BTCUSDT）
 */
(function (root) {
  'use strict';

  // c: 代碼, n: 名稱, f: 圖示, d: 顯示小數位
  const CURRENCIES = [
    { c: 'USD', n: '美元', f: '🇺🇸', d: 2 },
    { c: 'TWD', n: '新台幣', f: '🇹🇼', d: 2 },
    { c: 'JPY', n: '日圓', f: '🇯🇵', d: 0 },
    { c: 'KRW', n: '韓元', f: '🇰🇷', d: 0 },
    { c: 'EUR', n: '歐元', f: '🇪🇺', d: 2 },
    { c: 'XAU', n: '黃金', f: '🥇', d: 4, u: '盎司' }, // 1 XAU = 1 金衡盎司
    { c: 'BTC', n: '比特幣', f: '₿', d: 8 },
    { c: 'GBP', n: '英鎊', f: '🇬🇧', d: 2 },
    { c: 'CNY', n: '人民幣', f: '🇨🇳', d: 2 },
    { c: 'HKD', n: '港幣', f: '🇭🇰', d: 2 },
    { c: 'AUD', n: '澳幣', f: '🇦🇺', d: 2 },
    { c: 'NZD', n: '紐西蘭幣', f: '🇳🇿', d: 2 },
    { c: 'CAD', n: '加幣', f: '🇨🇦', d: 2 },
    { c: 'CHF', n: '瑞士法郎', f: '🇨🇭', d: 2 },
  ];
  const BY = {};
  CURRENCIES.forEach((x) => (BY[x.c] = x));
  const FIAT = CURRENCIES.map((x) => x.c).filter((c) => c !== 'XAU' && c !== 'BTC');

  const SRC = {
    fawaz: [
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
      'https://latest.currency-api.pages.dev/v1/currencies/usd.json',
    ],
    er: 'https://open.er-api.com/v6/latest/USD',
    coingecko: 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_last_updated_at=true',
    binance: 'https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT',
  };

  // 每日更新的來源 3 小時內不重抓；BTC 1 分鐘內不重抓
  const DAILY_TTL = 3 * 3600e3;
  const BTC_TTL = 60e3;

  /* ---------- 換算與格式 ---------- */

  function convert(amount, from, to, rates) {
    if (amount === null || !rates || !(rates[from] > 0) || !(rates[to] > 0)) return null;
    if (from === to) return amount;
    return (amount / rates[from]) * rates[to];
  }

  /** 1 from = ? to */
  function unitRate(from, to, rates) {
    return convert(1, from, to, rates);
  }

  function decimals(code) {
    return BY[code] ? BY[code].d : 2;
  }

  /** 金額 → 「4,086,764.70」；法幣固定小數位，XAU / BTC 去掉尾端 0 */
  function formatAmount(v, code) {
    if (v === null || !isFinite(v)) return '—';
    const d = decimals(code);
    const fixed = d <= 2;
    let s = Math.abs(v).toLocaleString('en-US', {
      minimumFractionDigits: fixed ? d : 0,
      maximumFractionDigits: d,
    });
    if (!fixed && v !== 0 && Number(s.replace(/,/g, '')) === 0) {
      // 小到四捨五入變 0 會誤導 → 改用科學記號
      s = Math.abs(v).toExponential(3).replace('e', 'E');
    }
    const isZero = Number(s.replace(/,/g, '').replace('E', 'e')) === 0;
    return (v < 0 && !isZero ? '−' : '') + s;
  }

  /** 複製用：不含千分位的數字 */
  function plainAmount(v, code) {
    if (v === null || !isFinite(v)) return '';
    const d = decimals(code);
    let s = v.toFixed(d);
    if (s.includes('.')) s = s.replace(/\.?0+$/, '');
    return s === '-0' ? '0' : s;
  }

  /** 把數值變成可以繼續編輯的按鍵 token（切換輸入列用） */
  function tokensFromValue(v, code) {
    if (v === null || !isFinite(v) || Math.abs(v) >= 1e21) return [];
    const s = plainAmount(Math.abs(v), code);
    if (!s || s === '0') return [];
    const toks = s.split('');
    if (v < 0) toks.unshift('neg');
    return toks;
  }

  /** 輸入算式加上千分位：123654 → 123,654（小數部分不加） */
  function groupDigits(text) {
    return text.replace(/(\d+)(\.\d*)?/g, (m, i, f) => i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f || ''));
  }

  /* ---------- 匯率 ---------- */

  function complete(cache) {
    return !!cache && CURRENCIES.every((x) => cache.rates && cache.rates[x.c] > 0);
  }

  /**
   * 把各來源的回應合併進舊的快取
   * fz: fawazahmed0 JSON, er: open.er-api JSON, btc: {price, t, src}
   */
  function merge(prev, fz, er, btc, now) {
    const rates = Object.assign({}, prev && prev.rates);
    const meta = Object.assign({}, prev && prev.meta);
    let got = false;

    if (fz && fz.usd) {
      CURRENCIES.forEach((x) => {
        const v = Number(fz.usd[x.c.toLowerCase()]);
        if (v > 0) rates[x.c] = v;
      });
      meta.fzDate = fz.date || meta.fzDate;
      meta.dailyFetched = now;
      got = true;
    }
    if (er && er.result === 'success' && er.rates) {
      FIAT.forEach((c) => {
        const v = Number(er.rates[c]);
        if (v > 0) rates[c] = v;
      });
      meta.fiatTime = er.time_last_update_unix ? er.time_last_update_unix * 1000 : Date.parse(er.time_last_update_utc);
      meta.fiatSrc = 'ExchangeRate-API';
      meta.dailyFetched = now;
      got = true;
    } else if (fz && fz.usd) {
      meta.fiatTime = Date.parse((fz.date || '') + 'T00:00:00Z');
      meta.fiatSrc = 'fawazahmed0';
    }
    if (btc && btc.price > 0) {
      rates.BTC = 1 / btc.price;
      meta.btcTime = btc.t;
      meta.btcSrc = btc.src;
      meta.btcFetched = now;
      got = true;
    } else if (fz && fz.usd && fz.usd.btc > 0) {
      meta.btcTime = Date.parse((fz.date || '') + 'T00:00:00Z');
      meta.btcSrc = 'fawazahmed0';
    }
    rates.USD = 1;
    if (!got) return prev || null;
    return { v: 1, rates, meta, fetchedAt: now };
  }

  async function getJSON(url, ms) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), ms || 8000) : 0;
    try {
      const r = await fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function first(fns) {
    for (const fn of fns) {
      try {
        const v = await fn();
        if (v) return v;
      } catch (e) {}
    }
    return null;
  }

  /** 抓匯率；force = 使用者手動更新 */
  async function fetchRates(prev, force) {
    const now = Date.now();
    const meta = (prev && prev.meta) || {};
    const needDaily = force || !complete(prev) || !meta.dailyFetched || now - meta.dailyFetched > DAILY_TTL;
    const needBtc = force || !meta.btcFetched || now - meta.btcFetched > BTC_TTL;
    if (!needDaily && !needBtc) return prev;

    const [fz, er, btc] = await Promise.all([
      needDaily ? first(SRC.fawaz.map((u) => () => getJSON(u).then((j) => (j && j.usd ? j : null)))) : null,
      needDaily ? first([() => getJSON(SRC.er).then((j) => (j && j.result === 'success' ? j : null))]) : null,
      needBtc
        ? first([
            () =>
              getJSON(SRC.coingecko).then((j) => {
                const p = Number(j.bitcoin.usd);
                return p > 0 ? { price: p, t: j.bitcoin.last_updated_at ? j.bitcoin.last_updated_at * 1000 : now, src: 'CoinGecko' } : null;
              }),
            () =>
              getJSON(SRC.binance).then((j) => {
                const p = Number(j.price);
                return p > 0 ? { price: p, t: now, src: 'Binance' } : null;
              }),
          ])
        : null,
    ]);
    const fetched = !!(fz || er || btc);
    const next = merge(prev, fz, er, btc, now);
    return next && fetched ? next : prev ? Object.assign({}, prev, { failedAt: now }) : null;
  }

  const api = {
    CURRENCIES,
    BY,
    FIAT,
    SRC,
    convert,
    unitRate,
    decimals,
    formatAmount,
    plainAmount,
    tokensFromValue,
    groupDigits,
    complete,
    merge,
    fetchRates,
  };
  root.FX = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
