// 燃油サーチャージの今週の率を、拡張機能の設定（extension/profit-settings.json の fuelSurcharge）に反映する。
//
//   node tools/update-fuel-surcharge.mjs                 DHL のページから今週の率を読んで設定に入れる（FedEx は手入力が必要）
//   node tools/update-fuel-surcharge.mjs --fedex 51.75   FedEx の今週の率を手で入れる（今日の日付で更新日を記録）
//   node tools/update-fuel-surcharge.mjs --dhl 49.75     DHL を手で入れる
//   node tools/update-fuel-surcharge.mjs --dry-run       書き込まず、読み取った内容だけ表示
//
// なぜ DHL だけ自動か: DHL のページ（公開）は、HTML の中に週ごとの率が入っていて、ふつうに読める。
//   FedEx のページは、プログラムからの読み取りを、サイト側が止める（「System Down」の画面になる）。
//   止める仕組みを回避することはしない。FedEx は、本人が fedex.com で今週の率を確認して、--fedex で入れる。
//
// 終了コード  0 = 全部反映できた / 10 = DHL は反映したが FedEx は手入力待ち（更新日が7日より古い・空） / 1 = 失敗
//
// ※ 正規表現にバックスラッシュを使っていないのは意図的（シェル経由で壊れるため）。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SETTINGS = path.join(HERE, '..', 'extension', 'profit-settings.json')
const DHL_URL = 'https://mydhl.express.dhl/jp/ja/ship/surcharges.html'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36'

const pad = (n) => String(n).padStart(2, '0')
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// 日本時間の「今日」（このパソコンの時計が日本時間である前提）
export function today() {
  return new Date()
}

// DHL ページの文字列から、週ごとの率の一覧を取り出す。
// 表記の例: 「2026 10月 19-25 49.75%」「2026 10月 26-11月 1 49.25%」「2026 9月 28-10月 4 46.25%」
export function parseDhlRows(html) {
  const text = String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')
  const rows = []
  const re = /(20\d\d) (\d{1,2})月 (\d{1,2})-(?:(\d{1,2})月 )?(\d{1,2}) ([0-9]{1,3}(?:[.][0-9]{1,2})?)%/g
  let m
  while ((m = re.exec(text))) {
    const year = Number(m[1])
    const m1 = Number(m[2])
    const d1 = Number(m[3])
    const m2 = m[4] ? Number(m[4]) : m1
    const d2 = Number(m[5])
    const endYear = m2 < m1 ? year + 1 : year
    rows.push({
      start: `${year}-${pad(m1)}-${pad(d1)}`,
      end: `${endYear}-${pad(m2)}-${pad(d2)}`,
      percent: Number(m[6])
    })
  }
  return rows
}

// 今日が入る週の行を返す。無ければ null
export function pickCurrentWeek(rows, isoToday) {
  return rows.find((row) => row.start <= isoToday && isoToday <= row.end) || null
}

// 更新日が7日より古い、または空なら true
export function isStale(asOf, isoToday) {
  if (!asOf) return true
  const a = new Date(asOf + 'T00:00:00')
  const b = new Date(isoToday + 'T00:00:00')
  if (Number.isNaN(a.getTime())) return true
  return (b - a) / 86400000 > 7
}

function readSettings() {
  return JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))
}

function writeSettings(settings) {
  fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2) + '\n')
}

function ensureFuel(settings) {
  settings.fuelSurcharge = settings.fuelSurcharge || {}
  settings.fuelSurcharge.fedex = settings.fuelSurcharge.fedex || { percent: null, asOf: '', source: 'https://www.fedex.com/ja-jp/shipping/surcharges.html' }
  settings.fuelSurcharge.dhl = settings.fuelSurcharge.dhl || { percent: null, asOf: '', source: 'https://mydhl.express.dhl/jp/ja/ship/surcharges.html#/fuel_surcharge' }
  return settings.fuelSurcharge
}

async function main() {
  const args = process.argv.slice(2)
  const dry = args.includes('--dry-run')
  const valueOf = (flag) => {
    const i = args.indexOf(flag)
    return i >= 0 ? Number(args[i + 1]) : null
  }
  const now = today()
  const iso = isoDate(now)
  const settings = readSettings()
  const fuel = ensureFuel(settings)
  const lines = []

  const manualFedex = valueOf('--fedex')
  const manualDhl = valueOf('--dhl')
  for (const [name, value] of [['fedex', manualFedex], ['dhl', manualDhl]]) {
    if (value == null) continue
    if (!Number.isFinite(value) || value <= 0 || value >= 200) throw new Error(`${name} の率が不正です: ${value}`)
    fuel[name].percent = value
    fuel[name].asOf = iso
    lines.push(`${name.toUpperCase()}: ${value}% を手入力で反映（${iso}）`)
  }

  if (manualDhl == null) {
    const response = await fetch(DHL_URL, { headers: { 'user-agent': UA, 'accept-language': 'ja' } })
    if (!response.ok) throw new Error(`DHL のページを読めません: HTTP ${response.status}`)
    const rows = parseDhlRows(await response.text())
    if (!rows.length) throw new Error('DHL のページから率の表を読めませんでした（ページの作りが変わった可能性）')
    const week = pickCurrentWeek(rows, iso)
    if (!week) throw new Error(`DHL の表に今日（${iso}）の週がありません`)
    fuel.dhl.percent = week.percent
    fuel.dhl.asOf = iso
    lines.push(`DHL: ${week.percent}%（${week.start}〜${week.end}）を反映`)
  }

  if (!dry) writeSettings(settings)
  const fedexStale = isStale(fuel.fedex.asOf, iso) || fuel.fedex.percent == null
  lines.push(fedexStale
    ? `FedEx: 更新日 ${fuel.fedex.asOf || '（空）'} が古いか未入力です。fedex.com の今週の率を確認して、--fedex <率> で入れてください（https://www.fedex.com/ja-jp/shipping/surcharges.html）`
    : `FedEx: ${fuel.fedex.percent}%（更新日 ${fuel.fedex.asOf}）`)
  console.log(lines.join('\n'))
  process.exitCode = fedexStale ? 10 : 0
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((error) => {
    console.log('エラー: ' + error.message)
    process.exitCode = 1
  })
}
