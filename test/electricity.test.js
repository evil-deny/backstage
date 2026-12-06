import {test} from 'node:test';import assert from 'node:assert/strict';
import {electricityRows} from '../assets/electricity-model.js';
import {billingQueue} from '../assets/billing-queue.js';
const order=(id,extra={})=>({id,name:'甲',phone:'',channel:'order',createdAt:'2026-12-05T00:00:00Z',status:'new',items:[{id:'fee-electricity',qty:1,price:2000}],returns:[],...extra});
const bill=(id,ids,amount,paidAt=null,extra={})=>({id,person:{name:'甲',phone:''},date:'2026-12-05',orders:ids.map(id=>({id})),lines:[{id:'fee-electricity',grossCents:amount}],paidAt,...extra});
test('電費依月份列人，逐單收款才扣繳，不重算已核對原單及保留已收款封存紀錄',()=>{
 const orders=[order('a'),order('b'),order('c'),order('cancel',{status:'cancelled'}),order('delete',{deletedAt:'now'}),order('other',{name:'乙'}),order('old',{createdAt:'2026-11-01T00:00:00Z'})];
 const bills=[bill('paid',['a'],200000,'now',{deletedAt:'hidden'}),bill('unpaid',['b'],200000),bill('old-paid',['old'],300000,'now',{date:'2026-11-01'})];
 const rows=electricityRows(orders,bills,'2026-12'),a=rows.find(r=>r.person.name==='甲');assert.equal(a.paidCents,200000);assert.equal(a.pendingCents,400000);assert.equal(a.remainingCents,800000);assert.equal(a.records.length,3);assert.equal(rows.find(r=>r.person.name==='乙').paidCents,0);
 assert.equal(electricityRows(orders,bills,'2026-11').find(r=>r.person.name==='甲').paidCents,300000);assert.equal(electricityRows(orders,bills,'2026-13').length,0);
 const over=electricityRows([order('a')],[bill('over',['a'],1200000,'now')],'2026-12')[0];assert.equal(over.remainingCents,0);assert.equal(over.overpaidCents,200000);
});
test('近期收款清單包含已付款、未付款，按台灣下單日期分組並排除無效訂單',()=>{
 const orders=[order('a'),order('b'),order('c',{createdAt:'2026-12-05T18:00:00Z'}),order('cancel',{status:'cancelled'}),order('delete',{deletedAt:'now'})];const rows=billingQueue(orders,[bill('paid',['b'],200000,'now')]);assert.equal(rows.length,2);assert.equal(rows[0].date,'2026-12-06');assert.equal(rows[1].orders.length,2);assert.equal(rows[1].paidCount,1);
});


test('電費專區位於獎金下方，切換月份更新繳費表，手機可橫向查看',async()=>{
 const {readFileSync}=await import('node:fs'),{initElectricity}=await import('../assets/electricity-ui.js'),html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),els=new Map();
 assert(html.indexOf('data-view="electricity"')>html.indexOf('data-view="bonus"'));assert.match(html,/<div class="table-wrap"><table class="electricity-table">/);
 for(const id of ['electricityMonth','electricitySearch','electricityTotals','electricityRows'])els.set(id,{value:'',textContent:'',innerHTML:'',addEventListener(type,fn){this['on'+type]=fn;}});
 globalThis.document={getElementById:id=>els.get(id)};
 try{const ui=initElectricity();els.get('electricityMonth').value='2026-12';ui.update([order('a')],{bills:[bill('paid',['a'],200000,'now')],removedPersonKeys:[]});assert.match(els.get('electricityRows').innerHTML,/NT\$ 8,000/);assert.match(els.get('electricityRows').innerHTML,/已繳/);els.get('electricityMonth').value='2026-11';els.get('electricityMonth').onchange();assert.match(els.get('electricityRows').innerHTML,/NT\$ 10,000/);els.get('electricitySearch').value='不存在';els.get('electricitySearch').oninput();assert.match(els.get('electricityRows').innerHTML,/沒有符合的批發人/);
 }finally{delete globalThis.document;}
});
