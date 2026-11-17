import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FileCache } from '../lib/cache.mjs';
import { DailyLimit } from '../lib/limit.mjs';
import {
  cleanResultUrl,
  JpPriceService,
  JpPricesClient,
  mergePriceResults,
  normalizeRakutenResponse,
  normalizeYahooResponse
} from '../lib/jp-prices.mjs';

const rakutenSample = {
  Items: [
    { shopName: '同じ店', itemName: '新品 ノート', itemPrice: 120, postageFlag: 0, availability: 1, itemUrl: 'https://example.test/item?rafcid=tracking' },
    { shopName: 'セット店', itemName: 'ノート 5個セット', itemPrice: 300, postageFlag: 1, availability: '1', itemUrl: 'https://example.test/set' },
    { shopName: '中古店', itemName: '中古 ノート', itemPrice: 10, postageFlag: 0, availability: 1, itemUrl: 'https://example.test/used' },
    { shopName: '在庫なし店', itemName: '新品 ノート', itemPrice: 20, postageFlag: 0, availability: 0, itemUrl: 'https://example.test/out' }
  ]
};

const yahooSample = {
  hits: [
    { seller: { name: '同じ店' }, name: '新品 ノート', price: 100, inStock: true, priceLabel: { shippingPrice: 20 }, url: 'https://shopping.example.test/a' },
    { seller: { name: '別の店' }, name: '新品 ノート', price: 150, inStock: true, priceLabel: { shippingPrice: 50 }, url: 'https://shopping.example.test/b' },
    { seller: { name: '予約店' }, name: '予約 ノート', price: 30, inStock: true, url: 'https://shopping.example.test/reserve' },
    { seller: { name: '在庫なし店2' }, name: '新品 ノート', price: 40, inStock: false, url: 'https://shopping.example.test/out' }
  ]
};

test('楽天・Yahooの応答を共通形にし、新品・在庫ありだけを安い順で店重複なしにする', () => {
  const rakuten = normalizeRakutenResponse(rakutenSample);
  const yahoo = normalizeYahooResponse(yahooSample);
  const results = mergePriceResults(rakuten, yahoo);
  assert.deepEqual(results.map(item => item.total), [120, 200, 300]);
  assert.equal(new Set(results.map(item => item.shop)).size, 3);
  assert.equal(results.some(item => /中古|予約/.test(item.title)), false);
  assert.equal(results.every(item => item.inStock), true);
  assert.equal(results.find(item => item.shop === 'セット店').quantityWarning, true);
  assert.equal(results.find(item => item.shop === 'セット店').shipping, null);
});

test('楽天リンクの追跡パラメータを外す', () => {
  assert.equal(cleanResultUrl('https://example.test/item?rafcid=abc&utm_source=x'), 'https://example.test/item');
  assert.equal(cleanResultUrl('http://example.test/item'), '');
});

test('クライアントは作り物の応答だけを使い、JANを優先する', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ecv-jp-'));
  const envFile = path.join(directory, 'mock.env');
  const configFile = path.join(directory, 'config.json');
  const dummyValues = ['dummy-rakuten-id', 'dummy-access-marker', 'dummy-yahoo-id'];
  await writeFile(envFile, `RAKUTEN_APP_ID=${dummyValues[0]}\nRAKUTEN_ACCESS_KEY=${dummyValues[1]}\nYAHOO_CLIENT_ID=${dummyValues[2]}\n`);
  await writeFile(configFile, JSON.stringify({ referer: 'https://registered.example.test' }));
  const calls = [];
  const fakeFetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return String(url).includes('rakuten')
      ? { ok: true, status: 200, json: async () => rakutenSample }
      : { ok: true, status: 200, json: async () => yahooSample };
  };
  try {
    const client = new JpPricesClient({ envFile, configFile, fetchImpl: fakeFetch });
    const output = await client.search({ jan: '4901234567894', mpn: 'MODEL-1', query: '日本語 ノート' });
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /keyword=4901234567894/);
    assert.match(calls[1].url, /jan_code=4901234567894/);
    const publicOutput = JSON.stringify(output);
    for (const value of dummyValues) assert.equal(publicOutput.includes(value), false);
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('鍵不足と429は安全な日本語エラーになり、429を再試行しない', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ecv-jp-'));
  const envFile = path.join(directory, 'mock.env');
  const configFile = path.join(directory, 'config.json');
  await writeFile(configFile, JSON.stringify({ referer: 'https://registered.example.test' }));
  try {
    await writeFile(envFile, 'RAKUTEN_APP_ID=dummy-only\n');
    const missing = new JpPricesClient({ envFile, configFile, fetchImpl: async () => assert.fail('通信してはいけない') });
    await assert.rejects(() => missing.search({ query: 'ノート' }), error => error.status === 503 && /鍵が不足/.test(error.message));

    await writeFile(envFile, 'RAKUTEN_APP_ID=dummy-a\nRAKUTEN_ACCESS_KEY=dummy-b\nYAHOO_CLIENT_ID=dummy-c\n');
    let calls = 0;
    const limited = new JpPricesClient({
      envFile,
      configFile,
      fetchImpl: async () => { calls += 1; return { ok: false, status: 429, json: async () => ({}) }; }
    });
    await assert.rejects(() => limited.search({ query: 'ノート' }), error => error.status === 429 && /429/.test(error.message));
    assert.equal(calls, 1);
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('24時間キャッシュは検索回数を増やさず、異なる検索は日次上限で止まる', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ecv-jp-cache-'));
  let now = Date.parse('2026-10-23T00:00:00Z');
  let clientCalls = 0;
  const service = new JpPriceService({
    client: { search: async () => { clientCalls += 1; return []; } },
    cache: new FileCache(directory, 24 * 60 * 60 * 1000, () => now),
    limit: new DailyLimit(1, () => new Date(now), {}, () => {}, '1日の国内価格検索上限に達しました'),
    now: () => now
  });
  try {
    const first = await service.search({ query: 'ノート' });
    const second = await service.search({ query: 'ノート' });
    assert.equal(first.cached, false);
    assert.equal(second.cached, true);
    assert.equal(clientCalls, 1);
    await assert.rejects(() => service.search({ query: 'ペン' }), /国内価格検索上限/);
    assert.equal(clientCalls, 1);
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('国内価格検索の同時実行は2件まで', async () => {
  let active = 0;
  let maximum = 0;
  const releases = [];
  const client = { search: async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await new Promise(resolve => releases.push(resolve));
    active -= 1;
    return [];
  } };
  const cache = { get: async () => null, set: async (_key, value) => value };
  const service = new JpPriceService({ client, cache, limit: new DailyLimit(10), concurrency: 2 });
  const searches = [1, 2, 3].map(number => service.search({ query: `商品${number}` }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(maximum, 2);
  releases.splice(0).forEach(resolve => resolve());
  await new Promise(resolve => setImmediate(resolve));
  releases.splice(0).forEach(resolve => resolve());
  await Promise.all(searches);
  assert.equal(maximum, 2);
});
