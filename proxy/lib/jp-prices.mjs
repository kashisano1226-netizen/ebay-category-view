import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const RAKUTEN_ENDPOINT = 'https://openapi.rakuten.co.jp/ichibams/api/IchibaItem/Search/20260701';
const YAHOO_ENDPOINT = 'https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch';
const EXCLUDED_TITLE = /(中古|訳あり|予約|取り寄せ|入荷待ち)/i;
const QUANTITY_TITLE = /(セット|個|箱|box|まとめ)/i;
const TRACKING_PARAMETERS = new Set([
  'rafcid', 'scid', 's-id', 'affiliate_id', 'affid', 'utm_source', 'utm_medium',
  'utm_campaign', 'utm_term', 'utm_content'
]);

function httpError(message, status = 500) {
  return Object.assign(new Error(message), { status });
}

function parseEnv(text) {
  const entries = [];
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const index = line.indexOf('=');
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

function finiteYen(value) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
}

function isInStock(value) {
  if (value == null || value === '') return true;
  if (typeof value === 'string') return !/^(?:0|false|no|out[_ -]?of[_ -]?stock)$/i.test(value.trim());
  return value !== false && value !== 0;
}

export function cleanResultUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:') return '';
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMETERS.has(key.toLowerCase())) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return '';
  }
}

function commonOffer({ source, shop, title, price, shipping, inStock, url }) {
  const normalizedPrice = finiteYen(price);
  if (normalizedPrice == null) return null;
  const normalizedShipping = finiteYen(shipping);
  return {
    source,
    shop: String(shop || '名称不明').trim() || '名称不明',
    title: String(title || '').trim(),
    price: normalizedPrice,
    shipping: normalizedShipping,
    total: normalizedPrice + (normalizedShipping ?? 0),
    inStock: isInStock(inStock),
    url: cleanResultUrl(url),
    quantityWarning: QUANTITY_TITLE.test(String(title || ''))
  };
}

export function normalizeRakutenResponse(payload, { conditionNew = true } = {}) {
  const items = Array.isArray(payload?.Items) ? payload.Items : [];
  return items.map(entry => entry?.Item || entry).map(item => commonOffer({
    source: '楽天',
    shop: item?.shopName,
    title: item?.itemName,
    price: item?.itemPrice,
    shipping: finiteYen(item?.postageFlag) === 0 ? 0 : null,
    inStock: item?.availability,
    url: item?.itemUrl
  })).filter(item => item && item.inStock && (!conditionNew || !EXCLUDED_TITLE.test(item.title)));
}

export function normalizeYahooResponse(payload, { conditionNew = true } = {}) {
  const hits = Array.isArray(payload?.hits) ? payload.hits : [];
  return hits.map(hit => {
    const shippingText = [hit?.shipping?.name, hit?.shipping?.code, hit?.priceLabel?.fixedPrice]
      .filter(value => value != null).join(' ');
    let shipping = finiteYen(hit?.priceLabel?.shippingPrice);
    if (shipping == null && /送料無料/.test(shippingText)) shipping = 0;
    return commonOffer({
      source: 'Yahoo',
      shop: hit?.seller?.name,
      title: hit?.name,
      price: hit?.price,
      shipping,
      inStock: hit?.inStock,
      url: hit?.url
    });
  }).filter(item => item && item.inStock && (!conditionNew || !EXCLUDED_TITLE.test(item.title)));
}

function normalizedShop(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function mergePriceResults(...groups) {
  const sorted = groups.flat().filter(Boolean).sort((a, b) =>
    a.total - b.total || a.price - b.price || a.source.localeCompare(b.source, 'ja')
  );
  const shops = new Set();
  const results = [];
  for (const item of sorted) {
    const shop = normalizedShop(item.shop);
    if (!shop || shops.has(shop)) continue;
    shops.add(shop);
    results.push(item);
    if (results.length === 3) break;
  }
  return results;
}

async function responseJson(fetchImpl, provider, url, options = {}) {
  let response;
  try {
    response = await fetchImpl(url, options);
  } catch {
    throw httpError(`${provider}への通信に失敗しました`, 502);
  }
  if (response.status === 429) throw httpError(`${provider}の利用制限（429）に達しました。時間をおいてください`, 429);
  if (!response.ok) throw httpError(`${provider} APIでエラーが発生しました（HTTP ${response.status}）`, 502);
  try {
    return await response.json();
  } catch {
    throw httpError(`${provider}の応答を読み取れませんでした`, 502);
  }
}

export class JpPricesClient {
  constructor({ envFile, configFile, referer = '', fetchImpl = fetch } = {}) {
    this.envFile = envFile;
    this.configFile = configFile;
    this.referer = referer;
    this.fetch = fetchImpl;
  }

  async settings() {
    let env;
    try {
      env = parseEnv(await readFile(this.envFile, 'utf8'));
    } catch {
      throw httpError('国内価格APIの鍵を読めません。設定ファイルを確認してください', 503);
    }
    if (!env.RAKUTEN_APP_ID || !env.RAKUTEN_ACCESS_KEY || !env.YAHOO_CLIENT_ID) {
      throw httpError('国内価格APIの鍵が不足しています', 503);
    }
    let referer = String(this.referer || '').trim();
    if (!referer) {
      try {
        const config = JSON.parse(await readFile(this.configFile, 'utf8'));
        referer = String(config?.referer || '').trim();
      } catch {
        // 下の共通エラーにまとめ、ファイル内容やパスは応答へ出さない。
      }
    }
    if (!/^https?:\/\//i.test(referer)) throw httpError('楽天の設定が足りません（referer）', 503);
    return { env, referer };
  }

  async search({ jan = '', mpn = '', query = '', conditionNew = true } = {}) {
    const clean = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const input = { jan: clean(jan).replace(/\D/g, ''), mpn: clean(mpn), query: clean(query), conditionNew: conditionNew !== false };
    const rakutenKeyword = input.jan || input.mpn || input.query;
    const yahooQuery = input.query || input.mpn;
    if (!rakutenKeyword || (!input.jan && !yahooQuery)) throw httpError('JAN・型番・日本語ワードのいずれかを入力してください', 400);

    const { env, referer } = await this.settings();
    const rakutenUrl = new URL(RAKUTEN_ENDPOINT);
    rakutenUrl.search = new URLSearchParams({
      applicationId: env.RAKUTEN_APP_ID,
      keyword: rakutenKeyword,
      hits: '20',
      sort: '+itemPrice',
      formatVersion: '2',
      availability: '1'
    }).toString();
    const rakutenPayload = await responseJson(this.fetch, '楽天', rakutenUrl, {
      headers: { accessKey: env.RAKUTEN_ACCESS_KEY, Referer: referer, Origin: referer }
    });

    const yahooUrl = new URL(YAHOO_ENDPOINT);
    const yahooParams = { appid: env.YAHOO_CLIENT_ID, sort: '+price', results: '20', condition: 'new', in_stock: 'true' };
    if (input.jan) yahooParams.jan_code = input.jan;
    else yahooParams.query = yahooQuery;
    yahooUrl.search = new URLSearchParams(yahooParams).toString();
    const yahooPayload = await responseJson(this.fetch, 'Yahoo', yahooUrl);

    return mergePriceResults(
      normalizeRakutenResponse(rakutenPayload, input),
      normalizeYahooResponse(yahooPayload, input)
    );
  }
}

export function jpPriceCacheKey(input = {}) {
  const canonical = JSON.stringify({
    jan: String(input.jan || '').replace(/\D/g, '').slice(0, 14),
    mpn: String(input.mpn || '').trim().slice(0, 100),
    query: String(input.query || '').replace(/\s+/g, ' ').trim().slice(0, 100),
    conditionNew: input.conditionNew !== false
  });
  return `jp-${createHash('sha256').update(canonical).digest('hex')}`;
}

export class JpPriceService {
  constructor({ client, cache, limit, now = () => Date.now(), concurrency = 2 }) {
    this.client = client;
    this.cache = cache;
    this.limit = limit;
    this.now = now;
    this.concurrency = concurrency;
    this.active = 0;
    this.waiting = [];
  }

  async runLimited(task) {
    if (this.active >= this.concurrency) await new Promise(resolve => this.waiting.push(resolve));
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }

  async search(input = {}) {
    const key = jpPriceCacheKey(input);
    const hit = await this.cache.get(key);
    if (hit) return { ...hit, cached: true };
    return this.runLimited(async () => {
      const secondHit = await this.cache.get(key);
      if (secondHit) return { ...secondHit, cached: true };
      this.limit.consume();
      const items = await this.client.search({ ...input, conditionNew: true });
      const value = { items, searchedAt: new Date(this.now()).toISOString() };
      await this.cache.set(key, value);
      return { ...value, cached: false };
    });
  }
}
