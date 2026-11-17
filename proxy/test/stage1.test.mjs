import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const profit = require('../../extension/lib/profit.js');
const research = require('../../extension/lib/research.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const extensionDir = path.join(here, '..', '..', 'extension');
const config = JSON.parse(await readFile(path.join(extensionDir, 'profit-settings.json'), 'utf8'));
const sitesData = JSON.parse(await readFile(path.join(extensionDir, 'sites.json'), 'utf8'));

test('検索語はJAN、EAN、UPC、型番、短縮題名の順で選ぶ', () => {
  assert.deepEqual(research.chooseSearchTerm({ title: 'Camera', specifics: { JAN: '490-1234-567894', MPN: 'BX-52' } }), { term: '4901234567894', source: 'JAN' });
  assert.deepEqual(research.chooseSearchTerm({ title: 'Camera', specifics: { MPN: ' BX-52 ' } }), { term: 'BX-52', source: 'MPN' });
  const titleResult = research.chooseSearchTerm({ title: 'one '.repeat(30), specifics: {} });
  assert.equal(titleResult.source, 'TITLE');
  assert.ok(titleResult.term.length <= 80);
});

test('全サイト（12サイト＋フェリシモ公式）のURLを検索語をエンコードして生成する', () => {
  assert.equal(sitesData.sites.length, 13);
  assert.ok(sitesData.sites.every(site => site.verified === true));
  for (const site of sitesData.sites) {
    const built = research.buildSearchUrl(site.urlTemplate, 'ABC 123');
    assert.equal(new URL(built).protocol, 'https:');
    assert.match(built, /ABC%20123/);
  }
});

test('利益計算は別設定ファイルの値だけを使う', () => {
  const result = profit.calculateProfit({ salePriceUsd: 100, buyerShippingUsd: 20, purchaseYen: 5000, weightKg: '' }, config);
  const expectedRevenue = 120 * config.exchangeYenPerUsd;
  const expectedProfit = expectedRevenue * (1 - config.feeRate) - 5000 - config.shipping.fallbackYen - config.customsYen;
  assert.equal(result.revenueYen, expectedRevenue);
  assert.ok(Math.abs(result.profitYen - expectedProfit) < 1e-9);
  assert.equal(result.shippingSource, 'fallback');
});

test('重量表と係数が設定された場合は表引きする', () => {
  const shipping = profit.resolveShippingYen(1.2, { fallbackYen: 9999, weightCoefficient: 1.1, weightBands: [{ maxKg: 1, yen: 3000 }, { maxKg: 2, yen: 4000 }] });
  assert.deepEqual(shipping, { yen: 4400, source: 'weight-table' });
});

test('利益判定の境界は色だけでなく文字コードを返す', () => {
  const thresholds = config.judgment;
  assert.equal(profit.judgeProfit({ revenueYen: 10000, profitYen: 1500, profitWithRefundYen: 1680 }, thresholds).code, 'excellent');
  assert.equal(profit.judgeProfit({ revenueYen: 10000, profitYen: 500, profitWithRefundYen: 680 }, thresholds).code, 'review');
  assert.equal(profit.judgeProfit({ revenueYen: 10000, profitYen: 499, profitWithRefundYen: 679 }, thresholds).code, 'traffic');
  assert.equal(profit.judgeProfit({ revenueYen: 10000, profitYen: -200, profitWithRefundYen: -20 }, thresholds).code, 'loss');
});

test('表示価格のドル表記を読む', () => {
  assert.equal(research.parseUsd('US $1,234.56'), 1234.56);
  assert.equal(research.parseUsd('約 20,000 円'), null);
});
