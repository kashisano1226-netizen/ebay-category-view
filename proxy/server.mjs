import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { FileCache } from './lib/cache.mjs';
import { DailyLimit } from './lib/limit.mjs';
import { corsHeaders, isAllowedOrigin } from './lib/cors.mjs';
import { EbayClient } from './lib/ebay.mjs';
import { findDuplicates } from './lib/duplicates.mjs';
import { SellerStore } from './lib/growth.mjs';
import { feeFor, loadFees } from './lib/fees.mjs';
import { normalizeItem } from './lib/item.mjs';
import { JpPriceService, JpPricesClient } from './lib/jp-prices.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(root, '..', '..', '..');
const usageFile = path.join(root, 'data', 'usage.json');
const savedUsage = await readFile(usageFile, 'utf8').then(JSON.parse).catch(() => ({}));
let usageWrite = Promise.resolve();
const limit = new DailyLimit(Number(process.env.EBAY_DAILY_LIMIT || 3000), () => new Date(), savedUsage, state => {
  usageWrite = usageWrite.then(async () => { await mkdir(path.dirname(usageFile), { recursive: true }); await writeFile(usageFile, JSON.stringify(state), 'utf8'); }).catch(() => {});
});
const cache = new FileCache(path.join(root, '.cache'));
const jpUsageFile = path.join(root, 'data', 'jp-usage.json');
const savedJpUsage = await readFile(jpUsageFile, 'utf8').then(JSON.parse).catch(() => ({}));
let jpUsageWrite = Promise.resolve();
const jpLimit = new DailyLimit(Number(process.env.JP_PRICES_DAILY_LIMIT || 300), () => new Date(), savedJpUsage, state => {
  jpUsageWrite = jpUsageWrite.then(async () => { await mkdir(path.dirname(jpUsageFile), { recursive: true }); await writeFile(jpUsageFile, JSON.stringify(state), 'utf8'); }).catch(() => {});
}, '1日の国内価格検索上限に達しました。明日もう一度お試しください');
const jpClient = new JpPricesClient({
  envFile: process.env.JP_PRICES_ENV_FILE || path.join(repositoryRoot, '.env'),
  configFile: process.env.JP_PRICES_CONFIG_FILE || path.join(repositoryRoot, '副業', '国内仕入れ・国内販売', 'Amazon', 'scout', 'config.json'),
  referer: process.env.RAKUTEN_REFERER || ''
});
const jpPrices = new JpPriceService({
  client: jpClient,
  cache: new FileCache(path.join(root, '.cache', 'jp-prices')),
  limit: jpLimit,
  concurrency: 2
});
const sellerStore = new SellerStore(path.join(root, 'data', 'sellers.json'));
const fees = await loadFees(path.join(root, 'data', 'fees.json'));
const ebay = new EbayClient({ envFile: process.env.EBAY_ENV_FILE, limit });
const stockPaths = [
  { account: 'first', file: process.env.FIRST_STOCK_FILE || '' },
  { account: 'second', file: process.env.SECOND_STOCK_FILE || '' }
];
let active = 0; const waiting = [];
async function twoAtATime(fn) { if (active >= 2) await new Promise(resolve => waiting.push(resolve)); active++; try { return await fn(); } finally { active--; waiting.shift()?.(); } }
async function inventories() { return Promise.all(stockPaths.map(async x => ({ account: x.account, text: await readFile(x.file, 'utf8').catch(() => '') }))); }
async function duplicatesFor(input) {
  return findDuplicates({ title: input.title, gtin: input.gtins, mpn: input.mpn, jaTerms: input.jaTerms }, await inventories());
}
async function item(id) {
  if (!/^\d{9,15}$/.test(id)) throw Object.assign(new Error('商品IDが不正です'), { status: 400 });
  const hit = await cache.get(id); if (hit) return hit;
  return twoAtATime(async () => {
    const secondHit = await cache.get(id); if (secondHit) return secondHit;
    const raw = await ebay.getItem(id); const sellerName = raw.seller?.username;
    const growth = await sellerStore.record(sellerName, Number(raw.seller?.feedbackScore));
    const duplicates = await duplicatesFor({ title: raw.title, gtins: raw.gtin || raw.product?.gtins, mpn: raw.mpn || raw.product?.mpns?.[0] });
    return cache.set(id, normalizeItem(raw, feeFor(raw.categoryId || raw.leafCategoryIds?.[0], fees), duplicates, growth));
  });
}
function json(res, status, body, origin) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin) }); res.end(JSON.stringify(body)); }
async function bodyJson(req) { let text = ''; for await (const chunk of req) { text += chunk; if (text.length > 100000) throw Object.assign(new Error('要求が大きすぎます'), { status: 413 }); } return JSON.parse(text || '{}'); }

export function createServer({ jpPriceService = jpPrices } = {}) {
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin)) return json(res, 403, { error: 'この送信元は許可されていません' });
    if (req.method === 'OPTIONS') { res.writeHead(204, corsHeaders(origin)); return res.end(); }
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, ...limit.status(), jpPrices: jpLimit.status() }, origin);
      if (req.method === 'POST' && url.pathname === '/jp-prices') {
        const body = await bodyJson(req);
        const input = { jan: body.jan || '', mpn: body.mpn || '', query: body.query || '' };
        if (Object.values(input).some(value => typeof value !== 'string' || value.length > 100)) {
          throw Object.assign(new Error('検索データが不正です'), { status: 400 });
        }
        return json(res, 200, await jpPriceService.search(input), origin);
      }
      if (req.method === 'POST' && url.pathname === '/duplicates') {
        const body = await bodyJson(req);
        if (String(body.title || '').length > 500 || !Array.isArray(body.gtins || [])) throw Object.assign(new Error('照合データが不正です'), { status: 400 });
        return json(res, 200, await duplicatesFor(body), origin);
      }
      let m = url.pathname.match(/^\/item\/(\d+)$/); if (req.method === 'GET' && m) return json(res, 200, await item(m[1]), origin);
      m = url.pathname.match(/^\/seller\/([^/]+)\/growth$/); if (req.method === 'GET' && m) return json(res, 200, await sellerStore.growth(decodeURIComponent(m[1])), origin);
      if (req.method === 'POST' && url.pathname === '/items') { const body = await bodyJson(req); if (!Array.isArray(body.ids) || body.ids.length > 40) throw Object.assign(new Error('idsは最大40件です'), { status: 400 }); const results = await Promise.all(body.ids.map(async id => { try { return await item(String(id)); } catch (e) { return { legacyId: String(id), error: e.message }; } })); return json(res, 200, { items: results }, origin); }
      return json(res, 404, { error: '見つかりません' }, origin);
    } catch (e) { return json(res, e.status || 500, { error: e.message || '内部エラー' }, origin); }
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8790);
  createServer().listen(port, '127.0.0.1', () => console.log(`eBay Category View 中継: http://127.0.0.1:${port}`));
}
