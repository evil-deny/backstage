import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expenseBreakdown,revenueBreakdown} from '../assets/finance-ratios.js';

test('費用比率以淨營業額為基準，獎金不重複，保留超過百分之百',()=>{
 const duplicate={kind:'expense',name:'補貨獎金',amountCents:20000};
 const data=expenseBreakdown({netRevenueCents:100000,expenseCents:130000,replenishmentBonusCents:20000,attendanceBonusCents:10000,duplicateBonusEntries:[duplicate],entries:[duplicate,{kind:'expense',name:'薪資',amountCents:90000},{kind:'expense',name:'薪資',amountCents:10000},{kind:'cost',name:'進貨',amountCents:50000}]});
 assert.equal(data.totalPercent,130);assert.equal(data.rows.find(r=>r.name==='薪資').percent,100);assert.equal(data.rows.length,3);
});
test('淨營業額為零或負數時不產生無限比率',()=>{
 const data=expenseBreakdown({netRevenueCents:0,expenseCents:100,entries:[{kind:'expense',name:'運費',amountCents:100}]});
 assert.equal(data.totalPercent,null);assert.equal(data.rows[0].percent,null);
});

test('圓環比例四捨五入後合計為 100%',()=>{
 const data=expenseBreakdown({netRevenueCents:0,expenseCents:3,entries:['運費','薪資','水費'].map(name=>({kind:'expense',name,amountCents:1}))});
 assert.equal(data.rows.reduce((sum,row)=>sum+row.shareBasisPoints,0),10000);
 assert.deepEqual(data.rows.map(row=>row.shareBasisPoints).sort((a,b)=>b-a),[3334,3333,3333]);
});

test('商品成本、費用與營業利益以淨營業額為基準',()=>{
 const data=revenueBreakdown({netRevenueCents:100000,costCents:60000,expenseCents:25000,operatingProfitCents:15000,entries:[{kind:'expense',name:'薪資',amountCents:25000}]});
 assert.deepEqual(data.rows.map(r=>r.percent),[60,25,15]);
 assert.equal(data.slices.reduce((n,r)=>n+r.visiblePercent,0),100);
});
test('虧損保留實際比例並標記超支，零營業額不計算',()=>{
 const data=revenueBreakdown({netRevenueCents:100,costCents:90,expenseCents:30,operatingProfitCents:-20,entries:[{kind:'expense',name:'薪資',amountCents:30}]});
 assert.equal(data.overflow,20);assert.deepEqual(data.rows.map(r=>r.percent),[90,30,-20]);
 assert.equal(data.slices.reduce((n,r)=>n+r.visiblePercent,0),100);
 assert.equal(revenueBreakdown({netRevenueCents:0}).canDraw,false);
});
