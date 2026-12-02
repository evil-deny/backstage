import {billDateLabel} from '../assets/billing-date.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initBilling} from '../assets/billing-ui.js';
import {buildBill} from '../assets/billing-model.js';
import {billImageRows} from '../assets/billing-image.js';
test('查看退貨明細切換正確人員並捲到明細，數量與包裝單位以斜線分隔',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map(),events={};let task,scroll,focus;
 for(const [,id]of html.matchAll(/id="([^"]+)"/g))els.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',addEventListener(){},querySelectorAll:()=>[],scrollIntoView(options){scroll={id,options};},focus(options){focus={id,options};}});
 globalThis.document={getElementById:id=>{assert(els.has(id),id);return els.get(id);},addEventListener:(type,fn)=>events[type]=fn};
 const date='2026-12-02',orders=[{id:'refund-order',name:'小齊',phone:'',channel:'order',createdAt:date+'T00:00:00+08:00',status:'shipped',revision:1,items:[{id:'p1',name:'麵腸',qty:2,shippedQty:2,price:180,unit:'5斤'}],returns:[]}];
 const bill={...buildBill({person:{name:'小齊',phone:''},date,marketPrices:{},manualItems:[],rent:0,utilities:0},orders,[],[],[]),id:'refund-bill'};
 orders[0].returns.push({...orders[0].items[0],qty:1,returnedAt:date+'T01:00:00+08:00'});
 try{const ui=initBilling({api:async()=>{throw Error('Read-only action');},ask:async()=>true,toast(){},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:fn=>(task=fn()),csv(){}});
 ui.update({revision:0,bills:[bill],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});
 events.click({target:{closest:()=>({dataset:{refundPerson:JSON.stringify(['小齊',''])}})}});await task;
 assert.match(els.get('refundPersonTitle').textContent,/小齊 · 退貨抵扣明細/);assert.match(els.get('refundDetails').innerHTML,/<td>1 \/ 5斤<\/td>/);assert.match(els.get('refundDetails').innerHTML,/NT\$ 180/);
 assert.equal(scroll.id,'refundDetailPanel');assert.deepEqual(scroll.options,{behavior:'smooth',block:'start'});assert.equal(focus.id,'refundPersonTitle');assert.equal(focus.options.preventScroll,true);
 }finally{delete globalThis.document;}
});
test('收款移除額外加收欄位，租金與電費依訂單帶入且不重複計算',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),elements=new Map();for(const [,id]of html.matchAll(/id="([^"]+)"/g))elements.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,addEventListener(type,fn){this['on'+type]=fn;},querySelectorAll:()=>[],showModal(){},close(){}});
 for(const id of ['billingName','billingPhone','billingPersonFields'])assert(!elements.has(id));
 globalThis.document={getElementById:id=>{assert(elements.has(id),'Unexpected element '+id);return elements.get(id);},addEventListener(){}};
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),orders=[{id:'test-order',name:'測試人',phone:'0912345678',channel:'order',createdAt:date+'T00:00:00+08:00',status:'shipped',revision:1,items:[{id:'p1',name:'豆腐',category:'每日叫貨',qty:2,shippedQty:2,price:100,unit:'板'},{id:'fee-rent',name:'租金位子（景美）',category:'額外費用',qty:1,shippedQty:1,price:2500,unit:'筆',custom:true}],returns:[]}];let sent;
 try{const ui=initBilling({api:async(path,method,body)=>{assert.equal(path,'admin/billing/collect');sent=body;return {...buildBill(body,orders,[],[],[]),id:'test-invoice',paidAt:'now'};},ask:async message=>!message.includes('結帳單已建立'),toast:()=>{},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:fn=>fn(),csv:()=>{}});elements.get('billingRecordFilter').value='active';ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});
 assert.match(elements.get('billingPerson').innerHTML,/>測試人<\/option>/);assert(!elements.get('billingPerson').innerHTML.includes('未填電話'));assert.equal(elements.get('billingOrderLines').innerHTML,'');assert.equal(elements.get('billingOrderLines').hidden,true);assert(!html.includes('當日批發訂單'));assert(html.indexOf('id="billingOrderLines"')>html.indexOf('id="billingCreatePanel"'));assert.equal(elements.get('createBill').disabled,false);assert(!elements.has('billingDateWeekday'));assert.match(elements.get('billingSummary').innerHTML,/訂單合計<small>含額外費用/);assert.match(elements.get('billingSummary').innerHTML,/退貨抵扣/);assert.equal((elements.get('billingSummary').innerHTML.match(/<p>/g)||[]).length,2);assert(!elements.get('billingSummary').innerHTML.includes('小計'));assert(!elements.get('billingSummary').innerHTML.includes('本次應收'));
 await elements.get('createBill').onclick();assert.equal(sent.rent,0);assert.equal(sent.utilities,0);assert.deepEqual(sent.manualItems,[]);assert.equal(sent.person.phone,'0912345678');assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,700/);assert(!elements.get('billDetailBody').innerHTML.includes('0912345678'));
 const bill=buildBill(sent,orders,[],[],[]),rows=billImageRows(bill);assert.equal(bill.payableCents,270000);assert(!rows.some(r=>r.text==='租金'||r.text==='廠電費'||r.text==='手填品項合計'));assert(rows.some(r=>r.name==='租金位子（景美）'));
 orders[0].items[0].market=true;orders[0].items[0].price=0;ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});assert.match(elements.get('billingOrderLines').innerHTML,/data-market=/);assert.equal(elements.get('billingOrderLines').hidden,false);assert(!elements.get('billingOrderLines').innerHTML.includes('租金位子'));assert.equal(elements.get('createBill').disabled,true);elements.get('billingOrderLines').querySelectorAll=()=>[{value:'150',dataset:{market:JSON.stringify(['test-order','p1'])}}];elements.get('billingOrderLines').oninput();assert.equal(elements.get('createBill').disabled,false);await elements.get('createBill').onclick();assert.equal(sent.marketPrices[JSON.stringify(['test-order','p1'])],150);assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,800/);
 for(const id of ['billingRentEnabled','billingUtilitiesEnabled','billingRent','billingUtilities'])assert(!elements.has(id));assert(!html.includes('另外加收費用'));assert(!html.includes('退貨金額自動抵扣；超過本次貨款'));
 orders[0].items.push({id:'fee-electricity',name:'電費',category:'額外費用',qty:1,shippedQty:1,price:500,unit:'筆',custom:true});ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});await elements.get('createBill').onclick();assert.equal(sent.rent,0);assert.equal(sent.utilities,0);assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 3,300/);

 }finally{delete globalThis.document;}
});


test('結帳日期標示正確星期，不受裝置時區影響',()=>{
 assert.equal(billDateLabel('2026-11-30'),'2026-11-30（週一）');assert.equal(billDateLabel('2026-12-01'),'2026-12-01（週二）');assert.equal(billDateLabel('2026-11-29'),'2026-11-29（週日）');assert.equal(billDateLabel('2026-02-30'),'2026-02-30');
});


test('待處理清單直接核對收款，只需一次確認，取消不寫入資料',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map(),events={};let lastTask,ui,scrolled=0,acceptPayment=false;const calls=[],questions=[];
 for(const [,id]of html.matchAll(/id="([^"]+)"/g))els.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,open:false,addEventListener(){},querySelectorAll:()=>[],scrollIntoView(){scrolled++;},showModal(){this.open=true;}});
 for(const id of ['billingOpenOrders','billingPaymentSummary','billingQuickPayments'])assert(!els.has(id));
 assert.match(html,/<button id="deleteBillingPerson"[^>]*>[^<]*<\/button><details id="deletedPeoplePanel"/);
 globalThis.document={getElementById:id=>{assert(els.has(id),id);return els.get(id);},addEventListener:(type,fn)=>events[type]=fn};
 const date='2026-11-28',orders=[{id:'queue-new',name:'待出貨者',phone:'',channel:'order',createdAt:date+'T01:00:00+08:00',status:'new',revision:1,total:500,items:[{id:'p1',name:'商品',qty:5,price:100,unit:'包',picked:false}],returns:[]}];const data={revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};
 const click=async dataset=>{events.click({target:{closest:()=>({dataset,disabled:false})}});await lastTask;};
 try{ui=initBilling({api:async(path,method,body)=>{calls.push({path,body});assert.equal(body.revision,data.revision);data.revision++;if(path==='admin/billing/collect'){const bill={...buildBill(body,orders,[],data.bills,[]),id:'bill-'+data.revision,paidAt:'now'};data.bills.push(bill);return bill;}assert.equal(path,'admin/billing/paid');const bill=data.bills.find(b=>b.id===body.invoiceId);bill.paidAt='now';return bill;},ask:async message=>{questions.push(message);return acceptPayment;},toast:()=>{},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>ui.update(data),run:fn=>(lastTask=fn()),csv:()=>{}});els.get('billingRecordFilter').value='active';ui.update(data);
 await click({openBillingPerson:JSON.stringify(['待出貨者','']),openBillingDate:date});assert.equal(scrolled,1);assert.equal(els.get('billingDate').value,date);assert.equal(els.get('createBill').disabled,false);
 await els.get('createBill').onclick();assert.equal(calls.length,0);assert.equal(data.bills.length,0);assert(questions[0].includes('確認已收到款項'));
 acceptPayment=true;await els.get('createBill').onclick();assert.equal(calls.length,1);assert.equal(calls[0].path,'admin/billing/collect');assert.equal(data.bills[0].paidAt,'now');assert.equal(data.bills[0].payableCents,50000);assert.match(els.get('billDetailBody').innerHTML,/已收款/);assert.equal(orders[0].status,'new');assert.equal(orders[0].items[0].picked,false);assert(!html.includes('建立每日結帳單'));

 }finally{delete globalThis.document;}
});
