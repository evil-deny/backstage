import {displayItemName} from '../assets/order-display.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {dailyOrderGroups,aggregateOrderItems,orderDay,formatOrderDay} from '../assets/order-groups.js';
import {readFileSync} from 'node:fs';
import {shippedQuantity,shortageQuantity} from '../assets/fulfillment.js';

test('缺貨待補明細保留原貨款與缺少數量，補齊後清除標示，舊版實出計費不變',()=>{
 const src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8');
 const fields={orderSearch:{value:''},orderStatus:{value:'all'},orderChannel:{value:'all'},ordersList:{innerHTML:''}};
 const order={id:'FY-test',name:'缺貨測試',phone:'',channel:'order',createdAt:'2026-12-01T11:28:00Z',status:'shipped',shortagePolicy:'backorder',total:5020,returns:[],items:[{id:'p1',name:'白豆腐',price:210,qty:2,shippedQty:0,unit:'板'},{id:'p2',name:'炸四角',price:310,qty:4,shippedQty:0,unit:'籃'},{id:'p3',name:'大香干',price:215,qty:8,shippedQty:0,unit:'包'}]};
 const context={displayItemName,formatOrderDay,adminNotes:{markup:()=>''},dailyOrderGroups,aggregateOrderItems,orderDay,$:id=>fields[id],orders:[order],empty:'',paidOrderIds:new Set(),esc:String,money:v=>'NT$ '+v,orderLabel:String,sourceLabel:()=>'',shortageQuantity,shippedQuantity,status:{shipped:'已出貨',returned:'有退貨'}};
 vm.runInNewContext(src.slice(src.indexOf('function paymentBadge('),src.indexOf('function render(){')),context);
 vm.runInNewContext(src.slice(src.indexOf('function renderOrders(){'),src.indexOf('function renderAnalysis(){')),context);
 context.renderOrders();let html=fields.ordersList.innerHTML;
 assert.match(html,/缺貨待補/);assert.match(html,/缺貨待補 <strong>2<\/strong> \/ 板/);
 for(const amount of [420,1240,1720])assert(html.includes('NT$ '+amount));assert(!html.includes('<td>NT$ 0</td>'));
 order.items[0].shippedQty=1;context.renderOrders();assert.match(fields.ordersList.innerHTML,/缺貨待補 <strong>1<\/strong> \/ 板/);assert(fields.ordersList.innerHTML.includes('NT$ 420'));
 order.items.forEach(i=>i.shippedQty=i.qty);context.renderOrders();assert(!fields.ordersList.innerHTML.includes('缺貨待補'));assert(fields.ordersList.innerHTML.includes('已出貨'));
 delete order.shortagePolicy;order.items[0].shippedQty=0;context.renderOrders();assert(fields.ordersList.innerHTML.includes('<td>NT$ 0</td>'));assert(!fields.ordersList.innerHTML.includes('缺貨待補'));
 order.status='cancelled';context.renderOrders();assert.match(fields.ordersList.innerHTML,/data-action="restoreCancelled"/);assert.match(fields.ordersList.innerHTML,/還原訂單/);order.deletedAt='now';context.renderOrders();assert(!fields.ordersList.innerHTML.includes('data-action="restoreCancelled"'));
});
test('後台付款與出貨分開，總覽有星期且無單號，付款不需先出貨',()=>{
 const src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8'),start=src.indexOf('function paymentBadge('),end=src.indexOf('function render(){',start),context={displayItemName,formatOrderDay,adminNotes:{markup:()=>''},dailyOrderGroups,aggregateOrderItems,orderDay,paidOrderIds:new Set(['paid','paid-archived']),esc:String,money:String,orderLabel:String,sourceLabel:()=>'',sourceClass:()=>'',status:{new:'待出貨',picking:'揀貨中',shipped:'已出貨',returned:'有退貨',cancelled:'已取消'}};vm.runInNewContext(src.slice(start,end),context);
 assert.match(context.paymentBadge({id:'unpaid',channel:'order'}),/未付款/);assert.match(context.paymentBadge({id:'paid',channel:'order'}),/已付款/);assert.match(context.paymentBadge({id:'direct',channel:'customer',status:'new',paymentConfirmedAt:'now'}),/已付款/);assert.match(context.shippingBadge({status:'new'}),/待出貨/);
 const html=context.orderTable([{id:'FY-must-not-show',channel:'order',name:'甲',status:'new',paymentConfirmedAt:'now',createdAt:'2026-11-30T04:00:00Z',total:100}]);assert.match(html,/已付款/);assert.match(html,/待出貨/);assert.match(html,/11\/30 \(一\) 12:00/);assert(!html.includes('FY-must-not-show'));assert.match(html,/<th>出貨<\/th>/);assert.match(html,/<th>付款狀態<\/th>/);
 const card=src.slice(src.indexOf('function renderOrders(){'),src.indexOf('function renderAnalysis(){'));assert(card.includes('paymentBadge(o)'));assert(card.includes('orderDateLabel(o.createdAt)'));assert(!card.includes('data-order-payment='));
 const fields={orderSearch:{value:''},orderStatus:{value:'paid'},orderChannel:{value:'all'},ordersList:{innerHTML:''}};context.$=id=>fields[id];context.empty='';context.orders=[{id:'paid',name:'已繳人',phone:'',channel:'order',createdAt:'2026-11-30T04:00:00Z',status:'new',total:100,returns:[],items:[]},{id:'unpaid',name:'未繳人',phone:'',channel:'order',createdAt:'2026-11-30T04:00:00Z',status:'shipped',total:100,returns:[],items:[]}];vm.runInNewContext(card,context);context.renderOrders();assert(fields.ordersList.innerHTML.includes('已繳人'));assert(!fields.ordersList.innerHTML.includes('未繳人'));fields.orderStatus.value='unpaid';context.renderOrders();assert(fields.ordersList.innerHTML.includes('未繳人'));assert(!fields.ordersList.innerHTML.includes('已繳人'));
});


test('搜尋批發人按台灣日期合計三單且每張原單有獨立核對內容，其他日期與人員不混入',()=>{
 const src=readFileSync(new URL('../assets/backstage-app.js',import.meta.url),'utf8'),fields={orderSearch:{value:'甲'},orderDate:{value:'2026-12-05'},orderStatus:{value:'all'},orderChannel:{value:'all'},ordersList:{innerHTML:''}},item={id:'p',name:'麵腸',qty:2,unit:'包',price:100},base={name:'甲',phone:'',channel:'order',status:'new',createdAt:'2026-12-05T03:00:00Z',items:[item],returns:[],total:200,market:false},orders=[{...base,id:'o1'},{...base,id:'o2',items:[{...item,qty:3}],total:300},{...base,id:'o3',items:[{...item,qty:1}],total:100},{...base,id:'other-day',createdAt:'2026-12-04T03:00:00Z'},{...base,id:'other-person',name:'乙'}];
 const context={displayItemName,formatOrderDay,adminNotes:{markup:()=>''},dailyOrderGroups,aggregateOrderItems,orderDay,$:id=>fields[id],orders,esc:String,money:v=>'NT$ '+v,orderLabel:String,sourceNameLabel:()=>'',paymentBadge:()=>'',shippingBadge:()=>'',orderDateLabel:String,shippedQuantity,shortageQuantity,isOrderPaid:()=>false,empty:''};vm.runInNewContext(src.slice(src.indexOf('function renderOrders(){'),src.indexOf('function renderAnalysis(){')),context);context.renderOrders();const html=fields.ordersList.innerHTML;assert.match(html,/3 張訂單/);assert.match(html,/12\/5 \(六\)/);assert.match(html,/<details class="daily-originals" data-order-group=/);assert(!/<details class="daily-originals"[^>]* open>/.test(html));assert.match(html,/class="daily-total"/);assert.match(html,/class="order-total"/);assert.match(html,/<strong>6<\/strong> \/ 包/);assert.match(html,/NT\$ 600/);for(const id of ['o1','o2','o3'])assert(html.includes('第 '+(Number(id.slice(1)))+' 單 · '+id));assert(!html.includes('other-day'));assert(!html.includes('other-person'));
 orders[0].returns=[{id:'p',name:'麵腸',price:100,qty:1}];orders[0].status='returned';orders[0].shortagePolicy='backorder';orders[0].items=orders[0].items.map(i=>({...i,shippedQty:i.qty}));context.renderOrders();const returnedHtml=fields.ordersList.innerHTML;
 assert.match(returnedHtml,/<strong class="daily-total">NT\$ 600<\/strong>/);assert.equal((returnedHtml.match(/<strong class="order-total">NT\$ 200<\/strong>/g)||[]).length,1);assert(!returnedHtml.includes('<strong class="daily-total">NT$ 500</strong>'));assert.match(returnedHtml,/<th>已退貨<\/th>/);assert(orders[0].total===200&&orders[0].returns[0].qty===1);
 fields.orderDate.value='2026-12-04';context.renderOrders();assert.match(fields.ordersList.innerHTML,/1 張訂單/);assert(fields.ordersList.innerHTML.includes('other-day'));assert(!fields.ordersList.innerHTML.includes('單號 o1'));
});
