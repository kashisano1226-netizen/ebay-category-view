const ID_RE = /\|\s*((?:5)?[MS]-\d+)\s*\|/i;
const STRONG_MODEL_RE = /\b(?=[A-Z0-9/-]*\d)[A-Z0-9]+(?:[-/][A-Z0-9]+)+\b/gi;
const ALNUM_RE = /\b(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{3,}\b/g;
const normalize = (v) => String(v || '').trim().toUpperCase();

export function productKeys(item) {
  const gtins = Array.isArray(item.gtin) ? item.gtin : [item.gtin];
  const mpns = Array.isArray(item.mpn) ? item.mpn : [item.mpn];
  const strong = new Set([...gtins, ...mpns].filter(Boolean).map(normalize));
  for (const m of String(item.title || '').match(STRONG_MODEL_RE) || []) strong.add(normalize(m));
  const weak = new Set(String(item.title || '').match(ALNUM_RE) || []);
  for (const k of strong) weak.delete(k);
  return { strong: [...strong].filter(k => k.length >= 4), weak: [...weak].map(normalize) };
}

// 日本語の言葉（自動で作った日本語ワード）で、在庫リストの日本語の商品名と照合する。
// 色・サイズ・限定表現のような一般語だけでは当たらないよう、3語以上（語が3つ未満なら全部）が同じ行に入っていることを条件にする。
const GENERIC_JA = new Set(['セット', '限定', '黒', '茶', '白', '赤', '緑', '黄', 'ブルー', 'ピンク', 'グレー', 'ベージュ', 'ネイビー', 'オリーブ', 'キャメル', 'パープル', 'レギュラーサイズ', 'パスポートサイズ', 'カードサイズ', '日本限定', 'ミニ', '大', '小', '中']);
function findByJapanese(terms, inventories) {
  const words = [...new Set((Array.isArray(terms) ? terms : []).map((t) => String(t || '').trim()).filter((t) => t.length >= 2))];
  if (words.length < 2 || words.every((w) => GENERIC_JA.has(w))) return null;
  const need = Math.min(3, words.length);
  const matches = [];
  for (const { account, text = '' } of inventories) for (const line of text.split(/\r?\n/)) {
    const id = line.match(ID_RE)?.[1]; if (!id) continue;
    const hit = words.filter((w) => line.includes(w));
    if (hit.length >= need && hit.some((w) => !GENERIC_JA.has(w))) matches.push({ account, id, line: line.slice(0, 120), basis: `日本語${hit.join('+')}`, weak: true });
  }
  return { status: matches.length ? 'duplicate' : 'none', matches, byJapanese: true };
}

export function findDuplicates(item, inventories = []) {
  const keys = productKeys(item);
  if (!keys.strong.length && !keys.weak.length) return findByJapanese(item.jaTerms, inventories) || { status: 'unknown', matches: [] };
  const matches = [];
  for (const { account, text = '' } of inventories) for (const line of text.split(/\r?\n/)) {
    const id = line.match(ID_RE)?.[1]; if (!id) continue;
    const upper = normalize(line);
    let basis = keys.strong.find(k => upper.includes(k)); let weak = false;
    if (!basis) { basis = keys.weak.find(k => upper.includes(k)); weak = Boolean(basis); }
    if (basis) matches.push({ account, id, line: line.slice(0, 120), basis: `${weak ? '英数字' : '型番/JAN'}${basis}`, ...(weak ? { weak: true } : {}) });
  }
  return { status: matches.length ? 'duplicate' : 'none', matches };
}
