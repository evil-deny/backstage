import {test} from 'node:test';
import assert from 'node:assert/strict';
import {depreciationForMonth} from '../assets/depreciation.js';
import {profitLoss} from '../assets/finance-model.js';
import {coverage,priorMonth} from '../assets/finance-insights.js';
const asset={id:'asset-1',kind:'asset',name:'冷凍設備',date:'2026-11-15',amountCents:10000,residualCents:1000,lifeMonths:7};
test('直線折舊按使用月份計提，尾月調整分位並停止',()=>{
 assert.equal(depreciationForMonth([asset],'2026-10').length,0);
 const months=['2026-11','2026-12','2027-01','2027-02','2027-03','2027-04','2027-05'];
 const rows=months.map(m=>depreciationForMonth([asset],m)[0]);
 assert.equal(rows.reduce((n,a)=>n+a.currentCents,0),9000);
 assert.equal(rows.at(-1).bookCents,1000);
 assert.equal(depreciationForMonth([asset],'2027-06')[0].currentCents,0);
 assert.equal(depreciationForMonth([{...asset,deletedAt:'yes'}],'2026-12').length,0);
});
test('折舊列入營業費用與損益，費用檢查顯示已計提',()=>{
 const r=profitLoss([{paidAt:'2026-12-05T00:00:00Z',lines:[{id:'fee-pillar',grossCents:10000}],creditCents:0}],[],'2026-12',[],[],null,[asset]);
 assert.equal(r.depreciationCents,1285);assert.equal(r.expenseCents,1285);assert.equal(r.operatingProfitCents,-1285);
 assert.equal(coverage(r).find(c=>c.name==='折舊').cents,1285);
 assert.equal(priorMonth('2026-01'),'2025-12');
});
