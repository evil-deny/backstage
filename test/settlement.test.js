import {test} from 'node:test';import assert from 'node:assert/strict';
import {planSettlements,orderSettlements} from '../assets/settlement-model.js';import {planCollection} from '../assets/billing-collection.js';
const person={name:'甲',phone:''},order=(id,date,extra={})=>({id,...person,channel:'order',createdAt:date+'T00:00:00+08:00',revision:1,status:'new',shortagePolicy:'backorder',total:100,items:[{id:'p',name:'商品',qty:1,price:100,unit:'包'}],returns:[],...extra}),credit={id:'refund',source:'staff-return',person,qty:1,name:'麵腸',date:'2026-12-01',unit:'包',amountCents:15000,unitPriceCents:15000};
test('退貨抵扣先分配最早未收款訂單，選擇後單不移用前單額度；員工與後台逐單相同',()=>{const orders=[order('a','2026-12-01'),order('b','2026-12-02'),order('c','2026-12-03')],returns=[credit],planned=planSettlements(orders,[],[],returns),own=orderSettlements(orders,[],[],returns);assert.deepEqual(planned.map(e=>e.bill.creditCents),[10000,5000,0]);for(const id of ['a','b','c']){const selection=planCollection({orderIds:[id]},orders,[],[],returns);assert.equal(selection.payableCents,own.get(id).payableCents);assert.equal(selection.creditCents,own.get(id).creditCents);}const later=planCollection({orderIds:['c']},orders,[],[],returns).entries[0].bill,paid={...later,id:'paid-c',paidAt:'2026-12-04'};assert.equal(paid.creditCents,0);const after=orderSettlements(orders,[],[paid],returns);assert.equal(after.get('a').creditCents,10000);assert.equal(after.get('b').creditCents,5000);assert.equal(after.get('c').payableCents,10000);assert(orders.every(o=>o.total===100));});
test('已收款保留實際收款，待定時價先保留抵扣；儲存實價後統一重算，未收款合併單分攤分錢不流失',()=>{const orders=[order('market','2026-12-01',{items:[{id:'m',name:'時價商品',qty:1,price:0,market:true,unit:'包'}],total:0,market:true}),order('next','2026-12-02')];let s=orderSettlements(orders,[],[],[credit]);assert.equal(s.get('market').unpricedCount,1);assert.equal(s.get('next').creditPending,true);assert.equal(s.get('next').creditCents,0);orders[0].items[0].settlementPriceCents=12000;s=orderSettlements(orders,[],[],[credit]);assert.equal(s.get('market').chargesCents,12000);assert.equal(s.get('market').creditCents,12000);assert.equal(s.get('next').creditCents,3000);const invoice={id:'combined',person,date:'2026-12-01',orders:[{id:'market'},{id:'next'}],lines:[{orderId:'market',id:'m',qty:1,unitPriceCents:12000,grossCents:12000},{orderId:'next',id:'p',qty:1,unitPriceCents:10000,grossCents:10000}],manualItems:[],chargesCents:22003,creditCents:1001,payableCents:21002,paidAt:'now',credits:[]};const shared=orderSettlements(orders,[],[invoice],[credit]);assert.equal([...shared.values()].reduce((sum,v)=>sum+v.payableCents,0),21002);assert.equal([...shared.values()].reduce((sum,v)=>sum+v.creditCents,0),1001);assert.equal(shared.get('market').unpricedCount,0);});

test('最早未收款排序依實際時間，混合 UTC 與台灣時間不會顛倒抵扣順序',()=>{const rows=[{id:'later',createdAt:'2026-11-30T20:00:00Z'},{id:'earlier',createdAt:'2026-12-01T00:00:00+08:00'}].map(o=>({...o,channel:'order',name:'甲',phone:'',status:'new',items:[{id:'p',name:'商品',qty:1,price:100,unit:'包'}],returns:[]}));const entries=planSettlements(rows,[],[],[{id:'r',person:{name:'甲',phone:''},qty:1,amountCents:5000,date:'2026-12-01'}]);assert.equal(entries[0].orderIds[0],'earlier');assert.equal(entries[0].bill.creditCents,5000);assert.equal(entries[1].bill.creditCents,0);});

test('退貨依台灣退貨日抵扣當日，剩餘往後抵扣、不回扣舊單；未來退貨不提前扣除',()=>{
 const orders=[order('old','2026-12-10'),order('today-a','2026-12-12'),order('today-b','2026-12-12'),order('next','2026-12-13')];
 const returns=[{...credit,date:'2026-12-12',amountCents:25000},{...credit,id:'future',date:'2026-12-14',amountCents:90000}];
 const plans=planSettlements(orders,[],[],returns),own=orderSettlements(orders,[],[],returns);
 assert.deepEqual(plans.map(e=>e.bill.creditCents),[0,10000,10000,5000]);
 for(const o of orders){const selection=planCollection({orderIds:[o.id]},orders,[],[],returns);assert.equal(selection.payableCents,own.get(o.id).payableCents);assert.equal(selection.creditCents,own.get(o.id).creditCents);}
 const lateOnly=planCollection({orderIds:['next']},orders,[],[],returns);assert.equal(lateOnly.creditCents,5000);
 assert.equal(plans[0].bill.carryCents,0);
});

test('原單退貨使用退貨日期與台灣跨日，不依原訂單日期；已簽名的既有抵扣保留',()=>{
 const source=order('old','2026-12-10',{status:'shipped',returns:[{id:'p',name:'商品',qty:1,returnedAt:'2026-12-11T16:05:00Z'}]}),orders=[source,order('on-return','2026-12-12'),order('later','2026-12-13')];
 let plans=planSettlements(orders,[],[],[]);assert.deepEqual(plans.map(e=>e.bill.creditCents),[0,10000,0]);
 const fixed={...plans[1].bill,id:'signed',payments:[{amountCents:0}],paidAt:'2026-12-12T17:00:00Z'};
 plans=planSettlements(orders,[],[fixed],[]);assert(plans.every(e=>e.bill.creditCents===0));
 assert.equal(orderSettlements(orders,[],[fixed],[]).get('on-return').creditCents,10000);
});

test('較早未定時價不阻擋較晚日期才產生的退貨額度',()=>{
 const orders=[order('unknown','2026-12-10',{items:[{id:'m',name:'時價',qty:1,price:0,market:true}]}),order('eligible','2026-12-12')];
 const plans=planSettlements(orders,[],[],[{...credit,date:'2026-12-12'}]);
 assert.equal(plans[0].bill.creditCents,0);assert.equal(plans[1].bill.creditCents,10000);assert.equal(plans[1].creditPending,false);
});
