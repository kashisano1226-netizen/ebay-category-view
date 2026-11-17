(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EcvProfit = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function finiteNumber(value, name, { allowZero = true } = {}) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0 || (!allowZero && number === 0)) {
      throw new TypeError(`${name}が不正です`);
    }
    return number;
  }

  function resolveShippingYen(weightKg, shipping = {}) {
    const weight = weightKg === '' || weightKg == null ? null : finiteNumber(weightKg, '重さ', { allowZero: false });
    const bands = Array.isArray(shipping.weightBands) ? shipping.weightBands : [];
    if (weight != null && bands.length) {
      const sorted = [...bands].sort((a, b) => Number(a.maxKg) - Number(b.maxKg));
      const band = sorted.find(entry => weight <= Number(entry.maxKg));
      if (!band) throw new RangeError('重さが送料表の上限を超えています');
      const coefficient = Number.isFinite(Number(shipping.weightCoefficient)) ? Number(shipping.weightCoefficient) : 1;
      return { yen: Math.round(finiteNumber(band.yen, '送料') * coefficient), source: 'weight-table' };
    }
    return { yen: finiteNumber(shipping.fallbackYen, '平均送料'), source: 'fallback' };
  }

  function optionalPositive(value, name) {
    if (value === '' || value == null) return null;
    return finiteNumber(value, name, { allowZero: false });
  }

  function calculateChargeableWeight({ actualWeightKg, lengthCm, widthCm, heightCm, divisor }) {
    const actual = optionalPositive(actualWeightKg, '実重量');
    const dimensions = [lengthCm, widthCm, heightCm];
    const hasAllDimensions = dimensions.every(value => value !== '' && value != null);
    let volumetricWeightKg = null;
    if (hasAllDimensions) {
      const [length, width, height] = dimensions.map((value, index) =>
        finiteNumber(value, ['縦', '横', '高さ'][index], { allowZero: false }));
      volumetricWeightKg = (length * width * height) / finiteNumber(divisor, '容積重量の割る数', { allowZero: false });
    }
    return {
      volumetricWeightKg,
      chargeableWeightKg: actual == null ? volumetricWeightKg
        : volumetricWeightKg == null ? actual
          : Math.max(actual, volumetricWeightKg)
    };
  }

  function findRate(weightKg, bands) {
    const sorted = Array.isArray(bands)
      ? [...bands].sort((a, b) => Number(a.maxKg) - Number(b.maxKg))
      : [];
    const band = sorted.find(entry => weightKg <= finiteNumber(entry.maxKg, '送料表の重量上限', { allowZero: false }));
    if (!band) throw new RangeError('重さが送料表の上限を超えています');
    return finiteNumber(band.yen, '運賃');
  }

  function resolveCarrierShipping(input, config, carrierRates) {
    const carrier = input.carrier || 'speedpak-economy';
    if (carrier === 'speedpak-economy') {
      const economy = resolveShippingYen(input.weightKg, config.shipping);
      return {
        yen: economy.yen,
        source: economy.source,
        breakdown: { freight: economy.yen, peak: 0, fuel: 0, total: economy.yen, source: economy.source }
      };
    }

    const definitions = {
      'fedex-icp': { company: 'fedex', service: 'icp' },
      'fedex-ip': { company: 'fedex', service: 'ip' },
      'fedex-pak': { company: 'fedex', service: 'pak' },
      'dhl-ew': { company: 'dhl', service: 'ew' }
    };
    const definition = definitions[carrier];
    if (!definition) throw new RangeError('配送方法が不正です');
    if (input.weightKg === '' || input.weightKg == null) throw new TypeError('FedEx/DHL は重さが必要です');
    const weightKg = finiteNumber(input.weightKg, '重さ', { allowZero: false });
    if (carrier === 'fedex-pak' && weightKg > 2.5) throw new RangeError('FedEx パックは2.5kg以下のみです');

    const rateDefinition = carrierRates?.[definition.company];
    if (!rateDefinition) throw new TypeError('配送会社の料金表がありません');
    const zone = definition.company === 'fedex' ? (input.fedexZone || rateDefinition.zone?.default || 'F') : null;
    if (definition.company === 'fedex' && !rateDefinition.zone?.options?.includes(zone)) {
      throw new RangeError('FedExの配送先区分が不正です');
    }
    const serviceRates = rateDefinition.services?.[definition.service];
    const bands = definition.company === 'fedex' ? serviceRates?.[zone] : serviceRates;
    const freight = findRate(weightKg, bands);
    const configuredFuel = config.fuelSurcharge?.[definition.company]?.percent;
    const fuelPercent = input.fuelSurchargePercent === '' || input.fuelSurchargePercent == null
      ? configuredFuel
      : input.fuelSurchargePercent;
    if (fuelPercent === '' || fuelPercent == null) throw new TypeError('燃油サーチャージ率が未入力です');
    const fuelRate = finiteNumber(fuelPercent, '燃油サーチャージ率') / 100;
    const peakRate = finiteNumber(config.peakSurcharge?.[definition.company] ?? 0, '混雑時割増率');
    const peak = Math.round(freight * peakRate);
    const fuel = Math.round((freight + peak) * fuelRate);
    const total = freight + peak + fuel;
    const source = `${rateDefinition.source} (${definition.company === 'fedex' ? `区分${zone}` : `Zone ${rateDefinition.zone}`})`;
    return { yen: total, source, breakdown: { freight, peak, fuel, total, source } };
  }

  function judgeProfit(values, judgment = {}) {
    const revenueYen = finiteNumber(values.revenueYen, '売上', { allowZero: false });
    const profitYen = Number(values.profitYen);
    const profitWithRefundYen = Number(values.profitWithRefundYen);
    const excellentMinMargin = finiteNumber(judgment.excellentMinMargin, '◎の利益率');
    const excellentMinProfitYen = finiteNumber(judgment.excellentMinProfitYen, '◎の利益額');
    const reviewMinMargin = finiteNumber(judgment.reviewMinMargin, '△の利益率');
    const margin = profitYen / revenueYen;

    if (margin >= excellentMinMargin && profitYen >= excellentMinProfitYen) {
      return { code: 'excellent', label: '◎', text: '利益候補', margin };
    }
    if (margin >= reviewMinMargin && profitYen > 0) {
      return { code: 'review', label: '△', text: '要相場確認', margin };
    }
    if (margin < reviewMinMargin && profitWithRefundYen > 0) {
      return { code: 'traffic', label: '集客用', text: '還付込みで黒字', margin };
    }
    return { code: 'loss', label: '×', text: '実質赤字', margin };
  }

  function calculateProfit(input, config, carrierRates) {
    if (!config || typeof config !== 'object') throw new TypeError('利益設定がありません');
    const salePriceUsd = finiteNumber(input.salePriceUsd, '売値');
    const buyerShippingUsd = finiteNumber(input.buyerShippingUsd, '買い手送料');
    const purchaseYen = finiteNumber(input.purchaseYen, '仕入値');
    const exchange = finiteNumber(config.exchangeYenPerUsd, '為替', { allowZero: false });
    const feeRate = finiteNumber(config.feeRate, '手数料率');
    if (feeRate >= 1) throw new RangeError('手数料率が100%以上です');
    const customsYen = finiteNumber(config.customsYen, '関税・通関');
    const refundRate = finiteNumber(config.refundRate, '還付率');
    const shipping = resolveCarrierShipping(input, config, carrierRates);
    const revenueYen = (salePriceUsd + buyerShippingUsd) * exchange;
    if (revenueYen <= 0) throw new RangeError('売上が0円です');
    const feeYen = revenueYen * feeRate;
    const profitYen = revenueYen - feeYen - purchaseYen - shipping.yen - customsYen;
    const refundYen = revenueYen * refundRate;
    const profitWithRefundYen = profitYen + refundYen;
    const judgment = judgeProfit({ revenueYen, profitYen, profitWithRefundYen }, config.judgment);
    return {
      carrier: input.carrier || 'speedpak-economy',
      revenueYen,
      feeYen,
      shippingYen: shipping.yen,
      shippingSource: shipping.source,
      shippingBreakdown: shipping.breakdown,
      customsYen,
      profitYen,
      refundYen,
      profitWithRefundYen,
      margin: profitYen / revenueYen,
      judgment
    };
  }

  return {
    calculateProfit,
    judgeProfit,
    resolveShippingYen,
    resolveCarrierShipping,
    calculateChargeableWeight
  };
}));
