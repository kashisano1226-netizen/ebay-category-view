import test from 'node:test'; import assert from 'node:assert/strict'; import { calculateGrowth } from '../lib/growth.mjs';
test('1件だけなら記録不足',()=>assert.deepEqual(calculateGrowth({'2026-10-01':100}),{insufficient:true}));
test('日次と直近7日を計算',()=>assert.deepEqual(calculateGrowth({'2026-10-01':100,'2026-10-05':108,'2026-10-10':118}),{perDay:2,last7Days:10,daysObserved:9}));

