import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDhlRows, pickCurrentWeek, isStale } from '../../tools/update-fuel-surcharge.mjs'

const sample = `<div>2026 10月 26-11月 1</div><div>49.25%</div>
<div>2026 10月 19-25</div><div>49.75%</div>
<div>2026 10月 12-18</div><div>49.00%</div>
<div>2026 9月 28-10月 4</div><div>46.25%</div>
<div>2026 12月 28-1月 3</div><div>50.00%</div>`

test('DHLの週ごとの率の表を読む（月またぎ・年またぎも）', () => {
  const rows = parseDhlRows(sample)
  assert.equal(rows.length, 5)
  assert.deepEqual(rows[0], { start: '2026-10-26', end: '2026-11-01', percent: 49.25 })
  assert.deepEqual(rows[1], { start: '2026-10-19', end: '2026-10-25', percent: 49.75 })
  assert.deepEqual(rows[3], { start: '2026-09-28', end: '2026-10-04', percent: 46.25 })
  assert.deepEqual(rows[4], { start: '2026-12-28', end: '2027-01-03', percent: 50 })
})

test('今日が入る週を選ぶ（週の最初の日・最後の日・範囲外）', () => {
  const rows = parseDhlRows(sample)
  assert.equal(pickCurrentWeek(rows, '2026-10-24').percent, 49.75)
  assert.equal(pickCurrentWeek(rows, '2026-10-19').percent, 49.75)
  assert.equal(pickCurrentWeek(rows, '2026-10-25').percent, 49.75)
  assert.equal(pickCurrentWeek(rows, '2026-10-26').percent, 49.25)
  assert.equal(pickCurrentWeek(rows, '2026-08-01'), null)
})

test('表が読めないときは空の一覧', () => {
  assert.deepEqual(parseDhlRows('<html>System Down</html>'), [])
})

test('更新日が7日より古い・空なら古い扱い', () => {
  assert.equal(isStale('', '2026-10-24'), true)
  assert.equal(isStale('2026-10-24', '2026-10-24'), false)
  assert.equal(isStale('2026-10-17', '2026-10-24'), false)
  assert.equal(isStale('2026-10-16', '2026-10-24'), true)
  assert.equal(isStale('abc', '2026-10-24'), true)
})
