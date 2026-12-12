import {test} from 'node:test';import assert from 'node:assert/strict';import {planCollection,groupBillingHistory} from '../assets/billing-collection.js';
const order=(id,date,extra={})=>({id,name:'甲',phone:'',channel:'order',createdAt:date+'T00:00:00+08:00',status:'shipped',shortagePolicy:'backorder',revision:1,total:100,items:[{id:'n',name:'麵腸',price:100,qty:1,shippedQty:1,unit:'包'}],returns:[],...extra});
test('跨日勾選依原單計價，退貨抵扣只分配一次；不同人互不抵扣',()=>{
 const orders=[order('a','2026-12-01',{returns:[{id:'n',name:'麵腸',qty:.5,returnedAt:'2026-12-02T00:00:00Z'}]}),order('b','2026-12-02'),order('c','2026-12-03',{name:'乙'})];
 const plan=planCollection({orderIds:['c','b','a']},orders,[],[]);assert.equal(plan.orderCount,3);assert.equal(plan.chargesCents,30000);assert.equal(plan.creditCents,5000);assert.equal(plan.payableCents,25000);assert.deepEqual(plan.entries.map(e=>e.bill.payableCents),[10000,5000,10000]);assert(plan.entries.every(e=>e.bill.orders.length===1));assert.equal(plan.personKeys.length,2);assert.deepEqual(orders[0].returns[0].qty,.5);
 const groups=groupBillingHistory(plan.entries.map((e,index)=>({...e.bill,id:'p'+index,paidAt:'now'})));assert.equal(groups.length,3);assert.equal(groups.find(g=>g.date==='2026-12-01').paidCents,10000);
});
test('已建立未收款紀錄沿用固定金額與抵扣，不重建、不重複計入，同日收款按日相加',()=>{
 const a=order('a','2026-12-06'),b=order('b','2026-12-06'),old={id:'old',person:a,date:'2026-12-06',orders:[{id:'a'}],lines:[],credits:[],chargesCents:10000,creditCents:1000,payableCents:9000,paidAt:null};
 const plan=planCollection({orderIds:['a','b']},[a,b],[],[old]);assert.equal(plan.entries[0].type,'existing');assert.equal(plan.payableCents,19000);
 const groups=groupBillingHistory(plan.entries.map(e=>({...e.bill,paidAt:'now'})));assert.equal(groups.length,1);assert.equal(groups[0].orderCount,2);assert.equal(groups[0].paidCents,19000);
 assert.throws(()=>planCollection({orderIds:['a']},[a],[],[{...old,paidAt:'now'}]),/已有收款/);assert.throws(()=>planCollection({orderIds:['a','a']},[a],[],[]),/不重複/);assert.throws(()=>planCollection({orderIds:['a']},[{...a,status:'cancelled'}],[],[]),/取消/);
 const combined={...old,orders:[{id:'a'},{id:'b'}],payableCents:19000};assert.throws(()=>planCollection({orderIds:['a']},[a,b],[],[combined]),/一併勾選/);assert.equal(planCollection({orderIds:['a','b']},[a,b],[],[combined]).entries.length,1);
});
