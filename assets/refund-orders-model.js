import {personKey,billingDay} from './billing-model.js';
import {canStaffReturn} from './fulfillment.js';
export function monthlyNoodleOrders(orders,month){
 const people=new Map();if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return people;
 for(const order of orders){if(order.channel!=='order'||order.deletedAt||!['new','picking','shipped','returned'].includes(order.status)||!billingDay(order.createdAt).startsWith(month))continue;const key=personKey(order);for(const item of order.items||[]){if(!canStaffReturn(item)||!Number.isFinite(item.qty)||item.qty<=0)continue;const units=people.get(key)||new Map(),unit=item.unit||'件';units.set(unit,Number(((units.get(unit)||0)+item.qty).toFixed(3)));people.set(key,units);}}
 return people;
}

export const noodleCountLabel=units=>[...(units?.values()||[])].reduce((sum,qty)=>sum+qty,0).toLocaleString('zh-TW',{maximumFractionDigits:3});
