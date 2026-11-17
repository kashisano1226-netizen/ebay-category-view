import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function calculateGrowth(records) {
  const rows = Object.entries(records || {}).sort(([a], [b]) => a.localeCompare(b));
  if (rows.length < 2) return { insufficient: true };
  const last = rows.at(-1), first = rows[0];
  const elapsed = Math.max(1, (Date.parse(last[0]) - Date.parse(first[0])) / 86400000);
  const cutoff = Date.parse(last[0]) - 7 * 86400000;
  const recent = rows.find(([d]) => Date.parse(d) >= cutoff) || first;
  return { perDay: Number(((last[1] - first[1]) / elapsed).toFixed(2)), last7Days: last[1] - recent[1], daysObserved: elapsed };
}
export class SellerStore {
  constructor(file) { this.file = file; }
  async load() { try { return JSON.parse(await readFile(this.file, 'utf8')); } catch { return {}; } }
  async record(name, score, date = new Date().toISOString().slice(0, 10)) {
    if (!name || !Number.isFinite(Number(score))) return { insufficient: true };
    const all = await this.load(); all[name] ||= {}; all[name][date] = Number(score);
    await mkdir(path.dirname(this.file), { recursive: true }); await writeFile(this.file, JSON.stringify(all, null, 2), 'utf8');
    return calculateGrowth(all[name]);
  }
  async growth(name) { const all = await this.load(); return calculateGrowth(all[name]); }
}

