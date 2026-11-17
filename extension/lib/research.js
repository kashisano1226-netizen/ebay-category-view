(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EcvResearch = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EMPTY_VALUES = /^(?:does not apply|not applicable|n\/a|none|不明|なし|該当なし)$/i;

  function clean(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function validValue(value) {
    const result = clean(value);
    return result && !EMPTY_VALUES.test(result) ? result : '';
  }

  function normalizeGtin(value) {
    const digits = clean(value).replace(/[^0-9]/g, '');
    return /^\d{8,14}$/.test(digits) ? digits : '';
  }

  function shortenTitle(title, maxLength = 80) {
    const text = clean(title);
    if (text.length <= maxLength) return text;
    const slice = text.slice(0, maxLength + 1);
    const lastSpace = slice.lastIndexOf(' ');
    return (lastSpace >= Math.floor(maxLength * 0.6) ? slice.slice(0, lastSpace) : text.slice(0, maxLength)).trim();
  }

  function normalizeQueryText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\u2018\u2019'`]/g, '')
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .replace(/\s*-\s*/g, '-')
      .replace(/[^\p{L}\p{N}-]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function dictionaryTerms(dict) {
    if (!dict || !Array.isArray(dict.terms)) return [];
    return dict.terms
      .map((term, index) => ({
        en: normalizeQueryText(term?.en),
        ja: clean(term?.ja),
        index
      }))
      .filter(term => term.en && term.ja)
      .map(term => ({ ...term, words: term.en.split(' ') }))
      .sort((a, b) => b.words.length - a.words.length || b.en.length - a.en.length || a.index - b.index);
  }

  function isModelLike(word) {
    if (/^\d{5,}$/.test(word)) return true;
    if (word.includes('-') && /[a-z0-9]/i.test(word)) return true;
    return /[a-z]/i.test(word) && /\d/.test(word);
  }

  function toJapaneseQuery(title, dict) {
    const normalized = normalizeQueryText(title);
    if (!normalized) return null;

    const words = normalized.split(' ');
    const terms = dictionaryTerms(dict);
    const excluded = new Set([
      'new', 'brand', 'japan', 'japanese', 'from', 'free', 'shipping',
      'authentic', 'genuine', 'rare', 'original', 'item', 'ebay', 'fast', 'swimming'
    ]);
    const results = [];
    const seen = new Set();
    const add = value => {
      if (!value || seen.has(value)) return;
      seen.add(value);
      results.push(value);
    };

    for (let position = 0; position < words.length;) {
      const match = terms.find(term =>
        term.words.length <= words.length - position &&
        term.words.every((word, offset) => words[position + offset] === word)
      );
      if (match) {
        add(match.ja);
        position += match.words.length;
        continue;
      }

      const word = words[position];
      if (!excluded.has(word)) {
        if (isModelLike(word) || /[^\x00-\x7f]/.test(word)) add(word);
      }
      position += 1;
    }

    return results.length ? results.join(' ') : null;
  }

  function entriesFor(specifics, names) {
    const wanted = new Set(names.map(name => name.toUpperCase()));
    return Object.entries(specifics || {}).filter(([key]) => wanted.has(clean(key).replace(/:$/, '').toUpperCase()));
  }

  function chooseSearchTerm({ title = '', specifics = {} } = {}) {
    for (const names of [['JAN'], ['EAN'], ['UPC']]) {
      for (const [, value] of entriesFor(specifics, names)) {
        const gtin = normalizeGtin(value);
        if (gtin) return { term: gtin, source: names[0] };
      }
    }
    for (const names of [['MPN'], ['MANUFACTURER PART NUMBER'], ['MODEL'], ['MODEL NUMBER']]) {
      for (const [, value] of entriesFor(specifics, names)) {
        const model = validValue(value);
        if (model) return { term: model, source: names[0] };
      }
    }
    return { term: shortenTitle(title), source: 'TITLE' };
  }

  function buildSearchUrl(template, query) {
    const value = clean(query);
    if (!value) return '';
    const url = String(template || '').replace('{q}', encodeURIComponent(value));
    if (!/^https:\/\//i.test(url)) throw new TypeError('検索URLはhttpsのみ使えます');
    return url;
  }

  function parseUsd(text) {
    const match = clean(text).match(/(?:US\s*)?\$\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    return match ? Number(match[1].replace(/,/g, '')) : null;
  }

  return { buildSearchUrl, chooseSearchTerm, normalizeGtin, parseUsd, shortenTitle, toJapaneseQuery };
}));
