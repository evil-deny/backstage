import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {pillarRows} from '../assets/pillar-model.js';import {initPillar} from '../assets/pillar-ui.js';
const order=(id,extra={})=>({id,name:'甲',phone:'',channel:'order',createdAt:'2026-12-06T00:00:00+08:00',status:'new',items:[{id:'fee-pillar',name:'柱錢',price:500,qty:1,unit:'筆',fee:true,category:'額外費用'}],returns:[],...extra});
const bill=(id,orderId,paidAt=null,extra={})=>({id,date:'2026-12-06',person:{name:'甲',phone:''},orders:[{id:orderId}],lines:[{id:'fee-pillar',orderId,grossCents:50000}],credits:[],paidAt,...extra});
test('柱錢按月份人員統計，收款前待收、收款後只計一次，舊已收款紀錄封存仍保留',()=>{
 const orders=[order('paid'),order('billed'),order('pending'),order('other',{name:'乙'}),order('cancel',{status:'cancelled'}),order('deleted',{deletedAt:'now'}),order('prior',{createdAt:'2026-11-01T00:00:00+08:00'})],bills=[bill('p','paid','now',{deletedAt:'hidden'}),bill('u','billed')];
 const rows=pillarRows(orders,bills,'2026-12'),a=rows.find(r=>r.person.name==='甲');assert.equal(a.totalCents,150000);assert.equal(a.paidCents,50000);assert.equal(a.pendingCents,100000);assert.equal(a.records.length,3);assert.equal(rows.find(r=>r.person.name==='乙').pendingCents,50000);assert.equal(pillarRows(orders,bills,'2026-11')[0].totalCents,50000);assert.equal(pillarRows(orders,bills,'2026-13').length,0);assert.equal(pillarRows(orders,bills,'2026-12',[JSON.stringify(['甲',''])]).length,1);
 const after=pillarRows(orders,[bills[0],{...bills[1],paidAt:'now'}],'2026-12').find(r=>r.person.name==='甲');assert.equal(after.paidCents,100000);assert.equal(after.pendingCents,50000);
 const multi=bill('multi','a','now',{orders:[{id:'a'},{id:'b'}],lines:[{id:'fee-pillar',orderId:'a',grossCents:50000},{id:'fee-pillar',orderId:'b',grossCents:30000},{id:'fee-electricity',orderId:'a',grossCents:999999}]});assert.equal(pillarRows([], [multi],'2026-12')[0].paidCents,80000);
});
test('柱錢專區位於電費下方，月份人員篩選更新合計與原單明細，未填不產生紀錄',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),nodes=new Map();for(const id of ['pillarMonth','pillarPerson','pillarMetrics','pillarRows'])nodes.set(id,{value:'',innerHTML:'',addEventListener(type,fn){this['on'+type]=fn;}});globalThis.document={getElementById:id=>nodes.get(id)};
 try{assert(html.indexOf('data-view="pillar"')>html.indexOf('data-view="electricity"'));const ui=initPillar();nodes.get('pillarMonth').value='2026-12';ui.update([order('original-a'),order('other',{name:'乙'})],{bills:[],removedPersonKeys:[]});assert.match(nodes.get('pillarMetrics').innerHTML,/NT\$ 1,000/);assert.match(nodes.get('pillarRows').innerHTML,/原單 original-a/);nodes.get('pillarPerson').value=JSON.stringify(['甲','']);nodes.get('pillarPerson').onchange();assert.match(nodes.get('pillarMetrics').innerHTML,/NT\$ 500/);assert(!nodes.get('pillarRows').innerHTML.includes('乙'));nodes.get('pillarMonth').value='2026-11';nodes.get('pillarMonth').onchange();assert.match(nodes.get('pillarRows').innerHTML,/這個月份尚無柱錢紀錄/);ui.update([order('blank',{items:[]})],{bills:[],removedPersonKeys:[]});assert.match(nodes.get('pillarRows').innerHTML,/這個月份尚無柱錢紀錄/);
 }finally{delete globalThis.document;}
});

test('獨立柱錢紀錄不跟訂單刪除，且可獨立隱藏',()=>{
 const record={id:'order:gone',person:{name:'甲',phone:''},orderId:'gone',date:'2026-12-01',amountCents:60000,paid:false};assert.equal(pillarRows([],[],'2026-12',[],[record])[0].pendingCents,60000);assert.equal(pillarRows([{id:'gone',deletedAt:'now'}],[],'2026-12',[],[record])[0].totalCents,60000);assert.equal(pillarRows([],[],'2026-12',[],[]).length,0);
});
