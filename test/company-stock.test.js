import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

test('公司庫存在闆娘區最下方，只列公司商品及可售次數，搜尋與更新不另查資料庫',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8');
 assert(html.indexOf('data-view="companyStock"')>html.indexOf('data-view="daily"'));assert(html.indexOf('data-view="companyStock"')<html.indexOf('id="otherNavTitle"'));
 const fields={companyStockSearch:{value:''},companyStockRows:{innerHTML:''}},context={$:id=>fields[id],esc:String,products:[{name:'木耳',category:'公司庫存',stock:50},{name:'麵腸',category:'兩天一次',stock:9},{name:'白豆腐',category:'每日叫貨',stock:20},{name:'已刪除',category:'公司庫存',stock:30,deletedAt:'now'},{name:'零庫存',category:'公司庫存',stock:0},{name:'未控管',category:'公司庫存',stock:null},{name:'隱藏商品',category:'公司庫存',stock:8,orderVisible:false,customerVisible:false}]};
 vm.runInNewContext(src.slice(src.indexOf('function renderCompanyStock(){'),src.indexOf('function renderProducts(){')),context);
 context.renderCompanyStock();let result=fields.companyStockRows.innerHTML;
 for(const name of ['木耳','零庫存','未控管','隱藏商品'])assert(result.includes(name));for(const name of ['麵腸','白豆腐','已刪除'])assert(!result.includes(name));assert.match(result,/<strong>50<\/strong><span> \/ 次/);assert.match(result,/<strong>0<\/strong>/);assert.match(result,/未設定/);
 fields.companyStockSearch.value='木耳';context.products[0].stock=47;context.renderCompanyStock();result=fields.companyStockRows.innerHTML;assert.match(result,/<strong>47<\/strong>/);assert(!result.includes('隱藏商品'));fields.companyStockSearch.value='不存在';context.renderCompanyStock();assert.match(fields.companyStockRows.innerHTML,/沒有符合/);
 assert.match(html,/<th>商品<\/th><th>可售庫存（次）<\/th>/);
});
