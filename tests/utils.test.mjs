// Bedragen lezen en tonen. Draaien: node tests/utils.test.mjs
import assert from 'node:assert/strict';
import { parseAmount as p, fmtMoney as f, fmtNum, round2, amountInput } from '../js/utils.js';
const t=[['187,50',187.5],['1.250,50',1250.5],['1,250.50',1250.5],['1.250',1250],['12.5',12.5],['0.125',0.125],['12.345.678',12345678],['€ 1.000',1000],['1000',1000],['30,-',30],['-12,5',-12.5],['',NaN],['abc',NaN],['12abc',NaN],[',5',0.5],['1 250,00',1250],['12.50',12.5],[12.345,12.345],[null,NaN]];
let bad=0; for(const [a,b] of t){const r=p(a); if(!(Object.is(r,b)||r===b)){bad++;console.log('FAIL',a,r,b)}}
assert.equal(bad, 0);
assert.equal(f(1455, true), '€ 1.455,00'); assert.equal(f(-0.001, true), '€ 0,00'); assert.equal(round2(1.005), 1.01); assert.equal(amountInput(1250.5), '1250,50'); assert.equal(fmtNum(1234, 0), '1.234');
console.log('OK');
