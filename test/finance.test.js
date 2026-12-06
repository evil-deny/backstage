import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profitLoss} from '../assets/finance-model.js';
test('收款制損益按台灣收款月、費用分類與手動成本支出計算，未收款不列入',()=>{
 const bill={id:'a',date:'2026-11-01',paidAt:'2026-11-30T16:30:00Z',lines:[{id:'p',grossCents:100000},{id:'fee-rent',grossCents:20000},{id:'fee-electricity',grossCents:10000},{id:'fee-pillar',grossCents:5000}],manualItems:[],creditCents:10000,payableCents:125000};
 const entries=[{kind:'cost',date:'2026-12-01',amountCents:40000},{kind:'expense',date:'2026-12-02',amountCents:15000},{kind:'expense',date:'2026-12-02',amountCents:99999,deletedAt:'now'},{kind:'expense',date:'2026-11-02',amountCents:99999}];const r=profitLoss([bill,{...bill,id:'unpaid',paidAt:null}],entries,'2026-12');assert.equal(r.receiptCount,1);assert.equal(r.rows.pillar,5000);assert.equal(r.rows.returns,-10000);assert.equal(r.incomeCents,125000);assert.equal(r.profitCents,70000);assert.equal(profitLoss([bill],[],'2026-11').incomeCents,0);
 const corrected=profitLoss([{...bill,payableCents:135000,creditCents:0,collectedCents:125000,paymentNeedsReview:true}],[],'2026-12');assert.equal(corrected.rows.review,-10000);assert.equal(corrected.incomeCents,125000);assert.equal(corrected.reviewCount,1);
 assert.equal(profitLoss([],entries,'2026-12').profitCents,-55000);
});
