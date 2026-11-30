import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('後台付款與出貨分開，總覽有星期且無單號，付款不需先出貨',()=>{
 const src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8'),start=src.indexOf('function paymentBadge('),end=src.indexOf('function render(){',start),context={paidOrderIds:new Set(['paid','paid-archived']),esc:String,money:String,orderLabel:String,sourceLabel:()=>'',sourceClass:()=>'',status:{new:'待出貨',picking:'揀貨中',shipped:'已出貨',returned:'有退貨',cancelled:'已取消'}};vm.runInNewContext(src.slice(start,end),context);
 assert.match(context.paymentBadge({id:'unpaid',channel:'order'}),/未付款/);assert.match(context.paymentBadge({id:'paid',channel:'order'}),/已付款/);assert.match(context.paymentBadge({id:'direct',channel:'customer',status:'new',paymentConfirmedAt:'now'}),/已付款/);assert.match(context.shippingBadge({status:'new'}),/待出貨/);
 const html=context.orderTable([{id:'FY-must-not-show',channel:'order',name:'甲',status:'new',paymentConfirmedAt:'now',createdAt:'2026-11-30T04:00:00Z',total:100}]);assert.match(html,/已付款/);assert.match(html,/待出貨/);assert.match(html,/11\/30 \(一\) 12:00/);assert(!html.includes('FY-must-not-show'));assert.match(html,/<th>出貨<\/th>/);assert.match(html,/<th>付款狀態<\/th>/);
 const card=src.slice(src.indexOf('function renderOrders(){'),src.indexOf('function renderAnalysis(){'));assert(card.includes('paymentBadge(o)'));assert(card.includes('orderDateLabel(o.createdAt)'));assert(card.includes('data-order-payment="confirmPayment"'));
});
