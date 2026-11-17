import test from 'node:test'; import assert from 'node:assert/strict';
import { findDuplicates } from '../lib/duplicates.mjs';
const inv=[{account:'first',text:'| M-012 | Camera BX-52 black | JAN 4901234567894 |\n| S-003 | Console M6a case | - |'},{account:'second',text:'| 5M-008 | Game 129/103 graded | - |'}];
test('型番一致',()=>{const r=findDuplicates({title:'New Camera BX-52'},inv);assert.equal(r.status,'duplicate');assert.equal(r.matches[0].id,'M-012');assert.equal(r.matches[0].weak,undefined)});
test('JAN一致',()=>{const r=findDuplicates({title:'Camera',gtin:['4901234567894']},inv);assert.equal(r.matches[0].id,'M-012')});
test('スラッシュ入り型番一致',()=>{const r=findDuplicates({title:'Pokemon 129/103 card'},inv);assert.equal(r.matches[0].id,'5M-008')});
test('曖昧な英数字一致',()=>{const r=findDuplicates({title:'Case for M6a'},inv);assert.equal(r.matches[0].weak,true)});
test('型番なしは判定不能',()=>assert.deepEqual(findDuplicates({title:'Beautiful vintage camera'},inv),{status:'unknown',matches:[]}));
test('一致結果にアカウント名とSKUを返す',()=>{const r=findDuplicates({title:'Camera BX-52'},inv);assert.equal(r.matches[0].account,'first');assert.equal(r.matches[0].id,'M-012')});
