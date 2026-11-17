const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const research = require('../lib/research.js');
const dictionary = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ja-dictionary.json'), 'utf8'));

test('辞書の長い句を元の語順で日本語にする', () => {
  const result = research.toJapaneseQuery(
    'TRAVELERS Notebook Limited Card Size 20th Anniversary Set Brown',
    dictionary
  );
  assert.equal(result, 'トラベラーズノート 限定 カードサイズ 20周年 セット 茶');
});

test('アポストロフィ表記をそろえ、除外語を捨てる', () => {
  const result = research.toJapaneseQuery(
    "TRAVELER'S notebook Regular Size Starter Kit Blue Leather Cover Midori Japan New",
    dictionary
  );
  assert.equal(result, 'トラベラーズノート レギュラーサイズ スターターキット ブルー 革 カバー ミドリ');
  assert.doesNotMatch(result, /Japan|New/i);
});

test('型番らしい英数字・ハイフン・長い数字は残す', () => {
  assert.equal(research.toJapaneseQuery('Unknown BX-56 15239006 Words', dictionary), 'bx-56 15239006');
});

test('辞書に無い英単語だけなら null を返す', () => {
  assert.equal(research.toJapaneseQuery('Unknown Ordinary Words Only', dictionary), null);
});

test('短い語より starter kit の句を優先する', () => {
  const dict = {
    terms: [
      { en: 'starter', ja: '開始', kind: 'product' },
      { en: 'kit', ja: 'キット', kind: 'product' },
      { en: 'starter kit', ja: 'スターターキット', kind: 'product' }
    ]
  };
  assert.equal(research.toJapaneseQuery('Starter Kit', dict), 'スターターキット');
});

test('同じ日本語の重複は一つにする', () => {
  assert.equal(research.toJapaneseQuery('Limited Exclusive Limited', dictionary), '限定');
});
