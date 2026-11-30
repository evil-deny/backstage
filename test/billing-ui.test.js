import {billDateLabel} from '../assets/billing-date.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initBilling} from '../assets/billing-ui.js';
import {buildBill} from '../assets/billing-model.js';
import {billImageRows} from '../assets/billing-image.js';
test('結帳僅選既有批發人、移除電話並提供可選費用，訂單租金照常計算',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),elements=new Map();for(const [,id]of html.matchAll(/id="([^"]+)"/g))elements.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,addEventListener(type,fn){this['on'+type]=fn;},querySelectorAll:()=>[],showModal(){},close(){}});
 for(const id of ['billingName','billingPhone','billingPersonFields'])assert(!elements.has(id));
 globalThis.document={getElementById:id=>{assert(elements.has(id),'Unexpected element '+id);return elements.get(id);},addEventListener(){}};
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),orders=[{id:'test-order',name:'測試人',phone:'0912345678',channel:'order',createdAt:date+'T00:00:00+08:00',status:'shipped',revision:1,items:[{id:'p1',name:'豆腐',category:'每日叫貨',qty:2,shippedQty:2,price:100,unit:'板'},{id:'fee-rent',name:'租金位子（景美）',category:'額外費用',qty:1,shippedQty:1,price:2500,unit:'筆',custom:true}],returns:[]}];let sent;
 try{const ui=initBilling({api:async(path,method,body)=>{sent=body;return {...buildBill(body,orders,[],[],[]),id:'test-invoice',paidAt:null};},ask:async()=>true,toast:()=>{},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:fn=>fn(),csv:()=>{}});elements.get('billingRecordFilter').value='active';ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});
 assert.match(elements.get('billingPerson').innerHTML,/>測試人<\/option>/);assert(!elements.get('billingPerson').innerHTML.includes('未填電話'));assert(!elements.get('billingOrderLines').innerHTML.includes('下方輸入'));assert.equal(elements.get('createBill').disabled,false);assert(!elements.has('billingDateWeekday'));
 await elements.get('createBill').onclick();assert.equal(sent.rent,0);assert.equal(sent.utilities,0);assert.deepEqual(sent.manualItems,[]);assert.equal(sent.person.phone,'0912345678');assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,700/);assert(!elements.get('billDetailBody').innerHTML.includes('0912345678'));
 const bill=buildBill(sent,orders,[],[],[]),rows=billImageRows(bill);assert.equal(bill.payableCents,270000);assert(!rows.some(r=>r.text==='租金'||r.text==='廠電費'||r.text==='手填品項合計'));assert(rows.some(r=>r.name==='租金位子（景美）'));
 orders[0].items[0].market=true;orders[0].items[0].price=0;ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});assert.match(elements.get('billingOrderLines').innerHTML,/data-market=/);assert.equal(elements.get('createBill').disabled,true);elements.get('billingOrderLines').querySelectorAll=()=>[{value:'150',dataset:{market:JSON.stringify(['test-order','p1'])}}];elements.get('billingOrderLines').oninput();assert.equal(elements.get('createBill').disabled,false);await elements.get('createBill').onclick();assert.equal(sent.marketPrices[JSON.stringify(['test-order','p1'])],150);assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,800/);
 elements.get('billingRentEnabled').checked=true;elements.get('billingRentEnabled').onchange();elements.get('billingRent').value='100';elements.get('billingRent').oninput();elements.get('billingUtilitiesEnabled').checked=true;elements.get('billingUtilitiesEnabled').onchange();elements.get('billingUtilities').value='50';elements.get('billingUtilities').oninput();assert.equal(elements.get('billingRentField').hidden,false);await elements.get('createBill').onclick();assert.equal(sent.rent,100);assert.equal(sent.utilities,50);assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,950/);assert.equal(elements.get('billingRentEnabled').checked,false);assert.equal(elements.get('billingRentField').hidden,true);
 elements.get('billingRent').value='999';elements.get('billingUtilities').value='999';await elements.get('createBill').onclick();assert.equal(sent.rent,0);assert.equal(sent.utilities,0);
 }finally{delete globalThis.document;}
});


test('頁首收款依批發人與日期篩選，可直接標記並更新開啟中的結帳明細',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map(),events={};let modalCalls=0,lastTask;
 for(const [,id]of html.matchAll(/id="([^"]+)"/g))els.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,open:false,addEventListener(){},querySelectorAll:()=>[],showModal(){this.open=true;modalCalls++;}});
 globalThis.document={getElementById:id=>{assert(els.has(id),id);return els.get(id);},addEventListener:(type,fn)=>events[type]=fn};
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),base={id:'invoice-target',person:{name:'甲',phone:''},date,orders:[{id:'order-a'}],lines:[],manualItems:[],credits:[],paidAt:null,rentCents:0,utilitiesCents:0,goodsCents:10000,manualCents:0,creditCents:0,payableCents:10000,carryCents:0};
 const data={revision:0,bills:[base,{...base,id:'other-day',date:'2020-01-01'},{...base,id:'other-person',person:{name:'乙',phone:''}},{...base,id:'paid-current',paidAt:'2026-11-30',payableCents:5000}],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};let ui,paidCalls=0;
 const click=async dataset=>{events.click({target:{closest:()=>({dataset,disabled:false})}});await lastTask;};
 try{ui=initBilling({api:async(path,method,body)=>{assert.equal(path,'admin/billing/paid');assert.equal(body.invoiceId,'invoice-target');paidCalls++;data.bills=data.bills.map(b=>b.id===body.invoiceId?{...b,paidAt:'2026-11-30T01:00:00Z'}:b);return data.bills[0];},ask:async()=>true,toast:()=>{},getOrders:()=>[],getProducts:()=>[],refresh:async()=>ui.update(data),run:fn=>(lastTask=fn()),csv:()=>{}});els.get('billingRecordFilter').value='active';els.get('billingPerson').value=JSON.stringify(['甲','']);ui.update(data);
 const top=els.get('billingQuickPayments').innerHTML;assert(top.includes('invoice-target'));assert(top.includes('paid-current'));assert(!top.includes('other-day'));assert(!top.includes('other-person'));assert.match(els.get('billingPaymentSummary').innerHTML,/未收款 · 1 張/);
 await click({showBill:'invoice-target'});assert.equal(modalCalls,1);assert.match(els.get('billDetailBody').innerHTML,/data-pay-bill="invoice-target"/);
 await click({payBill:'invoice-target'});assert.equal(paidCalls,1);assert.match(els.get('billingPaymentSummary').innerHTML,/未收款 · 0 張/);assert.match(els.get('billingPaymentSummary').innerHTML,/已收款 · 2 張/);assert(!els.get('billingQuickPayments').innerHTML.includes('data-pay-bill="invoice-target"'));assert(!els.get('billDetailBody').innerHTML.includes('data-pay-bill='));assert.match(els.get('billDetailBody').innerHTML,/✓ 已收款/);assert.equal(modalCalls,1);
 }finally{delete globalThis.document;}
});


test('結帳日期標示正確星期，不受裝置時區影響',()=>{
 assert.equal(billDateLabel('2026-11-30'),'2026-11-30（週一）');assert.equal(billDateLabel('2026-12-01'),'2026-12-01（週二）');assert.equal(billDateLabel('2026-11-29'),'2026-11-29（週日）');assert.equal(billDateLabel('2026-02-30'),'2026-02-30');
});


test('全部日期待處理清單可直接帶入正確人與日期，未出貨收款僅由批發結帳操作',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map(),events={};for(const [,id]of html.matchAll(/id="([^"]+)"/g))els.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,addEventListener(){},querySelectorAll:()=>[],scrollIntoView(){},showModal(){}});
 globalThis.document={getElementById:id=>{assert(els.has(id),id);return els.get(id);},addEventListener:(type,fn)=>events[type]=fn};let lastTask,ui,sent;
 const date='2026-11-28',orders=[{id:'queue-new',name:'待出貨者',phone:'',channel:'order',createdAt:date+'T01:00:00+08:00',status:'new',revision:1,total:100,items:[{id:'p1',name:'商品',qty:1,price:100,unit:'包',picked:false}],returns:[]},{id:'queue-ready',name:'已出貨者',phone:'',channel:'order',createdAt:'2026-11-30T01:00:00+08:00',status:'shipped',revision:1,total:50,items:[{id:'p2',name:'商品二',qty:1,price:50,unit:'包',shippedQty:1}],returns:[]}];const data={revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};
 const click=async dataset=>{events.click({target:{closest:()=>({dataset,disabled:false})}});await lastTask;};
 try{ui=initBilling({api:async(path,method,body)=>{sent={path,method,body};orders[0].paymentConfirmedAt='now';orders[0].revision++;data.revision++;return orders[0];},ask:async()=>true,toast:()=>{},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>ui.update(data),run:fn=>(lastTask=fn()),csv:()=>{}});els.get('billingRecordFilter').value='active';ui.update(data);
 assert.equal(els.get('billingPerson').value,JSON.stringify(['已出貨者','']));assert.equal(els.get('billingDate').value,'2026-11-30');assert.match(els.get('billingQueueList').innerHTML,/待出貨者/);assert.match(els.get('billingQueueList').innerHTML,/2026-11-28/);assert.match(els.get('billingQueueList').innerHTML,/已出貨者/);
 await click({openBillingPerson:JSON.stringify(['待出貨者','']),openBillingDate:date});assert.equal(els.get('billingDate').value,date);assert.match(els.get('billingOpenOrders').innerHTML,/queue-new/);assert.match(els.get('billingOpenOrders').innerHTML,/data-billing-order-payment="confirm"/);
 await click({billingOrderPayment:'confirm',orderId:'queue-new'});assert.equal(sent.path,'admin/billing/order-payment');assert.equal(sent.body.orderRevision,1);assert.equal(orders[0].status,'new');assert.match(els.get('billingOpenOrders').innerHTML,/已記錄先收款/);
 }finally{delete globalThis.document;}
});
