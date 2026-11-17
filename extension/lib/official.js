(function (root) {
  'use strict';

  // 英語・日本語の語を、比べやすい形にそろえる（小文字・記号を空白に・連続空白を1つに）
  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/['’`´]/g, ' ')
      .replace(/[^a-z0-9぀-ヿ㐀-鿿]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // 題名と日本語ワードに、ブランドの語が入っている店だけを返す（一覧の順番のまま）
  function matchOfficialSites(title, japaneseQuery, entries) {
    const haystack = ' ' + normalize(title) + ' ' + normalize(japaneseQuery) + ' ';
    const list = Array.isArray(entries) ? entries : [];
    return list.filter((entry) => {
      const brand = entry && entry.brand ? entry.brand : {};
      const words = [...(brand.ja || []), ...(brand.en || [])].map(normalize).filter(Boolean);
      return words.some((word) => haystack.includes(' ' + word + ' ') || (/[^\x00-\x7f]/.test(word) && haystack.includes(word)));
    });
  }

  // 検索のURLを作る。{q} が無ければ、そのままのURLを返す。https 以外は返さない
  function buildOfficialUrl(template, query) {
    const text = String(template || '');
    if (!/^https:\/\//i.test(text)) return '';
    return text.includes('{q}') ? text.replace('{q}', encodeURIComponent(String(query || '').trim())) : text;
  }

  const RESALE = {
    ng: { label: '転売禁止', level: 'ng' },
    limit: { label: '点数制限あり', level: 'limit' },
    none: { label: '転売の明記なし', level: 'none' },
    unconfirmed: { label: '未確認（要原文確認）', level: 'unconfirmed' },
    unknown: { label: '規約未確認', level: 'unknown' }
  };

  function resaleInfo(value) {
    return RESALE[value] || RESALE.unknown;
  }

  const api = { normalize, matchOfficialSites, buildOfficialUrl, resaleInfo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EcvOfficial = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
