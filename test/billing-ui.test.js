import {planCollection} from '../assets/billing-collection.js';
import {billDateLabel,orderDateTimeLabel} from '../assets/billing-date.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initBilling as setupBilling} from '../assets/billing-ui.js';
const signature={version:1,strokes:[[[10,10],[100,200],[300,30]]]};
const initBilling=options=>setupBilling({...options,requestPayment:async ({remainingCents,submit})=>await options.ask('收款金額與簽名')?submit({amount:remainingCents/100,signature}):null});
import {buildBill} from '../assets/billing-model.js';
import {billImageRows} from '../assets/billing-image.js';
test('查看退貨明細切換正確人員並捲到明細，退貨只列包數',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map(),events={};let task,scroll,focus;
 for(const [,id]of html.matchAll(/id="([^"]+)"/g))els.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',addEventListener(){},querySelectorAll:()=>[],scrollIntoView(options){scroll={id,options};},focus(options){focus={id,options};}});
 globalThis.document={getElementById:id=>{assert(els.has(id),id);return els.get(id);},addEventListener:(type,fn)=>events[type]=fn};
 const date='2026-12-02',orders=[{id:'refund-order',name:'小齊',phone:'',channel:'order',createdAt:date+'T00:00:00+08:00',status:'shipped',revision:1,items:[{id:'p1',name:'麵腸',qty:2,shippedQty:2,price:180,unit:'5斤'}],returns:[]}];
 const bill={...buildBill({person:{name:'小齊',phone:''},date,marketPrices:{},manualItems:[],rent:0,utilities:0},orders,[],[],[]),id:'refund-bill'};
 orders[0].returns.push({...orders[0].items[0],qty:1,returnedAt:date+'T01:00:00+08:00'});
 try{const ui=initBilling({api:async()=>{throw Error('Read-only action');},ask:async()=>true,toast(){},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:fn=>(task=fn()),csv(){}});
 ui.update({revision:0,bills:[bill],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});
 events.click({target:{closest:()=>({dataset:{refundPerson:JSON.stringify(['小齊',''])}})}});await task;
 assert.match(els.get('refundPersonTitle').textContent,/小齊 · 退貨抵扣明細/);assert.match(els.get('refundDetails').innerHTML,/<td>1.*?更正數量/);assert.match(els.get('refundDetails').innerHTML,/NT\$ 180/);assert.match(els.get('refundDetails').innerHTML,/<strong>refund-order<\/strong>/);assert.match(els.get('refundDetails').innerHTML,/2026\/12\/02（三）00:00/);
 ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});assert.match(els.get('refundDetails').innerHTML,/NT\$ 180/);assert.match(els.get('refundPeople').innerHTML,/NT\$ 180/);assert.equal(scroll.id,'refundDetailPanel');assert.deepEqual(scroll.options,{behavior:'smooth',block:'start'});assert.equal(focus.id,'refundPersonTitle');assert.equal(focus.options.preventScroll,true);
 }finally{delete globalThis.document;}
});
test('結帳日期標示正確星期，不受裝置時區影響',()=>{
 assert.equal(billDateLabel('2026-11-30'),'2026-11-30（週一）');assert.equal(billDateLabel('2026-12-01'),'2026-12-01（週二）');assert.equal(billDateLabel('2026-11-29'),'2026-11-29（週日）');assert.equal(billDateLabel('2026-02-30'),'2026-02-30');
});


function setup(){
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map(),events={};let task;
 for(const [,id]of html.matchAll(/id="([^"]+)"/g))els.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,open:false,addEventListener(type,fn){this['on'+type]=fn;},querySelectorAll:()=>[],scrollIntoView(){},showModal(){this.open=true;}});
 globalThis.document={getElementById:id=>{assert(els.has(id),id);return els.get(id);},addEventListener:(type,fn)=>events[type]=fn};
 return {html,els,events,run:fn=>(task=fn()),click:async dataset=>{events.click({target:{closest:()=>({dataset,disabled:false})},preventDefault(){}});await task;}};
}
test('同人當日三張原單逐張核對；收款後自待處理清單移除，收款紀錄保留',async()=>{
 const h=setup(),date='2026-12-05',orders=Array.from({length:3},(_,i)=>({id:'order-'+i,name:'甲',phone:'',channel:'order',createdAt:date+'T0'+i+':00:00+08:00',status:'new',revision:1,total:100*(i+1),items:[{id:'p1',name:'商品',qty:i+1,price:100,unit:'包'}],returns:[]})),data={revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};let ui,accept=false;const calls=[];
 try{ui=initBilling({api:async(path,method,body)=>{calls.push(body);assert.equal(path,'admin/billing/collect');const bill={...buildBill(body,orders,[],data.bills),id:'b'+data.revision++,paidAt:'now'};data.bills.push(bill);return bill;},ask:async()=>accept,toast(){},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>ui.update(data),run:h.run,csv(){}});ui.update(data);h.els.get('billingQueuePerson').value=JSON.stringify([orders[0].name,orders[0].phone||'']);h.els.get('billingQueuePerson').onchange();
 assert.match(h.els.get('billingQueueList').innerHTML,/3 張訂單/);assert.match(h.els.get('billingQueueSummary').textContent,/未收款 3 張 · 1 位批發人/);assert(!h.els.has('createBill'));
 await h.click({collectOrder:'order-1'});assert.equal(calls.length,0);accept=true;await h.click({collectOrder:'order-1'});
 assert.deepEqual(calls[0].orderIds,['order-1']);assert.equal(data.bills[0].orders.length,1);assert.equal(data.bills[0].payableCents,20000);assert.equal(orders[1].status,'new');
 assert.match(h.els.get('billingQueueSummary').textContent,/未收款 2 張 · 1 位批發人/);assert.match(h.els.get('billingQueueList').innerHTML,/2 張訂單/);assert.match(h.els.get('billingHistory').innerHTML,/已收款/);assert(!h.els.get('billingQueueList').innerHTML.includes('data-billing-original="order-1"'));assert.match(h.els.get('billingQueueList').innerHTML,/data-collect-order="order-0"/);assert(!h.els.get('billingQueueList').innerHTML.includes('data-collect-order="order-1"'));assert(!h.html.includes('建立每日結帳單'));
 }finally{delete globalThis.document;}
});
test('每張原單時價獨立輸入，租金電費只帶入一次，圖片保留費用品項',async()=>{
 const h=setup(),orders=[{id:'market-order',name:'乙',phone:'',channel:'order',createdAt:'2026-12-05T00:00:00Z',status:'new',revision:1,items:[{id:'p1',name:'時價豆腐',qty:2,price:0,market:true,unit:'板'},{id:'fee-rent',name:'租金位子（景美）',category:'額外費用',qty:1,price:2500,unit:'筆'},{id:'fee-electricity',name:'電費',category:'額外費用',qty:1,price:500,unit:'筆'}],returns:[]}],data={revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};let sent;
 try{const ui=initBilling({api:async(path,method,body)=>{if(path==='admin/billing/market-prices'){for(const price of body.prices)orders[0].items.find(i=>i.id===price.id).settlementPriceCents=Math.round(price.price*100);orders[0].revision++;return orders[0];}sent=body;return {...buildBill(body,orders,[],[]),id:'market-bill',paidAt:'now'};},ask:async()=>true,toast(){},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:h.run,csv(){}});ui.update(data);h.els.get('billingQueuePerson').value=JSON.stringify([orders[0].name,orders[0].phone||'']);h.els.get('billingQueuePerson').onchange();
 assert.match(h.els.get('billingQueueList').innerHTML,/data-queue-market=/);assert.match(h.els.get('billingQueueList').innerHTML,/data-collect-order="market-order" disabled/);
 h.els.get('billingQueueList').oninput({target:{closest:()=>({value:'150',dataset:{queueMarket:JSON.stringify(['market-order','p1'])}})}});
 await h.click({saveMarket:'market-order'});await h.click({collectOrder:'market-order'});assert.equal(orders[0].items[0].settlementPriceCents,15000);assert.equal(sent.rent,0);assert.equal(sent.utilities,0);assert.deepEqual(sent.manualItems,[]);
 const bill=buildBill(sent,orders,[],[]);assert.equal(bill.payableCents,330000);assert(billImageRows(bill).some(r=>r.name==='租金位子（景美）'));assert.match(h.els.get('billDetailBody').innerHTML,/NT\$ 3,300/);
 }finally{delete globalThis.document;}
});


test('待處理必須先選批發人，取消選擇不列訂單，勾選框與金額不藏在日期折疊內',()=>{
 const h=setup(),base={phone:'',channel:'order',createdAt:'2026-12-06T00:00:00Z',status:'new',revision:1,total:100,items:[{id:'p1',name:'商品',qty:1,price:100,unit:'包'}],returns:[]},orders=[{...base,id:'a',name:'小齊'},{...base,id:'b',name:'王老闆'},{...base,id:'c',name:'小齊',paymentConfirmedAt:'now'},{...base,id:'d',name:'小齊'}],paid={...buildBill({person:{name:'小齊',phone:''},date:'2026-12-06',orderIds:['d'],rent:0,utilities:0,manualItems:[],marketPrices:{}},orders,[],[]),id:'paid',paidAt:'now'};
 try{const ui=initBilling({api(){throw Error('Selection must not write');},ask(){},toast(){},getOrders:()=>orders,getProducts:()=>[],refresh(){},run:h.run,csv(){}});ui.update({revision:0,bills:[paid],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});
 assert.match(h.html,/<select id="billingQueuePerson"/);assert(h.html.indexOf('id="billingQueuePerson"')>h.html.indexOf('<h2>待處理訂單</h2>'));assert(h.html.indexOf('id="billingQueuePerson"')<h.html.indexOf('id="billingQueueList"'));
 assert.match(h.els.get('billingQueueSummary').textContent,/請先選擇批發人/);assert(!h.els.get('billingQueueList').innerHTML.includes('data-billing-original'));assert(h.els.get('selectAllBillingOrders').disabled);assert(h.els.get('collectBillingSelection').disabled);
 h.els.get('billingQueuePerson').value=JSON.stringify(['小齊','']);h.els.get('billingQueuePerson').onchange();assert.match(h.els.get('billingQueueSummary').textContent,/未收款 1 張 · 1 位批發人/);assert(!h.els.get('billingQueueList').innerHTML.includes('王老闆'));for(const id of ['c','d'])assert(!h.els.get('billingQueueList').innerHTML.includes('data-billing-original="'+id+'"'));
 orders.find(o=>o.id==='a').paymentConfirmedAt='now';ui.update({revision:1,bills:[paid],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});assert.match(h.els.get('billingQueueList').innerHTML,/這位批發人目前沒有未收款訂單/);
 h.els.get('billingQueuePerson').value='';h.els.get('billingQueuePerson').onchange();assert.match(h.els.get('billingQueueSummary').textContent,/請先選擇批發人/);assert(!h.els.get('billingQueueList').innerHTML.includes('王老闆'));assert(!h.els.get('billingQueueList').innerHTML.includes('data-select-billing-order'));h.els.get('billingQueuePerson').value=JSON.stringify(['王老闆','']);h.els.get('billingQueuePerson').onchange();const list=h.els.get('billingQueueList').innerHTML;assert.match(list,/data-select-billing-order="b"/);assert.match(list,/本單尚欠 NT\$ 100/);assert(!/<details class="billing-day"/.test(list));
 }finally{delete globalThis.document;}
});


test('退貨明細的原下單時間使用台灣時區，跨日仍標示正確星期',()=>{
 assert.equal(orderDateTimeLabel('2026-12-01T16:35:00Z'),'2026/12/02（三）00:35');assert.equal(orderDateTimeLabel('2026-12-06T15:59:00Z'),'2026/12/06（日）23:59');assert.equal(orderDateTimeLabel(null),'下單時間未提供');assert.equal(orderDateTimeLabel('invalid'),'下單時間未提供');
});


test('待處理跨日勾選顯示尚欠總額，確認後各原單收款，歷史按日展開各原單',async()=>{
 const h=setup(),base={name:'跨日人',phone:'',channel:'order',status:'new',revision:1,items:[{id:'n',name:'麵腸',qty:1,price:100,unit:'包'}],returns:[],total:100},orders=[{...base,id:'a',createdAt:'2026-12-01T00:00:00+08:00'},{...base,id:'b',createdAt:'2026-12-02T00:00:00+08:00'},{...base,id:'c',createdAt:'2026-12-02T01:00:00+08:00'}],data={revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};let ui,accept=false,calls=0;
 try{ui=initBilling({api:async(path,method,body)=>{assert.equal(path,'admin/billing/collect-batch');calls++;const plan=planCollection(body,orders,[],data.bills);assert.equal(body.expectedRemainingCents,plan.payableCents);const bills=plan.entries.map((e,i)=>({...e.bill,id:'bill-'+i,paidAt:'now'}));data.bills.push(...bills);data.revision++;return {...plan,bills};},ask:async()=>accept,toast(){},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>ui.update(data),run:h.run,csv(){}});ui.update(data);h.els.get('billingQueuePerson').value=JSON.stringify([orders[0].name,orders[0].phone||'']);h.els.get('billingQueuePerson').onchange();
 for(const id of ['a','b','c'])h.els.get('billingQueueList').onchange({target:{closest:()=>({dataset:{selectBillingOrder:id},checked:true})}});
 assert.match(h.els.get('billingSelectionSummary').innerHTML,/已勾選 3 張/);assert.match(h.els.get('billingSelectionSummary').innerHTML,/尚欠總額 NT\$ 300/);assert.equal(h.els.get('collectBillingSelection').disabled,false);
 await h.els.get('collectBillingSelection').onclick();assert.equal(calls,0);accept=true;await h.els.get('collectBillingSelection').onclick();assert.equal(calls,1);assert.match(h.els.get('billingQueueSummary').textContent,/未收款 0 張/);assert.match(h.els.get('billingHistory').innerHTML,/當日已收款 NT\$ 200/);assert.match(h.els.get('billingHistory').innerHTML,/當日已收款 NT\$ 100/);assert.equal((h.els.get('billingHistory').innerHTML.match(/class="billing-history-day"/g)||[]).length,2);for(const id of ['a','b','c'])assert(h.els.get('billingHistory').innerHTML.includes('<h3>'+id+'</h3>'));
 }finally{delete globalThis.document;}
});

test('收款按鈕未選取時提示，勾選當日可從原單底部完成整批收款',async()=>{
 const h=setup(),orders=[1,2].map(n=>({id:'day-select-'+n,name:'勾選測試',phone:'',channel:'order',status:'new',createdAt:'2026-12-06T00:00:00+08:00',revision:1,total:100,items:[{id:'a',name:'商品',qty:1,price:100,unit:'包'}],returns:[]})),data={revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]},notices=[];let calls=0;
 try{const ui=initBilling({api:async(path,method,body)=>{calls++;assert.equal(path,'admin/billing/collect-batch');assert.deepEqual(new Set(body.orderIds),new Set(orders.map(o=>o.id)));assert.equal(body.expectedRemainingCents,20000);return {bills:[]};},ask:async()=>true,toast:message=>notices.push(message),getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:h.run,csv(){}});ui.update(data);h.els.get('billingQueuePerson').value=JSON.stringify([orders[0].name,orders[0].phone||'']);h.els.get('billingQueuePerson').onchange();
 await h.els.get('collectBillingSelection').onclick();assert.equal(calls,0);assert.match(notices.at(-1),/勾選/);
 const match=h.els.get('billingQueueList').innerHTML.match(/data-select-billing-day="([^"]+)"/);assert(match);await h.click({selectBillingDay:match[1].replaceAll('&quot;','"')});assert.match(h.els.get('billingSelectionSummary').innerHTML,/已勾選 2 張/);assert.match(h.els.get('billingSelectionSummary').innerHTML,/NT\$ 200/);
 await h.click({collectOrder:orders[0].id});assert.equal(calls,1);
 }finally{delete globalThis.document;}
});

test('退貨抵扣可切換麵腸叫貨月份，列表與所選批發人明細同步更新',()=>{
 const h=setup(),orders=[{id:'dec',name:'麵腸批發人',phone:'',channel:'order',createdAt:'2026-12-01T00:00:00+08:00',status:'shipped',revision:1,items:[{id:'n',name:'麵腸',qty:2,shippedQty:1,price:180,unit:'5斤'}],returns:[]},{id:'nov',name:'麵腸批發人',phone:'',channel:'order',createdAt:'2026-11-01T00:00:00+08:00',status:'new',revision:1,items:[{id:'n',name:'麵腸',qty:7,price:180,unit:'5斤'}],returns:[]}];
 try{const ui=initBilling({api(){throw Error('Read only');},ask(){},toast(){},getOrders:()=>orders,getProducts:()=>[],refresh(){},run:h.run,csv(){}});ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});h.els.get('billingPerson').value=JSON.stringify(['麵腸批發人','']);h.els.get('refundOrderMonth').value='2026-12';h.els.get('refundOrderMonth').onchange();assert.match(h.els.get('refundPeople').innerHTML,/class="refund-noodle-total">2</);assert.match(h.els.get('refundNoodleSummary').innerHTML,/2026-12.*2/);h.els.get('refundOrderMonth').value='2026-11';h.els.get('refundOrderMonth').onchange();assert.match(h.els.get('refundPeople').innerHTML,/class="refund-noodle-total">7</);assert.match(h.els.get('refundNoodleSummary').innerHTML,/2026-11.*7/);}finally{delete globalThis.document;}
});

test('退貨總覽以累計退貨數量和金額為主，叫貨參考放在後方且不加特殊色',()=>{
 const h=setup(),orders=[{id:'origin',name:'小齊',phone:'',channel:'order',createdAt:'2026-12-02T00:00:00+08:00',status:'shipped',revision:1,items:[{id:'n',name:'麵腸',qty:5,shippedQty:5,price:180,unit:'包'}],returns:[{id:'n',name:'麵腸',qty:1,price:180,unit:'包',returnedAt:'2026-12-03T00:00:00+08:00'}]}];
 try{const ui=initBilling({api(){},ask(){},toast(){},getOrders:()=>orders,getProducts:()=>[],refresh(){},run:h.run,csv(){}});ui.update({revision:0,bills:[],manualReturns:[{id:'independent',source:'staff-return',person:{name:'小齊',phone:''},name:'麵腸',qty:2,unit:'包',amountCents:36000,unitPriceCents:18000,date:'2026-12-04'}],deletedPeople:[],removedPersonKeys:[]});h.els.get('refundOrderMonth').value='2026-12';h.els.get('refundOrderMonth').onchange();const html=h.els.get('refundPeople').innerHTML;assert.match(html,/class="refund-quantity-total">累計退 3 包/);assert.match(html,/class="refund-noodle-total">5</);assert(html.indexOf('refund-quantity-total')<html.indexOf('refund-noodle-total'));const css=readFileSync(new URL('../assets/backstage.css',import.meta.url),'utf8'),style=css.match(/\.refund-noodle-total\{([^}]+)\}/)[1];assert(style.includes('color:inherit'));assert(style.includes('font-weight:400'));assert(h.html.indexOf('<th>累計退貨包數</th>')<h.html.indexOf('<th>當月麵腸叫貨（參考）</th>'));}finally{delete globalThis.document;}
});

test('已刪除收款有永久刪除按鈕，先預覽影響與確認；取消不刪、確認才刪原單並清理備份',async()=>{const h=setup(),orders=[{id:'original-purge',name:'測試人',phone:'',channel:'order',createdAt:'2026-12-08T00:00:00Z',status:'shipped',revision:2,total:100,items:[{id:'p',name:'商品',qty:1,price:100,unit:'包'}],returns:[]}],bill={...buildBill({person:orders[0],date:'2026-12-08',orderIds:[orders[0].id],manualItems:[],rent:0,utilities:0},orders,[],[]),id:'deleted-bill',paidAt:'now',deletedAt:'now'},data={revision:1,bills:[bill],manualReturns:[],deletedPeople:[],removedPersonKeys:[]};let accept=false,purges=0,cleanups=0,message='',ui;try{ui=initBilling({api:async(path,method,body)=>{if(path.endsWith('purge-invoice-preview'))return {revision:1,orderRevisions:[{id:orders[0].id,revision:2}],deletedOrders:1,deletedInvoices:1,deletedManualReturns:0,releasedOrders:0};assert.equal(path,'admin/billing/purge-invoice');assert.equal(body.confirmPermanent,true);assert.equal(body.invoiceId,bill.id);assert.deepEqual(body.orderRevisions,[{id:'original-purge',revision:2}]);purges++;data.bills=[];orders.length=0;return {ok:true};},ask:async m=>{message=m;return accept;},toast(){},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>ui.update(data),cleanupBackups:async()=>{cleanups++;},run:h.run,csv(){}});ui.update(data);h.els.get('billingRecordFilter').value='deleted';h.els.get('billingRecordFilter').onchange();assert.match(h.els.get('billingHistory').innerHTML,/data-purge-bill="deleted-bill"/);await h.click({purgeBill:bill.id});assert.match(message,/1 張原訂單/);assert.equal(purges,0);accept=true;await h.click({purgeBill:bill.id});assert.equal(purges,1);assert.equal(cleanups,1);assert(!h.els.get('billingHistory').innerHTML.includes('deleted-bill'));assert(!h.els.get('billingQueueList').innerHTML.includes('original-purge'));}finally{delete globalThis.document;}});
