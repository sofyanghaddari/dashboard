// Rekenkern van de boekhouding. Draaien: TZ=Europe/Amsterdam node tests/ledger.test.mjs
import * as L from '../js/ledger.js';
import assert from 'node:assert/strict';
const r=(day,channel,amount,x={})=>({id:L.incomeId(day,channel||'taxi')+(x.s||''),date:new Date(day+'T12:00:00').toISOString(),amount,source:'daily',...(channel?{channel}:{}),...x});
const inv=(id,date,adminId,excl,rate,x={})=>({id,number:x.number||id,date,dueDate:date,adminId,status:'open',client:{name:'Klant'},lines:[{description:'Rit\nregel',vatRate:rate,amountExcl:excl,vatAmount:L.calcVat(excl,rate,false).vatAmount,amountIncl:L.calcVat(excl,rate,false).amountIncl}],totalExcl:excl,totalIncl:L.calcVat(excl,rate,false).amountIncl,...x});
const data={
 rides:[ r('2027-01-04','uber',100,{commission:25}), r('2027-01-05','cash',109), r('2027-01-05','adab',90,{invoiced:true}), r('2027-01-06','loon',80,{gross:100,tax:15}), r('2027-01-07','ns',54.5,{tips:0}),
         r('2027-02-03','bolt',200), r('2027-02-04','bolt',100), r('2026-10-02',null,150), r('2026-10-03',null,250), r('2026-11-03',null,300)],
 invoices:[inv('A1','2027-01-31','adab',90,0,{vatNote:'Btw vrijgesteld op grond van artikel 11'}), inv('O1','2027-01-20','olijfolie',100,21), inv('T1','2027-01-22','taxi',100,9,{channel:'ns'}), inv('T0','2026-10-20','taxi',100,9), inv('T9','2026-12-20','taxi',100,9),
   inv('V1','2027-03-02','olijfolie',50,0,{vatNote:'Btw verlegd.'}), inv('C1','2027-03-03','olijfolie',-20,21)],
 purchases:[{id:'p1',date:'2027-01-10',vendor:'Shell',category:'brandstof',amountExcl:100,vatRate:21,vatAmount:21,amountIncl:121},
  {id:'p2',date:'2027-01-11',vendor:'Resto',category:'horeca',amountExcl:100,vatRate:9,vatAmount:9,amountIncl:109},
  {id:'p3',date:'2027-01-12',vendor:'Decathlon',category:'materiaal',adminId:'adab',amountExcl:10,vatRate:21,vatAmount:2.1,amountIncl:12.1},
  {id:'p4',date:'2027-04-01',vendor:'Auto',category:'apparatuur',amountExcl:30000,vatRate:21,vatAmount:6300,amountIncl:36300,invest:{years:5,residual:6000}},
  {id:'p5',date:'2027-02-01',vendor:'Google',category:'marketing',amountExcl:50,vatRate:0,vatAmount:0,amountIncl:50,reverse:true}],
 expenses:[{id:'e1',name:'Verzekering',amount:200,frequency:'monthly'},{id:'e2',name:'Tanken',amount:60,frequency:'eenmalig',date:'2027-02-10'}],
 kmLog:[{id:'k1',date:'2027-01-05',km:100},{id:'k2',date:'2027-01-06',km:30,isPrivate:true}],
 books:[{id:'stmt-bolt-2027-02',channel:'bolt',ym:'2027-02',gross:436,commission:121,tips:5,vatMode:'21'},{id:'stmt-uber-2026-10',channel:'uber',ym:'2026-10',gross:327,commission:60.5,tips:0},{id:'day-2027-01-04',hours:8,km:150}],
};
const y=L.buildLedger(data,2027);
const q1=L.vatReturn(y,0);
// uber: gross 125 → excl 114.68 vat 10.32; cash 109→100/9; ns dag 54.5→50/4.5; bolt stmt 436→400/36; T1 100/9 → base 764.68, vat 68.82
assert.equal(q1.r['1b'].base,764.68); assert.equal(q1.r['1b'].vat,68.82);
assert.equal(q1.r['1a'].base,80); assert.equal(q1.r['1a'].vat,16.8);
assert.equal(q1.r['1e'].base,50); assert.equal(q1.vrij.base,90);
assert.equal(q1.r['4b'].base,50); assert.equal(q1.r['4b'].vat,10.5);
// voorbelasting: uber comm 25→4.34, bolt 121→21, shell 21, horeca 0, adab 0, google 10.5
assert.equal(q1.voor, Math.round((4.34+21+21+10.5)*100)/100);
assert.equal(q1.deadline,'2027-04-30'); assert.equal(L.quarterDeadline(2026,3),'2027-01-31'); assert.equal(L.quarterDeadline(2027,1),'2027-07-31');assert.equal(L.quarterDeadline(2027,2),'2027-10-31');
const pl=L.profitLoss(y);
assert.equal(pl.omzetTotal, Math.round((114.68+100+50+405+100+90+80+50)*100)/100);
assert.equal(pl.afschrijving, 24000/60*9);
assert.equal(pl.kosten.horeca,109); assert.equal(pl.kosten.materiaal,12.1); assert.equal(pl.beperkt,21.8);
const m=L.monthly(y); assert.equal(Math.round(m.resultaat.reduce((a,b)=>a+b,0)*100), Math.round(pl.winst*100)); assert.equal(Math.round(m.omzet.reduce((a,b)=>a+b,0)*100)/100,pl.omzetTotal);
// 2026
const z=L.buildLedger(data,2026);
// okt: legacy 400 - payout 266.5 = 133.5 rest; T0 niet geteld (legacy maand), T9 wel (dec geen dagregels)
assert.equal(z.income.find(x=>x.id==='rest-2026-10').received,133.5);
assert.ok(!z.income.some(x=>x.id==='T0')); assert.ok(z.income.some(x=>x.id==='T9'));
const dep=L.depreciation(y.investments[0].line,2032); assert.equal(dep.amount,24000/60*3); assert.equal(dep.bookEnd,6000);
const e=L.buildLedger({rides:[],invoices:[],purchases:[],expenses:[],kmLog:[],books:[]},2027); assert.equal(L.profitLoss(e).winst,0); assert.equal(L.vatReturn(e,0).total,0); L.audit(e); L.taxEstimate(e); L.monthly(e);
// prive-auto
const d2={...data,books:[...data.books,{id:'fy-2027',carMode:'prive'}]}; const p2=L.profitLoss(L.buildLedger(d2,2027)); assert.equal(p2.kmBedrag,62.5); assert.equal(Math.round(L.monthly(L.buildLedger(d2,2027)).resultaat.reduce((a,b)=>a+b,0)*100), Math.round(p2.winst*100));
console.log('OK');
