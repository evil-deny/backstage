import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profitLoss} from '../assets/finance-model.js';
import {unitCostCents} from '../assets/unit-cost.js';
import {defaultBonusSettings} from '../assets/bonus-model.js';

test('財務成本將 18 包折算一籃，與新單合併計算',()=>{
 const products=[{id:'p',orderUnit:'籃(18包)',customerUnit:'包',customerUnitsPerOrderUnit:18,costCents:117000}];
 const bill={paidAt:'2026-12-06T00:00:00Z',lines:[{id:'p',qty:18,unit:'包',grossCents:135000},{id:'p',qty:53,unit:'籃(18包)',grossCents:7155000}]};
 const r=profitLoss([bill],[],'2026-12',products);assert.equal(r.salesCostCents,6318000);assert.equal(r.grossProfitCents,972000);
});

test('未登記成本的商品即使沒有收款也列入待確認，零成本不列入',()=>{
 const r=profitLoss([],[],'2026-12',[{id:'a',name:'白豆腐',orderUnit:'板',costCents:null},{id:'b',name:'零成本',costCents:0},{id:'c',name:'已刪除',deletedAt:'now'}]);
 assert.deepEqual(r.costChecklist.map(p=>p.id),['a']);assert.equal(r.estimated,false);assert.equal(r.costChecklist[0].qty,null);
});

test('當月補貨及全勤獎金列入營業費用，手動同名獎金不重複',()=>{
 const orders=[{id:'o',channel:'order',name:'測試',createdAt:'2026-12-06T00:00:00Z',status:'shipped',items:[{id:'p',qty:1,price:180000}]}];
 const days=Object.fromEntries(Array.from({length:22},(_,i)=>['2026-12-'+String(i+1).padStart(2,'0'),'work']));
 const entries=[{kind:'expense',name:'補貨獎金',date:'2026-12-06',amountCents:200000},{kind:'expense',name:'運費',date:'2026-12-06',amountCents:10000}];
 const r=profitLoss([],entries,'2026-12',[],orders,{settings:defaultBonusSettings(),attendance:[{days}]});
 assert.equal(r.replenishmentBonusCents,200000);assert.equal(r.attendanceBonusCents,200000);
 assert.equal(r.expenseCents,410000);assert.equal(r.duplicateBonusEntries.length,1);assert.equal(r.profitCents,-410000);
});

test('歷史批發統一採目前商品成本與單位',()=>{
 const products=[{id:'p',name:'布雞',orderUnit:'條',customerUnit:'條',costCents:12000}];
 const orders=[{id:'o',channel:'order',items:[{id:'p',unit:'件'}]}];
 const bill={paidAt:'2026-12-06T00:00:00Z',lines:[{id:'p',orderId:'o',name:'布雞',unit:'件',qty:2,grossCents:40000}],payableCents:40000};
 const r=profitLoss([bill],[],'2026-12',products,orders);
 assert.equal(r.salesCostCents,24000);assert.equal(r.missingCosts.length,0);assert.equal(r.estimated,false);
 assert.equal(profitLoss([bill],[],'2026-12',products,[]).salesCostCents,24000);
 assert.equal(unitCostCents({orderUnit:'包（15條）',costCents:15000},'1包15條').value,15000);
});
test('收款制損益按台灣收款月、費用分類與手動成本支出計算，未收款不列入',()=>{
 const bill={id:'a',date:'2026-11-01',paidAt:'2026-11-30T16:30:00Z',lines:[{id:'p',grossCents:100000},{id:'fee-rent',grossCents:20000},{id:'fee-electricity',grossCents:10000},{id:'fee-pillar',grossCents:5000}],manualItems:[],creditCents:10000,payableCents:125000};
 const entries=[{kind:'cost',date:'2026-12-01',amountCents:40000},{kind:'expense',date:'2026-12-02',amountCents:15000},{kind:'expense',date:'2026-12-02',amountCents:99999,deletedAt:'now'},{kind:'expense',date:'2026-11-02',amountCents:99999}];const r=profitLoss([bill,{...bill,id:'unpaid',paidAt:null}],entries,'2026-12');assert.equal(r.receiptCount,1);assert.equal(r.rows.pillar,5000);assert.equal(r.rows.returns,-10000);assert.equal(r.incomeCents,125000);assert.equal(r.profitCents,70000);assert.equal(profitLoss([bill],[],'2026-11').incomeCents,0);
 const corrected=profitLoss([{...bill,payableCents:135000,creditCents:0,collectedCents:125000,paymentNeedsReview:true}],[],'2026-12');assert.equal(corrected.rows.review,-10000);assert.equal(corrected.incomeCents,125000);assert.equal(corrected.reviewCount,1);
 assert.equal(profitLoss([],entries,'2026-12').profitCents,-55000);
});

test('最新商品成本自動帶入歷史收款，按實際抵扣數量沖回成本，毛利與淨利率逐層計算',()=>{
 const products=[{id:'p',name:'豆腐',orderUnit:'包',costCents:6000}],bill={id:'costed',paidAt:'2026-12-06T00:00:00Z',date:'2026-11-01',lines:[{id:'p',name:'豆腐',qty:10,unit:'包',grossCents:100000,unitCostCents:1},{id:'fee-rent',name:'租金位子',grossCents:10000},{id:'fee-electricity',name:'廠電費',grossCents:5000},{id:'fee-pillar',name:'柱錢',grossCents:5000}],credits:[{productId:'p',name:'豆腐',qty:5,unit:'包',unitPriceCents:10000,amountCents:50000,appliedCents:20000}],creditCents:20000,payableCents:100000};
 const entries=[{kind:'cost',date:'2026-12-01',amountCents:2000},{kind:'expense',date:'2026-12-02',amountCents:10000,name:'運費'}],r=profitLoss([bill],entries,'2026-12',products);assert.equal(r.netRevenueCents,80000);assert.equal(r.salesCostCents,60000);assert.equal(r.returnCostCents,12000);assert.equal(r.autoCostCents,48000);assert.equal(r.costCents,50000);assert.equal(r.grossProfitCents,30000);assert.equal(r.grossMargin,37.5);assert.equal(r.operatingProfitCents,20000);assert.equal(r.operatingMargin,25);assert.equal(r.otherIncomeCents,20000);assert.equal(r.profitCents,40000);assert.equal(r.netMargin,50);assert.equal(r.estimated,false);
 const changed=profitLoss([bill],entries,'2026-12',[{...products[0],costCents:8000}]);assert.equal(changed.salesCostCents,80000);assert.equal(changed.profitCents,24000);assert.equal(changed.grossMargin,17.5);
 const free=profitLoss([bill],entries,'2026-12',[{...products[0],costCents:0}]);assert.equal(free.autoCostCents,0);assert.equal(free.estimated,false);
});

test('未設定成本與歷史單位不同會明列待確認，零或負淨營業額不產生無限比率，其他費用退抵不扣商品營業額',()=>{
 const bill={id:'missing',paidAt:'2026-12-06T00:00:00Z',date:'2026-12-01',lines:[{id:'p',name:'麵腸',qty:2,unit:'5斤',grossCents:36000},{id:'fee-rent',name:'租金位子',grossCents:10000}],credits:[{name:'租金位子',appliedCents:5000}],creditCents:5000,payableCents:41000};
 const unknown=profitLoss([bill],[],'2026-12',[{id:'p',name:'麵腸',orderUnit:'5斤',costCents:null}]);assert.equal(unknown.estimated,true);assert.equal(unknown.missingCosts[0].reason,'商品成本未設定');assert.equal(unknown.netRevenueCents,36000);assert.equal(unknown.otherIncomeCents,5000);assert.equal(unknown.profitCents,41000);
 const mismatch=profitLoss([bill],[],'2026-12',[{id:'p',name:'麵腸',orderUnit:'斤',costCents:1000}]);assert.equal(mismatch.salesCostCents,2000);assert.equal(mismatch.missingCosts.length,0);const zero=profitLoss([],[],'2026-12');for(const field of ['grossMargin','operatingMargin','netMargin','costRate','expenseRate'])assert.equal(zero[field],null);
 const negative=profitLoss([{...bill,lines:[],credits:[],creditCents:10000,payableCents:0}],[],'2026-12');assert.equal(negative.netRevenueCents,-10000);assert.equal(negative.grossMargin,null);
});

test('原單退貨依商品身分找最新成本，商品改名不影響沖回；缺少原單時不猜同名不同商品',()=>{
 const products=[{id:'p',name:'新麵腸名稱',orderUnit:'包',costCents:12000}],order={id:'source',items:[{id:'p',name:'舊麵腸名稱'}],returns:[{id:'p',name:'舊麵腸名稱',qty:2}]},bill={paidAt:'2026-12-06T00:00:00Z',lines:[{id:'p',name:'新麵腸名稱',qty:5,unit:'包',grossCents:90000}],credits:[{key:'source:0',orderId:'source',name:'舊麵腸名稱',unit:'包',unitPriceCents:18000,appliedCents:9000}],creditCents:9000,payableCents:81000};const r=profitLoss([bill],[],'2026-12',products,[order]);assert.equal(r.salesCostCents,60000);assert.equal(r.returnCostCents,6000);assert.equal(r.profitCents,27000);assert.equal(r.estimated,false);
});

test('獨立麵腸退貨以登記的每包庫存單位換回商品成本，不把包與5斤誤判成不同商品',()=>{
 const bill={paidAt:'2026-12-06T00:00:00Z',lines:[{id:'n',name:'麵腸',qty:10,unit:'5斤',grossCents:180000}],credits:[{source:'staff-return',productId:'n',name:'麵腸',unit:'包',inventoryUnit:'5斤',qty:2,unitPriceCents:18000,appliedCents:36000}],creditCents:36000,payableCents:144000};const r=profitLoss([bill],[],'2026-12',[{id:'n',name:'麵腸',orderUnit:'5斤',costCents:10000}]);assert.equal(r.returnCostCents,20000);assert.equal(r.autoCostCents,80000);assert.equal(r.estimated,false);
});

test('顧客訂單依目前換算比例計算，缺少比例列待確認',()=>{
 const products=[{id:'p',name:'商品',orderUnit:'箱',customerUnit:'包',customerUnitsPerOrderUnit:10,costCents:60000}];
 const orders=[{id:'retail',channel:'customer'}];
 const bill={paidAt:'2026-12-08T00:00:00Z',lines:[{id:'p',orderId:'retail',name:'商品',qty:6,unit:'包',grossCents:60000}],credits:[{productId:'p',orderId:'retail',name:'商品',qty:2,unit:'包',unitPriceCents:10000,appliedCents:20000}],creditCents:20000,payableCents:40000};
 const r=profitLoss([bill],[],'2026-12',products,orders);
 assert.equal(r.salesCostCents,36000);assert.equal(r.returnCostCents,12000);assert.equal(r.grossProfitCents,16000);assert.equal(r.estimated,false);
 assert.equal(profitLoss([bill],[],'2026-12',[{...products[0],customerUnitsPerOrderUnit:null}],orders).estimated,true);
 const fraction=profitLoss([{paidAt:bill.paidAt,lines:[{id:'p',orderId:'retail',qty:3,unit:'包',grossCents:20000}],creditCents:0,payableCents:20000}],[],'2026-12',[{...products[0],customerUnitsPerOrderUnit:3,costCents:10001}],orders);
 assert.equal(fraction.salesCostCents,10001);
});
