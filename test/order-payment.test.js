import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('後台訂單與近期訂單沿用結帳收款狀態，已封存收款仍保留',()=>{
 const src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8'),start=src.indexOf('function paymentBadge('),end=src.indexOf('function render(){',start),context={paidOrderIds:new Set(['paid','paid-archived']),esc:String,money:String,orderLabel:String,sourceLabel:()=>'',sourceClass:()=>'',status:{new:'待出貨',picking:'揀貨中',shipped:'已出貨',returned:'有退貨',cancelled:'已取消'}};vm.runInNewContext(src.slice(start,end),context);
 assert.match(context.paymentBadge({id:'unpaid',channel:'order'}),/is-unpaid.*未收款/);assert.match(context.paymentBadge({id:'paid',channel:'order'}),/is-paid.*已收款/);assert.match(context.paymentBadge({id:'paid-archived',channel:'order'}),/已收款/);assert.equal(context.paymentBadge({id:'customer',channel:'customer'}),'');
 const html=context.orderTable([{id:'paid',channel:'order',name:'甲',status:'shipped',total:100}]);assert(!html.includes('已出貨'));assert.match(html,/已收款/);assert.equal((html.match(/<span class="billing-payment-status/g)||[]).length,1);
 for(const state of ['new','picking']){const badge=context.orderStatusBadge({id:'paid',channel:'order',status:state});assert.match(badge,/待出貨/);assert(!badge.includes('收款'));}
 assert.match(context.orderStatusBadge({id:'unpaid',channel:'order',status:'shipped'}),/未收款/);assert.match(context.orderStatusBadge({id:'paid',channel:'order',status:'returned'}),/已收款/);assert.match(context.orderStatusBadge({id:'paid',channel:'order',status:'cancelled'}),/已取消/);assert.match(context.orderStatusBadge({id:'customer',channel:'customer',status:'shipped'}),/已出貨/);
 const card=src.slice(src.indexOf('function renderOrders(){'),src.indexOf('function renderAnalysis(){'));assert(card.includes('orderStatusBadge(o)'));
});
