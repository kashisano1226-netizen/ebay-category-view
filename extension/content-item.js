(() => {
  'use strict';

  const defaults = { proxyUrl: 'http://127.0.0.1:8790', duplicates: true };
  const research = globalThis.EcvResearch;
  const profit = globalThis.EcvProfit;
  const compactText = element => String(element?.innerText || element?.textContent || '').replace(/\s+/g, ' ').trim();
  const yen = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });

  function readSpecifics() {
    const specifics = {};
    const add = (label, value) => {
      const key = String(label || '').replace(/[:：]/g, '').replace(/\s+/g, ' ').trim();
      const cleanValue = String(value || '').replace(/\s+/g, ' ').trim();
      if (key && cleanValue && !specifics[key]) specifics[key] = cleanValue.slice(0, 200);
    };
    for (const row of document.querySelectorAll('.ux-labels-values')) {
      add(
        compactText(row.querySelector('.ux-labels-values__labels, dt, th')),
        compactText(row.querySelector('.ux-labels-values__values, dd, td'))
      );
    }
    for (const term of document.querySelectorAll('dt')) {
      const description = term.nextElementSibling;
      if (description?.matches('dd')) add(compactText(term), compactText(description));
    }
    for (const row of document.querySelectorAll('table tr')) {
      add(compactText(row.querySelector('th, td:first-child')), compactText(row.querySelector('td:last-child')));
    }
    return specifics;
  }

  function readBuyerShipping() {
    const candidates = [...document.querySelectorAll(
      '.ux-labels-values, [data-testid*="shipping"], [data-testid*="delivery"], [class*="shipping"]'
    )];
    for (const element of candidates) {
      const value = compactText(element);
      if (!/(shipping|delivery|送料)/i.test(value)) continue;
      if (/(free shipping|free delivery|送料無料)/i.test(value)) return 0;
      const amount = research.parseUsd(value);
      if (amount != null) return amount;
    }
    return null;
  }

  function readPageItem() {
    const specifics = readSpecifics();
    const title = compactText(document.querySelector('h1 .ux-textspans, h1'));
    const priceText = compactText(document.querySelector(
      '[data-testid="x-price-primary"], .x-price-primary, [itemprop="price"]'
    ));
    const gtins = [];
    for (const [label, value] of Object.entries(specifics)) {
      if (!/^(JAN|EAN|UPC)$/i.test(label)) continue;
      const normalized = research.normalizeGtin(value);
      if (normalized && !gtins.includes(normalized)) gtins.push(normalized);
    }
    const findSpecific = names => {
      const wanted = names.map(name => name.toUpperCase());
      const pair = Object.entries(specifics).find(([key]) => wanted.includes(key.toUpperCase()));
      return pair?.[1] || '';
    };
    return {
      title,
      specifics,
      gtins,
      mpn: findSpecific(['MPN', 'Manufacturer Part Number']) || findSpecific(['Model', 'Model Number']),
      salePriceUsd: research.parseUsd(priceText),
      buyerShippingUsd: readBuyerShipping()
    };
  }

  function insertionPoint() {
    return document.querySelector(
      '#viTabs_0_is, [data-testid="x-item-description"], .d-item-description, .ux-layout-section--description'
    ) || document.querySelector('[data-testid="x-price-primary"]')?.parentElement || document.querySelector('h1');
  }

  function duplicateBadge(data) {
    const span = document.createElement('span');
    span.className = 'ecv-dup';
    if (data?.status === 'duplicate') {
      span.classList.add('ecv-dup-yes');
      span.textContent = data.matches.map(match => {
        const account = match.account === 'first' ? '1つ目' : '2つ目';
        return `${account}: ${match.id}${match.weak ? '（要確認）' : ''}`;
      }).join(' / ');
    } else if (data?.status === 'none') {
      span.classList.add('ecv-dup-none');
      span.textContent = '重複なし';
    } else {
      span.classList.add('ecv-dup-unknown');
      span.textContent = data?.message || '重複: 判定不能';
    }
    return span;
  }

  function setDuplicateState(container, data) {
    container.replaceChildren(duplicateBadge(data));
  }

  async function loadExtensionJson(name) {
    const response = await fetch(chrome.runtime.getURL(name));
    if (!response.ok) throw new Error(`${name}を読めません`);
    return response.json();
  }

  function renderSites(container, sites, queryInputs, sourceInputs) {
    const selectedQuery = () => {
      const source = sourceInputs.find(input => input.checked)?.value || 'jp';
      return queryInputs[source]?.value || '';
    };
    const update = () => {
      const query = selectedQuery();
      for (const link of container.querySelectorAll('a[data-template]')) {
        link.href = research.buildSearchUrl(link.dataset.template, query) || '#';
        link.setAttribute('aria-disabled', query.trim() ? 'false' : 'true');
      }
    };
    for (const site of sites) {
      if (site.enabled) {
        const link = document.createElement('a');
        link.className = 'ecv-site';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.dataset.template = site.urlTemplate;
        link.textContent = `${site.verified ? '✓ ' : ''}${site.name}`;
        link.title = site.verificationNote || '';
        container.append(link);
      } else {
        const button = document.createElement('button');
        button.className = 'ecv-site ecv-site-disabled';
        button.disabled = true;
        button.textContent = `${site.name}（未確認）`;
        button.title = site.verificationNote || 'URLを確認できなかったため無効';
        container.append(button);
      }
    }
    Object.values(queryInputs).forEach(input => input.addEventListener('input', update));
    sourceInputs.forEach(input => input.addEventListener('change', update));
    update();
  }

  // 題名・日本語ワードのブランドに合う「公式・定価店」だけを、規約メモ（転売禁止など）つきで出す
  function renderOfficialSites(container, entries, title, queryInputs, sourceInputs) {
    const official = globalThis.EcvOfficial;
    if (!official) return;
    const japanese = () => queryInputs.jp?.value || '';
    const matched = official.matchOfficialSites(title, japanese(), entries);
    if (!matched.length) return;
    container.hidden = false;
    const heading = document.createElement('div');
    heading.className = 'ecv-official-title';
    heading.textContent = '公式・定価で買える店（規約メモつき）';
    container.append(heading);
    const selectedQuery = () => {
      const source = sourceInputs.find(input => input.checked)?.value || 'jp';
      return queryInputs[source]?.value || '';
    };
    const links = [];
    for (const entry of matched) {
      const info = official.resaleInfo(entry.resale);
      const row = document.createElement('div');
      row.className = `ecv-official-row ecv-official-${info.level}`;
      const link = document.createElement('a');
      link.className = 'ecv-site ecv-official-link';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = entry.name;
      link.dataset.template = entry.urlTemplate || '';
      links.push(link);
      const badge = document.createElement('span');
      badge.className = 'ecv-official-badge';
      badge.textContent = info.label;
      const note = document.createElement('span');
      note.className = 'ecv-official-note';
      note.textContent = `${entry.note || ''}${entry.checked ? `（${entry.checked}確認）` : ''}`;
      row.append(link, badge, note);
      container.append(row);
    }
    const update = () => {
      for (const link of links) link.href = official.buildOfficialUrl(link.dataset.template, selectedQuery()) || '#';
    };
    Object.values(queryInputs).forEach(input => input.addEventListener('input', update));
    sourceInputs.forEach(input => input.addEventListener('change', update));
    update();
  }

  function resultText(result) {
    const summary = `${result.judgment.label} ${result.judgment.text}　利益 ${yen.format(Math.round(result.profitYen))}円` +
      ` ／ 利益率 ${(result.margin * 100).toFixed(1)}% ／ 売上 ${yen.format(Math.round(result.revenueYen))}円` +
      ` ／ 送料実費 ${yen.format(result.shippingYen)}円`;
    if (result.carrier === 'speedpak-economy') return summary;
    const breakdown = result.shippingBreakdown;
    return `${summary}\n運賃 ¥${yen.format(breakdown.freight)} ＋ 混雑 ¥${yen.format(breakdown.peak)} ＋ 燃油 ¥${yen.format(breakdown.fuel)}`;
  }

  function bindProfit(panel, config, carrierRates, storedShipping) {
    const fields = {
      sale: panel.querySelector('.ecv-sale'),
      buyerShipping: panel.querySelector('.ecv-buyer-shipping'),
      purchase: panel.querySelector('.ecv-purchase'),
      carrier: panel.querySelector('.ecv-carrier'),
      fedexZoneWrap: panel.querySelector('.ecv-fedex-zone-wrap'),
      fedexZone: panel.querySelector('.ecv-fedex-zone'),
      fedexZoneNote: panel.querySelector('.ecv-fedex-zone-note'),
      fuelWrap: panel.querySelector('.ecv-fuel-wrap'),
      fuel: panel.querySelector('.ecv-fuel'),
      fuelWarning: panel.querySelector('.ecv-fuel-warning'),
      fuelSource: panel.querySelector('.ecv-fuel-source'),
      actualWeight: panel.querySelector('.ecv-actual-weight'),
      length: panel.querySelector('.ecv-length'),
      width: panel.querySelector('.ecv-width'),
      height: panel.querySelector('.ecv-height'),
      chargeWeight: panel.querySelector('.ecv-charge-weight'),
      volumetric: panel.querySelector('.ecv-volumetric'),
      result: panel.querySelector('.ecv-result')
    };
    const carriers = ['speedpak-economy', 'fedex-icp', 'fedex-ip', 'fedex-pak', 'dhl-ew'];
    fields.carrier.value = carriers.includes(storedShipping.carrier) ? storedShipping.carrier : 'speedpak-economy';
    fields.fedexZone.value = ['E', 'F'].includes(storedShipping.fedexZone) ? storedShipping.fedexZone : 'F';
    const fuelDrafts = {};
    let activeFuelCompany = null;

    const companyForCarrier = () => fields.carrier.value.startsWith('fedex-')
      ? 'fedex'
      : fields.carrier.value === 'dhl-ew' ? 'dhl' : null;
    const divisorForCarrier = () => {
      const company = companyForCarrier();
      return company ? carrierRates[company].divisor : config.shipping.divisor;
    };
    const isOldFuelDate = asOf => {
      if (!asOf) return true;
      const date = new Date(`${asOf}T00:00:00`);
      return Number.isNaN(date.getTime()) || (Date.now() - date.getTime()) > 7 * 24 * 60 * 60 * 1000;
    };
    const refreshCarrierFields = () => {
      const company = companyForCarrier();
      const fedex = company === 'fedex';
      fields.fedexZoneWrap.hidden = !fedex;
      fields.fedexZoneNote.hidden = !fedex;
      fields.fuelWrap.hidden = !company;
      fields.fuelWarning.hidden = !company;
      if (activeFuelCompany && activeFuelCompany !== company) fuelDrafts[activeFuelCompany] = fields.fuel.value;
      if (company && company !== activeFuelCompany) {
        fields.fuel.value = fuelDrafts[company] ?? config.fuelSurcharge?.[company]?.percent ?? '';
      }
      activeFuelCompany = company;
      if (company) {
        const fuelConfig = config.fuelSurcharge?.[company] || {};
        fields.fuelSource.href = fuelConfig.source || '#';
        fields.fuelSource.hidden = !fuelConfig.source;
        fields.fuelWarning.hidden = !isOldFuelDate(fuelConfig.asOf);
      }
    };

    const updateChargeWeight = () => {
      try {
        const weights = profit.calculateChargeableWeight({
          actualWeightKg: fields.actualWeight.value,
          lengthCm: fields.length.value,
          widthCm: fields.width.value,
          heightCm: fields.height.value,
          divisor: divisorForCarrier()
        });
        fields.volumetric.textContent = weights.volumetricWeightKg == null
          ? `容積重量: 寸法入力で自動計算（÷${divisorForCarrier()}）`
          : `容積重量: ${weights.volumetricWeightKg.toFixed(3)} kg（÷${divisorForCarrier()}）`;
        fields.chargeWeight.value = weights.chargeableWeightKg == null
          ? ''
          : String(Number(weights.chargeableWeightKg.toFixed(3)));
      } catch (error) {
        fields.volumetric.textContent = `容積重量を計算できません: ${error.message}`;
        fields.chargeWeight.value = '';
      }
    };
    const update = () => {
      fields.result.className = 'ecv-result ecv-result-unknown';
      if (fields.purchase.value === '') {
        fields.result.textContent = '仕入値を入れると計算します';
        return;
      }
      if (fields.sale.value === '' || fields.buyerShipping.value === '') {
        fields.result.textContent = '売値または買い手送料をページから読めません。確認して入力してください（送料無料なら買い手送料に 0 を入力）';
        return;
      }
      try {
        const calculated = profit.calculateProfit({
          salePriceUsd: fields.sale.value,
          buyerShippingUsd: fields.buyerShipping.value,
          purchaseYen: fields.purchase.value,
          carrier: fields.carrier.value,
          fedexZone: fields.fedexZone.value,
          fuelSurchargePercent: fields.fuel.value,
          weightKg: fields.chargeWeight.value
        }, config, carrierRates);
        fields.result.className = `ecv-result ecv-result-${calculated.judgment.code}`;
        fields.result.textContent = resultText(calculated);
        fields.result.title = calculated.shippingSource === 'fallback'
          ? '重量別送料表が未提供のため、設定ファイルの平均送料を使用'
          : calculated.shippingSource;
      } catch (error) {
        fields.result.textContent = `計算できません: ${error.message}`;
      }
    };
    [fields.actualWeight, fields.length, fields.width, fields.height].forEach(input => {
      input.addEventListener('input', () => {
        updateChargeWeight();
        update();
      });
    });
    [fields.sale, fields.buyerShipping, fields.purchase, fields.chargeWeight, fields.fuel]
      .forEach(input => input.addEventListener('input', update));
    fields.carrier.addEventListener('change', () => {
      chrome.storage.local.set({ profitCarrier: fields.carrier.value });
      refreshCarrierFields();
      updateChargeWeight();
      update();
    });
    fields.fedexZone.addEventListener('change', () => {
      chrome.storage.local.set({ profitFedexZone: fields.fedexZone.value });
      update();
    });
    refreshCarrierFields();
    updateChargeWeight();
    update();
    return update;
  }

  // 日本語ワードの先頭語（多くはブランド名）が、結果の題名のどれにも入っていないときは、別の商品の可能性が高い。
  function brandMismatch(query, items) {
    const first = String(query || '').trim().split(' ')[0];
    if (!first || first.length < 2 || !items.length) return null;
    return items.some(item => String(item.title || '').includes(first)) ? null : first;
  }

  function renderDomesticPrices(container, data, query) {
    container.replaceChildren();
    const items = Array.isArray(data?.items) ? data.items : [];
    const mismatch = brandMismatch(query, items);
    if (mismatch) {
      const warn = document.createElement('div');
      warn.className = 'ecv-jp-empty';
      warn.textContent = `「${mismatch}」が結果の題名に入っていません。別の商品かもしれません（仕入値は自動入力しません）`;
      container.append(warn);
    }
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'ecv-jp-empty';
      empty.textContent = '見つかりません。日本語ワードを直して、もう一度';
      container.append(empty);
    } else {
      const table = document.createElement('table');
      table.className = 'ecv-jp-table';
      const head = document.createElement('thead');
      const headRow = document.createElement('tr');
      for (const label of ['サイト', '店名', '価格', '送料', '合計', '在庫・注意', 'リンク']) {
        const th = document.createElement('th');
        th.textContent = label;
        headRow.append(th);
      }
      head.append(headRow);
      const body = document.createElement('tbody');
      for (const item of items.slice(0, 3)) {
        const row = document.createElement('tr');
        const values = [
          item.source || '',
          item.shop || '名称不明',
          Number.isFinite(Number(item.price)) ? `${yen.format(Number(item.price))}円` : '不明',
          item.shipping == null ? '送料別' : `${yen.format(Number(item.shipping))}円`,
          Number.isFinite(Number(item.total)) ? `${yen.format(Number(item.total))}円` : '不明',
          `${item.inStock ? '在庫あり' : '在庫なし'}${item.quantityWarning ? ' ／ 数量違いかも' : ''}`
        ];
        for (const value of values) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        const linkCell = document.createElement('td');
        if (/^https:\/\//i.test(String(item.url || ''))) {
          const link = document.createElement('a');
          link.href = item.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'お店で確認';
          linkCell.append(link);
        } else {
          linkCell.textContent = 'リンク不明';
        }
        row.append(linkCell);
        body.append(row);
      }
      table.append(head, body);
      container.append(table);
    }
    const time = document.createElement('div');
    time.className = 'ecv-jp-time';
    const searchedAt = new Date(data?.searchedAt);
    const timeText = Number.isNaN(searchedAt.getTime()) ? '時刻不明' : searchedAt.toLocaleString('ja-JP');
    time.textContent = `調べた時刻: ${timeText} ／ 24時間以内の結果です${data?.cached ? '（キャッシュ）' : ''}`;
    container.append(time);
  }

  function bindDomesticPrices(panel, item, options, queryInputs, updateProfit) {
    const button = panel.querySelector('.ecv-jp-search');
    const status = panel.querySelector('.ecv-jp-status');
    const results = panel.querySelector('.ecv-jp-results');
    const purchase = panel.querySelector('.ecv-purchase');
    const autoMark = panel.querySelector('.ecv-purchase-auto');
    purchase.addEventListener('input', () => {
      autoMark.hidden = true;
      delete purchase.dataset.autoDomesticPrice;
    });
    button.addEventListener('click', () => {
      const identifier = queryInputs.identifier.value.trim();
      const identifierJan = research.normalizeGtin(identifier);
      const request = {
        jan: identifierJan || item.gtins[0] || '',
        mpn: identifierJan ? item.mpn : (identifier || item.mpn),
        query: queryInputs.jp.value.trim()
      };
      if (!request.jan && !request.mpn && !request.query) {
        status.textContent = 'JAN・型番・日本語ワードのいずれかを入力してください';
        return;
      }
      button.disabled = true;
      status.textContent = '国内価格を確認中…';
      results.hidden = true;
      chrome.runtime.sendMessage({
        type: 'proxy-fetch',
        base: options.proxyUrl,
        path: '/jp-prices',
        method: 'POST',
        body: request
      }, reply => {
        button.disabled = false;
        if (chrome.runtime.lastError || !reply || !reply.ok) {
          const why = chrome.runtime.lastError
            ? chrome.runtime.lastError.message
            : !reply ? '返事なし' : (reply.data?.error || reply.error || ('HTTP ' + reply.status));
          status.textContent = `国内価格を調べられません: ${String(why).slice(0, 160)}`;
          return;
        }
        status.textContent = '';
        renderDomesticPrices(results, reply.data, request.query);
        results.hidden = false;
        const cheapest = brandMismatch(request.query, Array.isArray(reply.data?.items) ? reply.data.items : []) ? null : reply.data?.items?.[0];
        if (Number.isFinite(Number(cheapest?.total))) {
          purchase.value = String(Math.round(Number(cheapest.total)));
          purchase.dataset.autoDomesticPrice = 'true';
          autoMark.hidden = false;
          updateProfit();
        }
      });
    });
  }

  async function start(options) {
    const id = location.pathname.match(/\/itm\/(?:[^/]+\/)?(\d{9,15})/)?.[1];
    if (!id || !research || !profit || document.querySelector('.ecv-stage1-panel')) return;
    const item = readPageItem();
    const panel = document.createElement('section');
    panel.className = 'ecv-panel ecv-stage1-panel';
    panel.innerHTML = '<div class="ecv-title">仕入れ検索・利益見込み</div><div class="ecv-muted">設定を読み込み中…</div>';
    const anchor = insertionPoint();
    if (anchor) anchor.insertAdjacentElement('beforebegin', panel);
    else document.body.prepend(panel);

    let sitesData;
    let config;
    let dictionary;
    let carrierRates;
    let storedShipping;
    let officialData = { entries: [] };
    try {
      [sitesData, config, dictionary, carrierRates, storedShipping] = await Promise.all([
        loadExtensionJson('sites.json'),
        loadExtensionJson('profit-settings.json'),
        loadExtensionJson('ja-dictionary.json'),
        loadExtensionJson('carrier-rates.json'),
        new Promise(resolve => chrome.storage.local.get({
          profitCarrier: 'speedpak-economy',
          profitFedexZone: 'F'
        }, resolve))
      ]);
      // 公式・定価店の一覧は、読めなくてもパネル全体は動かす
      officialData = await loadExtensionJson('official-sites.json').catch(() => ({ entries: [] }));
    } catch (error) {
      panel.classList.add('ecv-error');
      panel.textContent = `仕入れパネルの設定を読めません: ${error.message}`;
      return;
    }

    const selected = research.chooseSearchTerm({ title: item.title, specifics: item.specifics });
    const identifier = selected.source === 'TITLE' ? '' : selected.term;
    const generatedJapanese = research.toJapaneseQuery(item.title, dictionary);
    const japaneseQuery = generatedJapanese || research.shortenTitle(item.title);
    panel.innerHTML = `
      <div class="ecv-title">仕入れ検索・利益見込み <span class="ecv-dom-only">eBay API不使用</span></div>
      <div class="ecv-meta"></div>
      <div class="ecv-query-options" role="radiogroup" aria-label="仕入れサイトで使う検索語">
        <div class="ecv-query-row">
          <label class="ecv-query-choice"><input type="radio" name="ecv-query-source" value="identifier">検索語（JAN/型番）</label>
          <input class="ecv-query ecv-query-identifier" maxlength="100" aria-label="検索語（JAN/型番）">
        </div>
        <div class="ecv-query-row">
          <label class="ecv-query-choice"><input type="radio" name="ecv-query-source" value="jp">日本語ワード</label>
          <input class="ecv-query ecv-query-japanese" maxlength="100" aria-label="日本語ワード">
        </div>
      </div>
      <div class="ecv-query-warning" hidden>辞書に無い語が多いです。日本語に書き換えてください</div>
      <div class="ecv-sites" aria-label="国内仕入れ先"></div>
      <div class="ecv-official" aria-label="公式・定価で買える店" hidden></div>
      <div class="ecv-jp-prices">
        <div class="ecv-jp-controls">
          <button type="button" class="ecv-jp-search">国内の値段を調べる</button>
          <span class="ecv-jp-status" aria-live="polite"></span>
        </div>
        <div class="ecv-jp-results" hidden></div>
        <div class="ecv-jp-caution">Yahoo!ショッピングの結果は自分用の目安です。価格・送料・在庫は変わるため、買う前に必ずお店のページで確認してください。</div>
      </div>
      <div class="ecv-profit">
        <label class="ecv-carrier-label">配送方法<select class="ecv-carrier">
          <option value="speedpak-economy">SpeedPAK Economy</option>
          <option value="fedex-icp">FedEx International Connect Plus</option>
          <option value="fedex-ip">FedEx International Priority</option>
          <option value="fedex-pak">FedEx Pak（2.5kg以下）</option>
          <option value="dhl-ew">DHL Express Worldwide</option>
        </select><span class="ecv-food-note">食品は SpeedPAK Economy 不可（DHL/FedEx）</span></label>
        <label class="ecv-fedex-zone-wrap" hidden>配送先<select class="ecv-fedex-zone">
          <option value="F">東部・中部・その他 (F)</option>
          <option value="E">米国西部7州 (E)</option>
        </select></label>
        <span class="ecv-fedex-zone-note" hidden>Eは西部7州（ID・UT・AZ・NV・CA・OR・WA）の郵便番号帯、それ以外はF。中部はFとして計算（原本12ページで確認）</span>
        <label class="ecv-fuel-wrap" hidden>燃油サーチャージ (%)<input type="number" min="0" step="0.01" class="ecv-fuel" placeholder="今週の率"></label>
        <div class="ecv-fuel-warning" hidden>燃油サーチャージの更新日が古いです。リンクで今週の率を確認：<a class="ecv-fuel-source" target="_blank" rel="noopener noreferrer">公式ページ</a></div>
        <label>eBay売値 ($)<input type="number" min="0" step="0.01" class="ecv-sale"></label>
        <label>買い手送料 ($)<input type="number" min="0" step="0.01" class="ecv-buyer-shipping"></label>
        <label>仕入値 (円)<input type="number" min="0" step="1" class="ecv-purchase" placeholder="入力"><span class="ecv-purchase-auto" hidden>国内価格から自動入力</span></label>
        <label>実重量 (kg)<input type="number" min="0" step="0.001" class="ecv-actual-weight" placeholder="未入力"></label>
        <label>縦 (cm)<input type="number" min="0" step="0.1" class="ecv-length" placeholder="未入力"></label>
        <label>横 (cm)<input type="number" min="0" step="0.1" class="ecv-width" placeholder="未入力"></label>
        <label>高さ (cm)<input type="number" min="0" step="0.1" class="ecv-height" placeholder="未入力"></label>
        <label>請求重量 (kg)<input type="number" min="0" step="0.001" class="ecv-charge-weight" placeholder="自動／手入力"></label>
        <span class="ecv-volumetric"></span>
        <div class="ecv-result ecv-result-unknown"></div>
      </div>
      <div class="ecv-note"></div>
      <div class="ecv-duplicates"></div>`;

    const metaParts = [identifier ? `JAN/型番の元: ${selected.source}` : 'JAN/型番: 未取得'];
    if (item.gtins.length) metaParts.push(`JAN/GTIN ${item.gtins.join(', ')}`);
    if (item.mpn) metaParts.push(`型番 ${item.mpn}`);
    panel.querySelector('.ecv-meta').textContent = metaParts.join(' ／ ');
    const queryInputs = {
      identifier: panel.querySelector('.ecv-query-identifier'),
      jp: panel.querySelector('.ecv-query-japanese')
    };
    const sourceInputs = [...panel.querySelectorAll('input[name="ecv-query-source"]')];
    queryInputs.identifier.value = identifier;
    queryInputs.jp.value = japaneseQuery;
    const defaultSource = identifier ? 'identifier' : 'jp';
    sourceInputs.find(input => input.value === defaultSource).checked = true;
    panel.querySelector('.ecv-query-warning').hidden = Boolean(generatedJapanese);
    renderSites(panel.querySelector('.ecv-sites'), sitesData.sites || [], queryInputs, sourceInputs);
    renderOfficialSites(panel.querySelector('.ecv-official'), officialData.entries || [], item.title, queryInputs, sourceInputs);
    panel.querySelector('.ecv-sale').value = item.salePriceUsd ?? '';
    panel.querySelector('.ecv-buyer-shipping').value = item.buyerShippingUsd ?? '';
    const note = config.shipping?.weightBands?.length
      ? 'SpeedPAKは設定の重量表×係数、FedEx/DHLは選択区分の運賃＋混雑時割増＋燃油割増で計算します。'
      : 'SpeedPAKの重量別表が無いため暫定平均送料を使います。';
    panel.querySelector('.ecv-note').textContent =
      `${note} 為替・手数料・送料・関税・還付率は profit-settings.json（原本確認 ${config._source?.checkedAt || '不明'}）から読み込み。`;
    const updateProfit = bindProfit(panel, config, carrierRates, {
      carrier: storedShipping.profitCarrier,
      fedexZone: storedShipping.profitFedexZone
    });
    bindDomesticPrices(panel, item, options, queryInputs, updateProfit);

    const duplicates = panel.querySelector('.ecv-duplicates');
    if (!options.duplicates) {
      duplicates.hidden = true;
    } else {
      setDuplicateState(duplicates, { message: '重複: 確認中…' });
      // ページから直接つなぐと Chrome が止めることがあるため、拡張の裏方（background.js）経由でつなぐ
      chrome.runtime.sendMessage({
        type: 'proxy-fetch',
        base: options.proxyUrl,
        path: '/duplicates',
        method: 'POST',
        body: { title: item.title, gtins: item.gtins, mpn: item.mpn, jaTerms: String(japaneseQuery || '').split(' ').filter(Boolean) }
      }, reply => {
        if (chrome.runtime.lastError || !reply || !reply.ok) {
          // 原因が分かるように、短い理由を添える（裏方が無い／通信失敗／中継の応答エラー）
          const why = chrome.runtime.lastError ? chrome.runtime.lastError.message : !reply ? '返事なし' : (reply.error || ('HTTP ' + reply.status));
          setDuplicateState(duplicates, { message: '重複: 中継停止・未確認（' + String(why).slice(0, 80) + '）' });
          return;
        }
        setDuplicateState(duplicates, reply.data);
      });
    }
  }

  chrome.storage.sync.get(defaults, options => start(options));
})();
