import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monthlyNoodleOrders,noodleQuantityLabel} from '../assets/refund-orders-model.js';
const person={name:'小齊',phone:''},base={...person,channel:'order',createdAt:'2026-11-30T16:00:00Z',status:'new',returns:[{id:'n',qty:1}],items:[{id:'n',name:'麵腸',qty:3,shippedQty:1,unit:'5斤'}]};
test('麵腸當月叫貨依台灣下單月與批發人累計原始數量，不扣少出貨或退貨，排除無效訂單',()=>{
 const key=JSON.stringify(['小齊','']),orders=[base,{...base,items:[{id:'n',name:'麵腸',qty:2,unit:'5斤'}]},{...base,name:'別人'},{...base,status:'cancelled'},{...base,deletedAt:'today'},{...base,channel:'customer'},{...base,createdAt:'2026-11-30T15:59:00Z'},{...base,items:[{id:'x',name:'木耳',qty:100,unit:'包'},{id:'c',name:'麵腸',custom:true,qty:100,unit:'包'}]}];
 const map=monthlyNoodleOrders(orders,'2026-12');assert.equal(map.get(key).get('5斤'),5);assert.equal(map.get(JSON.stringify(['別人',''])).get('5斤'),3);assert.equal(noodleQuantityLabel(map.get(key)),'5 / 5斤');assert.equal(noodleQuantityLabel(undefined),'0');assert.equal(monthlyNoodleOrders(orders,'bad').size,0);assert.equal(monthlyNoodleOrders(orders,'2026-11').get(key).get('5斤'),3);
 const mixed=monthlyNoodleOrders([...orders,{...base,items:[{id:'n',name:'麵腸',qty:4,unit:'包'}]}],'2026-12');assert.equal(mixed.get(key).get('包'),4);assert.equal(mixed.get(key).get('5斤'),5);
});
