const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const content = fs.readFileSync(path.join(__dirname, '..', 'content-item.js'), 'utf8');
const background = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));

test('国内価格検索はボタン操作でbackground経由のPOSTだけを行う', () => {
  assert.match(content, /国内の値段を調べる/);
  assert.match(content, /path:\s*['"]\/jp-prices['"]/);
  assert.match(content, /type:\s*['"]proxy-fetch['"]/);
  assert.match(background, /chrome\.runtime\.onMessage/);
});

test('通信先の既定と権限は8790のまま', () => {
  assert.match(content, /127\.0\.0\.1:8790/);
  assert.match(background, /base !== ['"]http:\/\/127\.0\.0\.1:8790['"]/);
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1:8790/*']);
});

test('自動入力・送料別・注意文を表示する', () => {
  assert.match(content, /purchase\.value/);
  assert.match(content, /国内価格から自動入力/);
  assert.match(content, /送料別/);
  assert.match(content, /買う前に必ずお店のページで確認/);
  assert.match(content, /自分用の目安です/);
});
