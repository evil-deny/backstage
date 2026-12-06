import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staffAccountSummary,billAccountEmails} from '../hosting/public/staff-account-model.js';
import {defaultBonusSettings} from '../assets/bonus-model.js';
const email='staff@example.test',settings=defaultBonusSettings();
const order=(id,extra={})=>({id,name:'甲',phone:'',orderedBy:email,channel:'order',createdAt:'2026-11-02T00:00:00Z',status:'shipped',total:180000,items:[{id:'p1',qty:1,shippedQty:1,price:180000,category:'公司庫存'}],returns:[],...extra});
const bill=(id,extra={})=>({id,person:{name:'甲',phone:''},date:'2026-11-02',createdAt:'2026-11-03T00:00:00Z',orders:[{id:'own'}],lines:[],utilitiesCents:500000,paidAt:null,...extra});
test('已開電費不算已繳；收款後依月份扣掉一萬元，補貨獎金排除費用',()=>{
 const own=order('own',{items:[{id:'p1',qty:1,price:180000,shippedQty:1,category:'公司庫存'},{id:'fee-rent',qty:1,price:2500,category:'額外費用'}]}),b=bill('b');
 assert.equal(staffAccountSummary(email,[{...own,paymentConfirmedAt:'now'}],[],settings,'2026-11').unpaidCount,0);let s=staffAccountSummary(email,[own],[b],settings,'2026-11');assert.equal(s.unpaidCount,1);assert.equal(s.bonus.amountCents,18000000);assert.equal(s.bonus.awardCents,200000);assert.equal(s.bonus.remainingCents,12000000);assert.equal(s.electricity.remainingCents,1000000);assert.equal(s.electricity.pendingCents,500000);
 s=staffAccountSummary(email,[own],[{...b,paidAt:'2026-12-01'}],settings,'2026-11');assert.equal(s.unpaidCount,0);assert.equal(s.electricity.paidCents,500000);assert.equal(s.electricity.remainingCents,500000);assert.equal(s.electricity.unbilledCents,500000);
 assert.equal(staffAccountSummary(email,[own],[{...b,paidAt:'2026-12-01'}],settings,'2026-12').electricity.paidCents,0);
});
test('僅統計本人，取消刪除排除、未出貨不催繳，獨立電費單按帳號歸屬',()=>{
 const orders=[order('own'),order('other',{orderedBy:'other@example.test',name:'乙'}),order('cancel',{status:'cancelled'}),order('deleted',{deletedAt:'today'}),order('new',{status:'new'})];
 const bills=[bill('other',{orders:[{id:'other'}],person:{name:'乙',phone:''},paidAt:'now',utilitiesCents:900000}),bill('solo',{orders:[],accountEmails:[email],paidAt:'now',utilitiesCents:200000}),bill('ambiguous',{orders:[],accountEmails:[],paidAt:'now',utilitiesCents:999000})];
 const s=staffAccountSummary(email,orders,bills,settings,'2026-11');assert.equal(s.unpaidCount,1);assert.equal(s.pendingCount,1);assert.equal(s.bonus.amountCents,36000000);assert.equal(s.electricity.paidCents,200000);assert.equal(s.electricity.remainingCents,800000);
 assert.deepEqual(billAccountEmails(bill('legacy',{orders:[]}),orders),[email]);assert.deepEqual(billAccountEmails(bill('legacy',{orders:[]}),[...orders,order('same-name',{orderedBy:'another@example.test'})]),[]);assert.deepEqual(billAccountEmails(bill('legacy',{orders:[]}),[...orders,order('admin-help',{orderedBy:'admin@example.test'})],[email]),[email]);
 assert.throws(()=>staffAccountSummary(email,orders,bills,settings,'2026-13'));
});
test('歷史已收款封存仍計入，舊電費品項計入、超繳不顯示負數，時價另標示',()=>{
 const b=bill('paid',{paidAt:'now',deletedAt:'hidden',utilitiesCents:900000,lines:[{id:'fee-electricity',grossCents:200000}]});
 const s=staffAccountSummary(email,[order('own',{items:[{id:'market',qty:1,price:0,market:true,shippedQty:1}]})],[b],settings,'2026-11');assert.equal(s.bonus.unpricedCount,1);assert.equal(s.electricity.remainingCents,0);assert.equal(s.electricity.overpaidCents,100000);
});


test('本人全勤加上補貨獎金，跨名稱只算一次且不取其他帳號出攤資料',()=>{
 const days=Object.fromEntries(Array.from({length:30},(_,i)=>['2026-11-'+String(i+1).padStart(2,'0'),'work'])),attendance=[{key:JSON.stringify(['甲','']),person:{name:'甲',phone:''},days},{key:JSON.stringify(['乙','']),person:{name:'乙',phone:''},days}];
 const own=order('own'),summary=staffAccountSummary(email,[own,order('other',{name:'乙',orderedBy:'other@example.test'})],[],settings,'2026-11',[],attendance);
 assert.equal(summary.bonus.awardCents,200000);assert.equal(summary.bonus.attendance.awardCents,200000);assert.equal(summary.bonus.totalAwardCents,400000);assert.equal(summary.bonus.attendance.workDays,30);assert.equal(summary.bonus.attendance.days,undefined);
 assert.equal(staffAccountSummary(email,[own],[],settings,'2026-12',[],attendance).bonus.attendance.awardCents,0);
 const duplicated=staffAccountSummary(email,[own,order('renamed',{name:'乙'})],[],settings,'2026-11',[],attendance);assert.equal(duplicated.bonus.attendance.awardCents,200000);
 const ambiguous=staffAccountSummary(email,[own,order('same-person',{orderedBy:'other@example.test'})],[],settings,'2026-11',[],attendance);assert.equal(ambiguous.bonus.attendance.awardCents,0);
 const missing={...days};delete missing['2026-11-01'];assert.equal(staffAccountSummary(email,[own],[],settings,'2026-11',[],[{...attendance[0],days:missing}]).bonus.attendance.awardCents,200000);
});


test('員工獎金依退貨日期扣除，原叫貨月不回扣，全勤獎金獨立',()=>{
 const o=order('returns',{items:[{id:'n',qty:1000,price:180,category:'兩天一次'}],returns:[{id:'n',qty:10,price:180,returnedAt:'2026-12-06T00:00:00Z'}]}),days=Object.fromEntries(Array.from({length:22},(_,i)=>['2026-11-'+String(i+1).padStart(2,'0'),'work'])),attendance=[{key:JSON.stringify(['甲','']),days}];
 const result=staffAccountSummary(email,[o],[],settings,'2026-11',[],attendance);assert.equal(result.bonus.grossCents,18000000);assert.equal(result.bonus.returnCents,0);assert.equal(result.bonus.amountCents,18000000);assert.equal(result.bonus.awardCents,200000);assert.equal(result.bonus.totalAwardCents,400000);assert.equal(staffAccountSummary(email,[o],[],settings,'2026-12').bonus.returnCents,180000);
});

test('員工柱錢僅顯示本人選定月份已收款，未收款與他人繳費不混入，封存紀錄仍保留',()=>{
 const orders=[order('own'),order('other',{orderedBy:'other@example.test',name:'乙'})],pillar=(id,extra={})=>bill(id,{utilitiesCents:0,lines:[{id:'fee-pillar',name:'柱錢',grossCents:123400}],paidAt:'2026-11-08T00:00:00Z',...extra});
 const bills=[pillar('paid'),pillar('pending',{paidAt:null}),pillar('other',{orders:[{id:'other'}],person:{name:'乙',phone:''}}),pillar('next-month',{date:'2026-12-02'}),pillar('archived',{deletedAt:'hidden',lines:[{name:'柱錢',grossCents:6600}]})];
 const summary=staffAccountSummary(email,orders,bills,settings,'2026-11');assert.equal(summary.pillar.paidCents,130000);assert.deepEqual(new Set(summary.pillar.records.map(r=>r.id)),new Set(['paid','archived']));assert(summary.pillar.records.every(r=>r.paidAt&&r.date.startsWith('2026-11')));assert.equal(summary.bonus.amountCents,18000000);assert.equal(summary.electricity.paidCents,0);
 assert.equal(staffAccountSummary(email,orders,bills,settings,'2026-12').pillar.paidCents,123400);assert.deepEqual(staffAccountSummary(email,orders,[],settings,'2026-11').pillar,{paidCents:0,records:[]});
});
