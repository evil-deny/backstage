import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {analyze} from '../assets/metrics.js';
test('分單完成的品項列入銷售，另一分單尚未出貨不列入，最後整單完成不重算',()=>{
 const company={id:'p1',name:'公司商品',qty:5,price:100,unit:'包',shippedQty:3,shipmentConfirmedAt:'now'},two={id:'p2',name:'兩天商品',qty:2,price:100,unit:'包',shippedQty:0},order={id:'o',status:'picking',items:[company,two],returns:[],createdAt:new Date().toISOString()};
 let result=analyze([order]);assert.equal(result.revenue,300);assert.equal(result.qty,3);assert.equal(result.pending,1);assert.equal(result.rows.length,1);
 order.status='shipped';two.shippedQty=2;two.shipmentConfirmedAt='later';result=analyze([order]);assert.equal(result.revenue,500);assert.equal(result.qty,5);assert.equal(result.pending,0);
});

test('公司庫存在闆娘區最下方，只列公司商品及可售次數，搜尋與更新不另查資料庫',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8');
 assert(html.indexOf('data-view="companyStock"')>html.indexOf('data-view="daily"'));assert(html.indexOf('data-view="companyStock"')<html.indexOf('id="otherNavTitle"'));
 const fields={companyStockSearch:{value:''},companyStockRows:{innerHTML:''}},context={$:id=>fields[id],esc:String,orders:[],products:[{name:'木耳',category:'公司庫存',stock:50},{name:'麵腸',category:'兩天一次',stock:9},{name:'白豆腐',category:'每日叫貨',stock:20},{name:'已刪除',category:'公司庫存',stock:30,deletedAt:'now'},{name:'零庫存',category:'公司庫存',stock:0},{name:'未控管',category:'公司庫存',stock:null},{name:'隱藏商品',category:'公司庫存',stock:8,orderVisible:false,customerVisible:false}]};
 vm.runInNewContext(src.slice(src.indexOf('function renderCompanyStock(){'),src.indexOf('function renderProducts(){')),context);
 context.renderCompanyStock();let result=fields.companyStockRows.innerHTML;
 for(const name of ['木耳','零庫存','未控管','隱藏商品'])assert(result.includes(name));for(const name of ['麵腸','白豆腐','已刪除'])assert(!result.includes(name));assert.match(result,/<strong>50<\/strong><span> \/ 次/);assert.match(result,/<strong>0<\/strong>/);assert.match(result,/未設定/);
 fields.companyStockSearch.value='木耳';context.products[0].stock=47;context.renderCompanyStock();result=fields.companyStockRows.innerHTML;assert.match(result,/<strong>47<\/strong>/);assert(!result.includes('隱藏商品'));fields.companyStockSearch.value='不存在';context.renderCompanyStock();assert.match(fields.companyStockRows.innerHTML,/沒有符合/);
 assert.match(html,/<th>商品<\/th><th>帳面庫存（次）<\/th><th>可售庫存（次）<\/th>/);
});
test('帳面為可售加有效訂單預留，實出或取消不再預留；兩欄皆紅色且商品清單移除庫存欄',()=>{
 const src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../assets/backstage.css',import.meta.url),'utf8');
 const fields={companyStockSearch:{value:''},companyStockRows:{innerHTML:''}},item={id:'p1',qty:3},context={$:id=>fields[id],esc:String,products:[{id:'p1',name:'木耳',category:'公司庫存',stock:50}],orders:[{status:'new',items:[item]},{status:'picking',items:[{id:'p1',qty:2}]},{status:'new',deletedAt:'now',items:[item]},{status:'cancelled',items:[item]},{status:'shipped',items:[item]},{status:'new',items:[{...item,custom:true}]},{status:'picking',items:[{...item,shipmentConfirmedAt:'now'}]}]};
 vm.runInNewContext(src.slice(src.indexOf('function renderCompanyStock(){'),src.indexOf('function renderProducts(){')),context);context.renderCompanyStock();assert.match(fields.companyStockRows.innerHTML,/<strong>55<\/strong>/);assert.match(fields.companyStockRows.innerHTML,/<strong>50<\/strong>/);
 context.orders[0].status='shipped';context.renderCompanyStock();assert.match(fields.companyStockRows.innerHTML,/<strong>52<\/strong>/);context.orders[1].status='cancelled';context.renderCompanyStock();assert(!fields.companyStockRows.innerHTML.includes('<strong>52</strong>'));assert.equal((fields.companyStockRows.innerHTML.match(/<strong>50<\/strong>/g)||[]).length,2);
 const products=html.slice(html.indexOf('<section id="productsView"'),html.indexOf('<section id="ordersView"'));assert(!products.includes('<th>可售庫存</th>'));assert(!src.slice(src.indexOf('function renderProducts(){'),src.indexOf('async function removeProducts(')).includes("p.stock+' 件'"));assert.match(css,/\.company-stock-quantity\{color:#b91c1c\}/);
});
