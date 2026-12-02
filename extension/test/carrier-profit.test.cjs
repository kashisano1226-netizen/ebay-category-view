const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const profit = require('../lib/profit.js');
const rates = require('../carrier-rates.json');
const baseConfig = require('../profit-settings.json');
const manifest = require('../manifest.json');

const fedexMdPath = path.resolve(__dirname, '../../../../副業/ebay 2nd account/配送料金表/SpeedPAK_via_FedEx_JP.md');
const dhlMdPath = path.resolve(__dirname, '../../../../副業/ebay 2nd account/配送料金表/SpeedPAK_via_DHL_JP.md');
// 元の料金表MDは非公開フォルダにあるため、無い環境(公開版)では照合テストを飛ばす
const mdSkip = !(fs.existsSync(fedexMdPath) && fs.existsSync(dhlMdPath)) && '元の料金表MDが無いため省略';

function valuesAtLine(source, lineNumber) {
  return source.split(/\r?\n/)[lineNumber - 1].split('|').slice(1, -1)
    .map(value => Number(value.trim().replaceAll(',', '')));
}

function rateAt(bands, weight) {
  return bands.find(band => band.maxKg === weight)?.yen;
}

function config({ fuel = 52, peak = 0 } = {}) {
  const copy = structuredClone(baseConfig);
  copy.fuelSurcharge.fedex.percent = fuel;
  copy.fuelSurcharge.dhl.percent = fuel;
  copy.peakSurcharge.fedex = peak;
  copy.peakSurcharge.dhl = peak;
  return copy;
}

test('FedEx E/F の先頭・途中・末尾が元MDのICP表と一致する', { skip: mdSkip }, () => {
  const md = fs.readFileSync(fedexMdPath, 'utf8');
  for (const [line, weight] of [[1221, 0.5], [1329, 30], [1426, 68]]) {
    const row = valuesAtLine(md, line);
    assert.equal(rateAt(rates.fedex.services.icp.E, weight), row[3]);
    assert.equal(rateAt(rates.fedex.services.icp.F, weight), row[4]);
  }
});

test('FedEx E/F の先頭・途中・末尾が元MDのIP表と一致する', { skip: mdSkip }, () => {
  const md = fs.readFileSync(fedexMdPath, 'utf8');
  for (const [line, weight] of [[1768, 0.5], [1874, 30], [1975, 68]]) {
    const row = valuesAtLine(md, line);
    assert.equal(rateAt(rates.fedex.services.ip.E, weight), row[3]);
    assert.equal(rateAt(rates.fedex.services.ip.F, weight), row[4]);
  }
});

test('FedEx E/F の先頭・末尾が元MDのPak表と一致する', { skip: mdSkip }, () => {
  const md = fs.readFileSync(fedexMdPath, 'utf8');
  for (const [line, weight] of [[1758, 0.5], [1762, 2.5]]) {
    const row = valuesAtLine(md, line);
    assert.equal(rateAt(rates.fedex.services.pak.E, weight), row[3]);
    assert.equal(rateAt(rates.fedex.services.pak.F, weight), row[4]);
  }
});

test('DHL Zone 10 の先頭・途中・末尾が元MDの非書類表と一致する', { skip: mdSkip }, () => {
  const md = fs.readFileSync(dhlMdPath, 'utf8');
  for (const [line, weight] of [[1145, 0.5], [1241, 30], [1332, 68]]) {
    const row = valuesAtLine(md, line);
    assert.equal(rateAt(rates.dhl.services.ew, weight), row[10]);
  }
});

test('原本PDFで照合済みのFedEx E/FとDHL Zone 10の0.5kg値を保持する', () => {
  assert.deepEqual(rates.fedex.services.icp.E[0], { maxKg: 0.5, yen: 2082 });
  assert.deepEqual(rates.fedex.services.icp.F[0], { maxKg: 0.5, yen: 2115 });
  assert.deepEqual(rates.fedex.services.ip.E[0], { maxKg: 0.5, yen: 2331 });
  assert.deepEqual(rates.fedex.services.ip.F[0], { maxKg: 0.5, yen: 2369 });
  assert.deepEqual(rates.fedex.services.pak.E[0], { maxKg: 0.5, yen: 2393 });
  assert.deepEqual(rates.fedex.services.pak.F[0], { maxKg: 0.5, yen: 2427 });
  assert.deepEqual(rates.dhl.services.ew[0], { maxKg: 0.5, yen: 2727 });
});

test('FedExは配送先未指定なら既定F、指定時はEを使う', () => {
  const defaultZone = profit.resolveCarrierShipping({ carrier: 'fedex-icp', weightKg: 0.5 }, config(), rates);
  const west = profit.resolveCarrierShipping({ carrier: 'fedex-icp', fedexZone: 'E', weightKg: 0.5 }, config(), rates);
  assert.equal(defaultZone.breakdown.freight, 2115);
  assert.equal(west.breakdown.freight, 2082);
});

test('燃油52%・混雑0%を運賃に順番どおり加える', () => {
  const shipping = profit.resolveCarrierShipping({ carrier: 'fedex-icp', weightKg: 0.5 }, config(), rates);
  assert.deepEqual(
    { freight: shipping.breakdown.freight, peak: shipping.breakdown.peak, fuel: shipping.breakdown.fuel, total: shipping.breakdown.total },
    { freight: 2115, peak: 0, fuel: 1100, total: 3215 }
  );
});

test('燃油52%・混雑13%を運賃→混雑→燃油の順で加える', () => {
  const shipping = profit.resolveCarrierShipping(
    { carrier: 'fedex-icp', weightKg: 0.5 },
    config({ peak: 0.13 }),
    rates
  );
  assert.deepEqual(
    { freight: shipping.breakdown.freight, peak: shipping.breakdown.peak, fuel: shipping.breakdown.fuel, total: shipping.breakdown.total },
    { freight: 2115, peak: 275, fuel: 1243, total: 3633 }
  );
});

test('FedEx/DHLは重さ未入力で計算を止める', () => {
  for (const carrier of ['fedex-icp', 'dhl-ew']) {
    assert.throws(
      () => profit.resolveCarrierShipping({ carrier, weightKg: '' }, config(), rates),
      /FedEx\/DHL は重さが必要です/
    );
  }
});

test('FedEx Pakは2.5kg超で計算を止める', () => {
  assert.throws(
    () => profit.resolveCarrierShipping({ carrier: 'fedex-pak', weightKg: 2.51 }, config(), rates),
    /2\.5kg以下/
  );
});

test('FedEx/DHLは68kg超で表の上限エラーになる', () => {
  for (const carrier of ['fedex-ip', 'dhl-ew']) {
    assert.throws(
      () => profit.resolveCarrierShipping({ carrier, weightKg: 68.01 }, config(), rates),
      error => error instanceof RangeError && /送料表の上限/.test(error.message)
    );
  }
});

test('燃油率nullでは計算を止め、入力値があればその値を使う', () => {
  // 本物の設定ファイルには、毎週、今週の率が入る。このテストは、率が空の設定を自分で作って確かめる
  const emptyFuel = JSON.parse(JSON.stringify(baseConfig));
  emptyFuel.fuelSurcharge = { fedex: { percent: null, asOf: '' }, dhl: { percent: null, asOf: '' } };
  assert.throws(
    () => profit.resolveCarrierShipping({ carrier: 'dhl-ew', weightKg: 0.5 }, emptyFuel, rates),
    /燃油サーチャージ率が未入力です/
  );
  const shipping = profit.resolveCarrierShipping(
    { carrier: 'dhl-ew', weightKg: 0.5, fuelSurchargePercent: 52 },
    emptyFuel,
    rates
  );
  assert.equal(shipping.breakdown.total, 4145);
});

test('容積重量と請求重量を÷5000で計算する', () => {
  const result = profit.calculateChargeableWeight({
    actualWeightKg: 10, lengthCm: 50, widthCm: 40, heightCm: 30, divisor: 5000
  });
  assert.deepEqual(result, { volumetricWeightKg: 12, chargeableWeightKg: 12 });
});

test('容積重量と請求重量を÷8000で計算する', () => {
  const result = profit.calculateChargeableWeight({
    actualWeightKg: 6, lengthCm: 50, widthCm: 40, heightCm: 30, divisor: 8000
  });
  assert.deepEqual(result, { volumetricWeightKg: 7.5, chargeableWeightKg: 7.5 });
});

test('manifest 3.2.0で料金表を公開し、通信先8790を維持する', () => {
  assert.equal(manifest.version, '3.2.0');
  assert.ok(manifest.web_accessible_resources[0].resources.includes('carrier-rates.json'));
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1:8790/*']);
});

test('利益パネルに配送方法・FedEx区分・燃油・寸法・内訳表示があり、選択をlocal保存する', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../content-item.js'), 'utf8');
  for (const text of [
    '食品は SpeedPAK Economy 不可（DHL/FedEx）',
    '東部・中部・その他 (F)',
    '中部はFとして計算（原本12ページで確認）',
    '燃油サーチャージの更新日が古いです。リンクで今週の率を確認',
    '縦 (cm)',
    '横 (cm)',
    '高さ (cm)',
    '請求重量 (kg)',
    '運賃 ¥'
  ]) assert.match(source, new RegExp(text.replace(/[()+]/g, '\\$&')));
  assert.match(source, /chrome\.storage\.local\.set\(\{ profitCarrier:/);
  assert.match(source, /chrome\.storage\.local\.set\(\{ profitFedexZone:/);
});
