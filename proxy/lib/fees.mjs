import { readFile } from 'node:fs/promises';
export async function loadFees(file) { return JSON.parse(await readFile(file, 'utf8')); }
export function feeFor(categoryId, fees) { return Object.hasOwn(fees.byCategoryId || {}, String(categoryId)) ? fees.byCategoryId[String(categoryId)] : fees.default ?? null; }

