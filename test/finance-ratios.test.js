import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expenseBreakdown} from '../assets/finance-ratios.js';

test('費用比率以淨營業額為基準，獎金不重複，保留超過百分之百',()=>{
 const duplicate={kind:'expense',name:'補貨獎金',amountCents:20000};
 const data=expenseBreakdown({netRevenueCents:100000,expenseCents:130000,replenishmentBonusCents:20000,attendanceBonusCents:10000,duplicateBonusEntries:[duplicate],entries:[duplicate,{kind:'expense',name:'薪資',amountCents:90000},{kind:'expense',name:'薪資',amountCents:10000},{kind:'cost',name:'進貨',amountCents:50000}]});
 assert.equal(data.totalPercent,130);assert.equal(data.rows.find(r=>r.name==='薪資').percent,100);assert.equal(data.rows.length,3);
});
test('淨營業額為零或負數時不產生無限比率',()=>{
 const data=expenseBreakdown({netRevenueCents:0,expenseCents:100,entries:[{kind:'expense',name:'運費',amountCents:100}]});
 assert.equal(data.totalPercent,null);assert.equal(data.rows[0].percent,null);
});
