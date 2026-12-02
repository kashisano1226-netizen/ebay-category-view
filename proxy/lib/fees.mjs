import { readFile } from 'node:fs/promises';
// 手数料ファイルが無いときは、未登録(default: null)として動かす
export async function loadFees(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return { default: null, byCategoryId: {} }; throw error; }
}
export function feeFor(categoryId, fees) { return Object.hasOwn(fees.byCategoryId || {}, String(categoryId)) ? fees.byCategoryId[String(categoryId)] : fees.default ?? null; }

