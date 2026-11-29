import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initBilling} from '../assets/billing-ui.js';
import {buildBill} from '../assets/billing-model.js';
import {billImageRows} from '../assets/billing-image.js';
test('結帳僅選既有批發人、移除電話與手動費用，訂單租金照常計算',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),elements=new Map();for(const [,id]of html.matchAll(/id="([^"]+)"/g))elements.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',disabled:false,addEventListener(type,fn){this['on'+type]=fn;},querySelectorAll:()=>[],showModal(){},close(){}});
 for(const id of ['billingName','billingPhone','billingPersonFields','billingRent','billingUtilities'])assert(!elements.has(id));
 globalThis.document={getElementById:id=>{assert(elements.has(id),'Unexpected element '+id);return elements.get(id);},addEventListener(){}};
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),orders=[{id:'test-order',name:'測試人',phone:'0912345678',channel:'order',createdAt:date+'T00:00:00+08:00',status:'shipped',revision:1,items:[{id:'p1',name:'豆腐',category:'每日叫貨',qty:2,shippedQty:2,price:100,unit:'板'},{id:'fee-rent',name:'租金位子（景美）',category:'額外費用',qty:1,shippedQty:1,price:2500,unit:'筆',custom:true}],returns:[]}];let sent;
 try{const ui=initBilling({api:async(path,method,body)=>{sent=body;return {...buildBill(body,orders,[],[],[]),id:'test-invoice',paidAt:null};},ask:async()=>true,toast:()=>{},getOrders:()=>orders,getProducts:()=>[],refresh:async()=>{},run:fn=>fn(),csv:()=>{}});elements.get('billingRecordFilter').value='active';ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});
 assert.match(elements.get('billingPerson').innerHTML,/>測試人<\/option>/);assert(!elements.get('billingPerson').innerHTML.includes('未填電話'));assert(!elements.get('billingOrderLines').innerHTML.includes('下方輸入'));assert.equal(elements.get('createBill').disabled,false);
 await elements.get('createBill').onclick();assert.equal(sent.rent,0);assert.equal(sent.utilities,0);assert.deepEqual(sent.manualItems,[]);assert.equal(sent.person.phone,'0912345678');assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,700/);assert(!elements.get('billDetailBody').innerHTML.includes('0912345678'));
 const bill=buildBill(sent,orders,[],[],[]),rows=billImageRows(bill);assert.equal(bill.payableCents,270000);assert(!rows.some(r=>r.text==='租金'||r.text==='廠電費'||r.text==='手填品項合計'));assert(rows.some(r=>r.name==='租金位子（景美）'));
 orders[0].items[0].market=true;orders[0].items[0].price=0;ui.update({revision:0,bills:[],manualReturns:[],deletedPeople:[],removedPersonKeys:[]});assert.match(elements.get('billingOrderLines').innerHTML,/data-market=/);assert.equal(elements.get('createBill').disabled,true);elements.get('billingOrderLines').querySelectorAll=()=>[{value:'150',dataset:{market:JSON.stringify(['test-order','p1'])}}];elements.get('billingOrderLines').oninput();assert.equal(elements.get('createBill').disabled,false);await elements.get('createBill').onclick();assert.equal(sent.marketPrices[JSON.stringify(['test-order','p1'])],150);assert.match(elements.get('billDetailBody').innerHTML,/NT\$ 2,800/);
 }finally{delete globalThis.document;}
});
