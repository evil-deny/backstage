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
 try{const ui=initBilling({api:async(path,method,body)=>{sent=body;return {...buildBill(body,orders,[],[],[]),id:'test-invoice',paidAt:null};},ask:async message=>!message.includes('結帳單已建立'),toast:()=>{},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:fn=>fn(),csv:()=>{}});elements.get('billingRecordFilter').value='active';ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});
 assert.match(elements.get('billingPerson').innerHTML,/>測試人<\/option>/);assert(!elements.get('billingPerson').innerHTML.includes('未填電話'));assert.equal(elements.get('billingOrderLines').innerHTML,'');assert.equal(elements.get('billingOrderLines').hidden,true);assert(!html.includes('當日批發訂單'));assert(html.indexOf('id="billingOrderLines"')>html.indexOf('id="billingCreatePanel"'));assert.equal(elements.get('createBill').disabled,false);assert(!elements.has('billingDateWeekday'));
 await elements.get('createBill').onclick();assert.equal(sent.rent,0);assert.equal(sent.utilities,0);assert.deepEqual(sent.manualItems,[]);assert.equal(sent.person.phone,'0912345678');assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,700/);assert(!elements.get('billDetailBody').innerHTML.includes('0912345678'));
 const bill=buildBill(sent,orders,[],[],[]),rows=billImageRows(bill);assert.equal(bill.payableCents,270000);assert(!rows.some(r=>r.text==='租金'||r.text==='廠電費'||r.text==='手填品項合計'));assert(rows.some(r=>r.name==='租金位子（景美）'));
 orders[0].items[0].market=true;orders[0].items[0].price=0;ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});assert.match(elements.get('billingOrderLines').innerHTML,/data-market=/);assert.equal(elements.get('billingOrderLines').hidden,false);assert(!elements.get('billingOrderLines').innerHTML.includes('租金位子'));assert.equal(elements.get('createBill').disabled,true);elements.get('billingOrderLines').querySelectorAll=()=>[{value:'150',dataset:{market:JSON.stringify(['test-order','p1'])}}];elements.get('billingOrderLines').oninput();assert.equal(elements.get('createBill').disabled,false);await elements.get('createBill').onclick();assert.equal(sent.marketPrices[JSON.stringify(['test-order','p1'])],150);assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,800/);
 elements.get('billingRentEnabled').checked=true;elements.get('billingRentEnabled').onchange();elements.get('billingRent').value='100';elements.get('billingRent').oninput();elements.get('billingUtilitiesEnabled').checked=true;elements.get('billingUtilitiesEnabled').onchange();elements.get('billingUtilities').value='50';elements.get('billingUtilities').oninput();assert.equal(elements.get('billingRentField').hidden,false);await elements.get('createBill').onclick();assert.equal(sent.rent,100);assert.equal(sent.utilities,50);assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,950/);assert.equal(elements.get('billingRentEnabled').checked,false);assert.equal(elements.get('billingRentField').hidden,true);
 elements.get('billingRent').value='999';elements.get('billingUtilities').value='999';await elements.get('createBill').onclick();assert.equal(sent.rent,0);assert.equal(sent.utilities,0);
 }finally{delete globalThis.document;}
});


test('結帳日期標示正確星期，不受裝置時區影響',()=>{
 assert.equal(billDateLabel('2026-11-30'),'2026-11-30（週一）');assert.equal(billDateLabel('2026-12-01'),'2026-12-01（週二）');assert.equal(billDateLabel('2026-11-29'),'2026-11-29（週日）');assert.equal(billDateLabel('2026-02-30'),'2026-02-30');
});


test('待處理清單跳到建立結帳單，建立後可選擇收款，取消不會標記',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map(),events={};let lastTask,ui,scrolled=0,acceptPayment=false;const calls=[],questions=[];
 for(const [,id]of html.matchAll(/id="([^"]+)"/g))els.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,open:false,addEventListener(){},querySelectorAll:()=>[],scrollIntoView(){scrolled++;},showModal(){this.open=true;}});
 for(const id of ['billingOpenOrders','billingPaymentSummary','billingQuickPayments'])assert(!els.has(id));
 assert.match(html,/<button id="deleteBillingPerson"[^>]*>[^<]*<\/button><details id="deletedPeoplePanel"/);
 globalThis.document={getElementById:id=>{assert(els.has(id),id);return els.get(id);},addEventListener:(type,fn)=>events[type]=fn};
 const date='2026-11-28',orders=[{id:'queue-new',name:'待出貨者',phone:'',channel:'order',createdAt:date+'T01:00:00+08:00',status:'new',revision:1,total:500,items:[{id:'p1',name:'商品',qty:5,price:100,unit:'包',picked:false}],returns:[]}];const data={revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};
 const click=async dataset=>{events.click({target:{closest:()=>({dataset,disabled:false})}});await lastTask;};
 try{ui=initBilling({api:async(path,method,body)=>{calls.push({path,body});assert.equal(body.revision,data.revision);data.revision++;if(path==='admin/billing'){const bill={...buildBill(body,orders,[],data.bills,[]),id:'bill-'+data.revision,paidAt:null};data.bills.push(bill);return bill;}assert.equal(path,'admin/billing/paid');const bill=data.bills.find(b=>b.id===body.invoiceId);bill.paidAt='now';return bill;},ask:async message=>{questions.push(message);return message.includes('結帳單已建立')?acceptPayment:true;},toast:()=>{},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>ui.update(data),run:fn=>(lastTask=fn()),csv:()=>{}});els.get('billingRecordFilter').value='active';ui.update(data);
 await click({openBillingPerson:JSON.stringify(['待出貨者','']),openBillingDate:date});assert.equal(scrolled,1);assert.equal(els.get('billingDate').value,date);assert.equal(els.get('createBill').disabled,false);
 await els.get('createBill').onclick();assert.equal(calls.length,1);assert.equal(data.bills[0].paidAt,null);assert.equal(data.bills[0].payableCents,50000);assert(questions[1].includes('是否標記已收款'));assert.match(els.get('billDetailBody').innerHTML,/未收款/);
 orders.push({...orders[0],id:'queue-second',revision:1});acceptPayment=true;ui.update(data);await els.get('createBill').onclick();assert.equal(calls.length,3);assert.equal(calls[2].path,'admin/billing/paid');assert.equal(data.bills[1].paidAt,'now');assert.match(els.get('billDetailBody').innerHTML,/已收款/);assert.equal(orders[0].status,'new');assert.equal(orders[0].items[0].picked,false);
 }finally{delete globalThis.document;}
});
