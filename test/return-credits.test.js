import {test} from 'node:test';import assert from 'node:assert/strict';
import {returnCredits,buildBill} from '../assets/billing-model.js';
const person={name:'退貨人',phone:''},date='2026-12-06';
const order=(id,extra={})=>({id,...person,channel:'order',createdAt:date+'T00:00:00+08:00',status:'shipped',revision:1,shortagePolicy:'backorder',items:[{id:'p1',name:'麵腸',qty:4,shippedQty:4,price:180,unit:'包'}],returns:[{id:'p1',name:'麵腸',qty:2,price:180,unit:'包',returnedAt:date+'T01:00:00+08:00'}],...extra});
const input=id=>({person,date,orderIds:[id],rent:0,utilities:0,manualItems:[],marketPrices:{}});
test('未結帳原單退貨立即列出抵扣，後續任一原單收款可使用且餘額不重複',()=>{
 const source=order('source'),next=order('next',{status:'new',items:[{id:'p2',name:'豆腐',price:100,qty:2,unit:'包'}],returns:[]});
 const credits=returnCredits([source,next],[],person);assert.equal(credits.length,1);assert.equal(credits[0].amountCents,36000);assert.equal(credits[0].remainingCents,36000);
 const first={...buildBill(input('next'),[source,next],[],[]),id:'first',paidAt:'now'};assert.equal(first.creditCents,20000);assert.equal(first.payableCents,0);assert.equal(first.carryCents,16000);
 assert.equal(returnCredits([source,next],[first],person)[0].remainingCents,16000);
 const second={...buildBill(input('source'),[source,next],[],[first]),id:'second',paidAt:'now'};assert.equal(second.chargesCents,72000);assert.equal(second.creditCents,16000);assert.equal(second.payableCents,56000);assert.equal(returnCredits([source,next],[first,second],person)[0].remainingCents,0);
 const own={...buildBill(input('source'),[source],[],[]),id:'own'};assert.equal(own.payableCents,36000);assert.equal(returnCredits([source],[own],person)[0].remainingCents,0);
});
test('原結帳實價優先，不採目前商品價格；時價未定列為待定，不捏造抵扣金額',()=>{
 const source=order('market',{items:[{id:'p1',name:'麵腸',qty:4,shippedQty:4,price:0,market:true,unit:'包'}]});
 const unpriced=returnCredits([source],[],person)[0];assert.equal(unpriced.unpriced,true);assert.equal(unpriced.amountCents,null);assert.equal(unpriced.remainingCents,0);
 const original={...buildBill({...input('market'),marketPrices:{[JSON.stringify(['market','p1'])]:200}},[source],[],[]),id:'priced'};assert.equal(original.creditCents,40000);
 const credit=returnCredits([source],[original],person,[{orderId:'market',id:'p1',unitPriceCents:99900}])[0];assert.equal(credit.unitPriceCents,20000);assert.equal(credit.remainingCents,0);
 assert.equal(returnCredits([source],[],{name:'其他人',phone:''}).length,0);
});
test('已取消或刪除的未結帳單不新增抵扣，封存與關閉退貨不刪除已登記退貨',()=>{
 for(const extra of [{status:'cancelled'},{deletedAt:'now'}])assert.equal(returnCredits([order('invalid',extra)],[],person).length,0);
 assert.equal(returnCredits([order('closed',{archivedAt:'now',returnClosedAt:'now'})],[],person)[0].amountCents,36000);
});
