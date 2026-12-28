import {test} from 'node:test';import assert from 'node:assert/strict';import {analyzeProducts,productAnalysisCSV} from '../assets/product-analysis.js';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const date='2026-12-10T01:00:00Z',item=(id,qty,price,extra={})=>({id,name:id==='n'?'麵腸':'其他商品',qty,price,unit:'包',...extra}),order=(id,items,extra={})=>({id,channel:'order',createdAt:date,status:'shipped',items,returns:[],...extra});
const products=[{id:'n',name:'麵腸',orderUnit:'包',costCents:6000},{id:'p',name:'其他商品',orderUnit:'包',costCents:10000}];
test('麻辣臭豆腐 18 包換 1 籃，歷史與新單成本不重複放大',()=>{
 const p={id:'p',name:'麻辣臭豆腐',orderUnit:'籃(18包)',customerUnit:'包',customerUnitsPerOrderUnit:18,costCents:117000};
 const orders=[order('old',[item('p',18,75,{unit:'包'})]),order('new',[item('p',53,1350,{unit:'籃(18包)'})])];
 const r=analyzeProducts(orders,[p]);assert.equal(r.rows[0].soldQty,54);assert.equal(r.revenueCents,7290000);assert.equal(r.costCents,6318000);assert.equal(r.grossProfitCents,972000);assert.equal(r.grossMarginPercent,100*972000/7290000);
});
test('歷史件數與名稱依目前商品管理單位及名稱顯示並合併',()=>{
 const orders=[order('old',[item('p',2,100,{unit:'件',name:'舊名稱'})]),order('new',[item('p',3,100,{unit:'包'})])];
 const a=analyzeProducts(orders,products);assert.equal(a.rows.length,1);assert.equal(a.rows[0].unit,'包');assert.equal(a.rows[0].name,'其他商品');assert.equal(a.costCents,50000);
});
test('商品毛利扣除最新淨成本；費用與未出貨不計，其他商品退貨不顯示數量但金額仍正確',()=>{
 const orders=[order('a',[item('n',10,100),item('p',4,150),{id:'fee-rent',name:'租金位子',price:1000,qty:1,fee:true}],{returns:[{id:'n',qty:2,returnedAt:date},{id:'p',qty:1,returnedAt:date}]}),order('pending',[item('n',100,100)],{status:'new'}),order('deleted',[item('n',100,100)],{deletedAt:'now'})];
 const a=analyzeProducts(orders,products);assert.equal(a.revenueCents,125000);assert.equal(a.costCents,78000);assert.equal(a.grossProfitCents,47000);assert.equal(a.noodleReturnedQty,2);assert.equal(a.rows.length,2);assert.equal(a.rows.find(r=>r.id==='p').noodle,false);const csv=productAnalysisCSV(a);assert.equal(csv[0].length,9);assert.equal(csv.find(r=>r[0]==='p')[3],'');assert.equal(csv.find(r=>r[0]==='n')[3],2);assert(!csv[0].includes('銷售數量'));assert(!csv[0].includes('淨數量'));
});
test('跨月退貨依台灣退貨日期，獨立麵腸退貨不需原訂單，不受是否已抵扣影響且刪除紀錄排除',()=>{
 const source=order('old',[item('n',10,100)],{createdAt:'2026-11-30T15:59:00Z',returns:[{id:'n',qty:2,returnedAt:'2026-11-30T16:01:00Z'},{id:'n',qty:99,deletedAt:'now',returnedAt:date}]}),manualReturns=[{source:'staff-return',id:'manual',productId:'n',name:'麵腸',inventoryUnit:'包',unit:'包',date:'2026-12-03',qty:3,amountCents:30000},{source:'staff-return',id:'deleted',productId:'n',date:'2026-12-03',qty:99,amountCents:99999,deletedAt:'now'},{source:'staff-return',id:'future',productId:'n',date:'2027-01-01',qty:99,amountCents:99999}];
 const a=analyzeProducts([source],products,{from:'2026-12-01',to:'2026-12-31',manualReturns});assert.equal(a.noodleReturnedQty,5);assert.equal(a.revenueCents,-50000);assert.equal(a.costCents,-30000);assert.equal(a.grossProfitCents,-20000);assert.equal(a.rows[0].netQty,-5);assert.equal(analyzeProducts([source],products,{channel:'customer',manualReturns}).noodleReturnedQty,0);
});
test('批發箱與顧客包使用正確成本換算，修改最新成本會重新計算歷史毛利，缺成本不當成0',()=>{
 const p={id:'p',name:'商品',orderUnit:'箱',customerUnit:'包',customerUnitsPerOrderUnit:10,costCents:60000},orders=[order('wholesale',[item('p',1,900,{unit:'箱'})]),order('retail',[item('p',10,100)],{channel:'customer',returns:[{id:'p',qty:2,returnedAt:date}]})];
 let a=analyzeProducts(orders,[p]);assert.equal(a.costCents,108000);assert.equal(a.revenueCents,170000);assert.equal(a.grossProfitCents,62000);a=analyzeProducts(orders,[{...p,costCents:30000}]);assert.equal(a.costCents,54000);assert.equal(a.grossProfitCents,116000);a=analyzeProducts(orders,[{...p,customerUnitsPerOrderUnit:null}]);assert.equal(a.costCents,null);assert.equal(a.grossProfitCents,null);assert.equal(a.missingCostCount,1);assert(productAnalysisCSV(a).flat().includes('成本待補'));assert.equal(analyzeProducts(orders,[{...p,costCents:0}]).costCents,0);
});
test('成本保留換算精度後加總，時價採正式結帳單價，未定價毛利不假裝已知',()=>{
 const o=order('fraction',[item('p',3,100)],{channel:'customer'}),p={id:'p',orderUnit:'箱',customerUnit:'包',customerUnitsPerOrderUnit:3,costCents:10001};assert.equal(analyzeProducts([o],[p]).costCents,10001);
 const market=order('market',[item('p',2,0,{market:true,settlementPriceCents:15000})],{channel:'customer'}),bills=[{lines:[{orderId:'market',id:'p',unitPriceCents:20000}]}];let a=analyzeProducts([market],[{...p,costCents:15000}],{bills});assert.equal(a.revenueCents,40000);assert.equal(a.costCents,10000);assert.equal(a.grossProfitCents,30000);a=analyzeProducts([{...market,items:[item('p',2,0,{market:true})]}],[p]);assert.equal(a.unpricedQty,2);assert.equal(a.grossProfitCents,null);assert(productAnalysisCSV(a).flat().includes('時價待定'));
});
test('部分出貨只算確認出貨的品項，歷史訂單保留數量與金額',()=>{
 const o=order('partial',[item('n',2,100,{shippedQty:1,shipmentConfirmedAt:date}),item('p',10,150)],{status:'picking'}),before=JSON.stringify(o),a=analyzeProducts([o],products);assert.equal(a.revenueCents,10000);assert.equal(a.costCents,6000);assert.equal(a.rows.length,1);assert.equal(JSON.stringify(o),before);
});
test('毛利率與毛利排行依金額，並列同名次；待確認排最後且切換營收排序不改名次',()=>{
 const catalog=[['a',9000],['b',1000],['c',1000],['loss',20000],['missing',null]].map(([id,costCents])=>({id,name:'其他商品',orderUnit:'包',costCents}));
 const orders=[order('rank',[item('a',1,200),item('b',2,100),item('c',1,190),item('loss',1,100),item('missing',1,1000)])],a=analyzeProducts(orders,catalog);
 assert.deepEqual(a.rows.map(r=>r.id),['b','c','a','loss','missing']);assert.deepEqual(a.rows.map(r=>r.profitRank),[1,1,3,4,null]);assert.equal(a.rows[0].grossMarginPercent,90);assert.equal(a.rows.find(r=>r.id==='loss').grossMarginPercent,-100);assert.equal(a.grossMarginPercent,null);
 const revenue=analyzeProducts(orders,catalog,{sort:'revenue'});assert.equal(revenue.rows[0].id,'missing');assert.equal(revenue.rows.find(r=>r.id==='b').profitRank,1);const csv=productAnalysisCSV(revenue);assert.equal(csv[1][1],'其他商品');assert.equal(csv[1][8],'待確認');assert.equal(csv.find(r=>r[0]==='b')[7],90);assert.equal(csv.find(r=>r[0]==='b')[8],1);
 const known=analyzeProducts([order('known',[item('a',1,200),item('b',2,100)])],catalog);assert.equal(known.grossMarginPercent,72.5);
});
test('淨營收為零、負數與時價未定不產生誤導毛利率或排名',()=>{
 const zero=analyzeProducts([order('zero',[item('n',1,100)],{returns:[{id:'n',qty:1,returnedAt:date}]})],products);assert.equal(zero.grossMarginPercent,null);assert.equal(zero.rows[0].grossMarginPercent,null);assert.equal(zero.rows[0].grossProfitCents,0);
 const negative=analyzeProducts([] ,products,{manualReturns:[{source:'staff-return',productId:'n',date:'2026-12-10',qty:1,amountCents:10000}]});assert.equal(negative.grossMarginPercent,null);assert.equal(negative.rows[0].grossMarginPercent,null);assert.equal(negative.rows[0].profitRank,1);
 const pending=analyzeProducts([order('market',[item('n',1,0,{market:true})])],products);assert.equal(pending.rows[0].profitRank,null);assert.equal(pending.rows[0].grossMarginPercent,null);assert.equal(pending.grossMarginPercent,null);
});
test('商品分析介面與匯出不列銷售數量，只有麵腸顯示退貨包數並列成本毛利',()=>{
 const src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8'),fields={dateFrom:{value:''},dateTo:{value:''},analysisChannel:{value:'all'},analysisSort:{value:'profit'},analysisMetrics:{innerHTML:''},analysisRows:{innerHTML:''}},context={$:id=>fields[id],orders:[order('ui',[item('n',2,100),item('p',1,150)],{returns:[{id:'n',qty:1,returnedAt:date}]})],products,deletedProducts:[],analysisData:{bills:[],manualReturns:[]},analyzeProducts,esc:String,money:v=>'NT$ '+v,metric:(title,value,sub)=>title+':'+value+':'+sub,productCode:p=>p.id,toast:()=>{}};
 vm.runInNewContext(src.slice(src.indexOf('function renderAnalysis(){'),src.indexOf('let editedUnitKey=')),context);context.renderAnalysis();assert(fields.analysisMetrics.innerHTML.includes('商品成本'));assert(fields.analysisMetrics.innerHTML.includes('商品毛利'));assert(fields.analysisMetrics.innerHTML.includes('毛利率'));assert(fields.analysisRows.innerHTML.includes('40.0%'));assert(fields.analysisRows.innerHTML.includes('analysis-profit-rank'));fields.analysisSort.value='revenue';context.renderAnalysis();assert(fields.analysisRows.innerHTML.indexOf('<strong>其他商品</strong>')<fields.analysisRows.innerHTML.indexOf('<strong>麵腸</strong>'));assert(!fields.analysisMetrics.innerHTML.includes('麵腸退貨'));assert(fields.analysisRows.innerHTML.includes('<strong>麵腸</strong><span class="analysis-return-tag">退貨 1 包</span>'));assert.equal((fields.analysisRows.innerHTML.match(/analysis-return-tag/g)||[]).length,1);
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),section=html.slice(html.indexOf('<section id="analyticsView"'),html.indexOf('<dialog',html.indexOf('<section id="analyticsView"')));assert(!section.includes('<th>銷售數量</th>'));assert(!section.includes('<th>退貨數量（麵腸）</th>'));assert(section.includes('<th>商品成本</th>'));assert(section.includes('<th>商品毛利</th>'));
});
