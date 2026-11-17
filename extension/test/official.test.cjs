const test = require('node:test');
const assert = require('node:assert/strict');
const official = require('../lib/official.js');
const data = require('../official-sites.json');

test('題名のブランドに合う公式店だけが出る（英語・アポストロフィ違いも）', () => {
  const ids = (title, ja = '') => official.matchOfficialSites(title, ja, data.entries).map(e => e.id);
  assert.deepEqual(ids("TRAVELER'S notebook Regular Size Starter Kit Blue"), ['travelers-factory']);
  assert.deepEqual(ids('TRAVELERS Notebook Limited Card Size 20th Anniversary Set'), ['travelers-factory']);
  assert.deepEqual(ids('Snow Peak Titanium Mug 450'), ['snowpeak-ec']);
  assert.deepEqual(ids('[Fast Shipping] Felissimo Jellyfish Umbrella Blue'), ['felissimo']);
});

test('日本語ワードのブランドでも出る。関係ない商品では出ない', () => {
  const ids = (title, ja = '') => official.matchOfficialSites(title, ja, data.entries).map(e => e.id);
  assert.deepEqual(ids('Umbrella', 'フェリシモ クラゲ 傘 ブルー'), ['felissimo']);
  assert.deepEqual(ids('Takara Tomy Beyblade X BX-56', 'タカラトミー ベイブレードX bx-56'), ['takaratomy-mall']);
  assert.deepEqual(ids('Random Kitchen Spoon', '木のスプーン'), []);
  assert.deepEqual(ids('Marukyu Koyamaen Isuzu Matcha 100g'), ['rikyuen', 'marukyu-official']);
});

test('英単語の一部が別の語に入っていても当たらない（travelers と travelersxyz）', () => {
  assert.deepEqual(official.matchOfficialSites('Mytravelersguide book', '', data.entries).map(e => e.id), []);
});

test('検索のURL: {q} があれば検索語を入れ、無ければそのまま。https 以外は空', () => {
  assert.equal(official.buildOfficialUrl('https://x.example/?q={q}', 'クラゲ 傘'), 'https://x.example/?q=%E3%82%AF%E3%83%A9%E3%82%B2%20%E5%82%98');
  assert.equal(official.buildOfficialUrl('https://x.example/', 'abc'), 'https://x.example/');
  assert.equal(official.buildOfficialUrl('http://x.example/', 'abc'), '');
  assert.equal(official.buildOfficialUrl('javascript:alert(1)', 'abc'), '');
});

test('規約メモの種類は5つ。未知の値は「規約未確認」になる', () => {
  assert.equal(official.resaleInfo('ng').level, 'ng');
  assert.equal(official.resaleInfo('limit').level, 'limit');
  assert.equal(official.resaleInfo('none').level, 'none');
  assert.equal(official.resaleInfo('unconfirmed').level, 'unconfirmed');
  assert.equal(official.resaleInfo('???').level, 'unknown');
});

test('一覧ファイルの形: 全部 https で、resale は5種のどれか', () => {
  for (const entry of data.entries) {
    assert.match(entry.urlTemplate, /^https:\/\//);
    assert.ok(['ng', 'limit', 'none', 'unconfirmed', 'unknown'].includes(entry.resale), entry.id);
    assert.ok((entry.brand.ja || []).length + (entry.brand.en || []).length > 0, entry.id);
  }
});
