import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeDaily,defaultDailySupply} from '../assets/daily-summary-model.js';
const item=(extra={})=>({id:'p1',name:'白豆腐',code:'P195',category:'每日叫貨',unit:'板',price:210,qty:2,...extra});
const order=(id,extra={})=>({id,channel:'order',name:'測試夥伴',phone:'',createdAt:'2026-11-25T16:10:00Z',status:'new',items:[item()],returns:[],...extra});
const options={date:'2026-11-26'};

test('闆娘與娃娃不計入每日叫貨及兩天一次的數量、金額與分享來源',()=>{
 const orders=[order('owner',{name:' 闆娘 ',items:[item(),item({id:'p2',category:'兩天一次'})]}),order('doll',{name:'娃娃',items:[item({qty:10})]}),order('other',{name:'其他批發人'})];
 const s=summarizeDaily(orders,[],[],options);
 assert.equal(s.orderCount,1);assert.equal(s.peopleCount,1);assert.equal(s.amountCents,42000);assert.equal(s.rows.length,1);assert.equal(s.rows[0].qty,2);assert.deepEqual(s.rows[0].contributors.map(p=>p.name),['其他批發人']);
});
test('依台灣日期含未出貨，排除取消刪除與顧客，單位分開',()=>{
 const s=summarizeDaily([order('new'),order('shipped',{status:'shipped',items:[item({qty:3,unit:'包'})],returns:[item({qty:1})]}),order('cancel',{status:'cancelled'}),order('deleted',{deletedAt:'today'}),order('customer',{channel:'customer'}),order('yesterday',{createdAt:'2026-11-25T15:59:00Z'})],[],[],options);
 assert.equal(s.orderCount,2);assert.equal(s.pendingOrders,1);assert.equal(s.rows.length,2);assert.equal(s.units.get('板'),2);assert.equal(s.units.get('包'),3);assert.equal(s.amountCents,105000);assert.equal(s.rows.find(r=>r.unit==='包').returnedQty,1);
});
test('固定價用下單價格，時價用結帳快照，缺價另計',()=>{
 const orders=[order('fixed'),order('priced',{status:'shipped',items:[item({market:true,price:0,qty:3})]}),order('unpriced',{items:[item({market:true,price:0,qty:4})]})];
 const s=summarizeDaily(orders,[{deletedAt:'hidden-only',lines:[{orderId:'priced',id:'p1',unitPriceCents:22550}]}],[{id:'p1',orderPrice:9999}],options);
 assert.equal(s.amountCents,109650);assert.equal(s.unpricedQty,4);assert.equal(s.rows[0].qty,9);
});
test('分類與出貨狀態篩選保留原叫貨量',()=>{
 const orders=[order('pending'),order('partial',{status:'shipped',items:[item({picked:false})]}),order('company',{items:[item({category:'公司庫存'})]})];
 const s=summarizeDaily(orders,[],[],{...options,supply:'每日叫貨',status:'shipped'});
 assert.equal(s.orderCount,1);assert.equal(s.rows[0].qty,2);assert.equal(s.rows[0].shippedQty,0);assert.equal(s.rows[0].pendingQty,0);
});
test('頁面可初始化、更新、切換及匯出待定時價',async()=>{
 const ids=new Map(),exports=[];
 globalThis.document={getElementById(id){if(!ids.has(id))ids.set(id,{value:'',innerHTML:'',textContent:'',disabled:false,selectedOptions:[{textContent:'全部'}],addEventListener(type,fn){this['on'+type]=fn;}});return ids.get(id);}};
 try{
 const {initDailySummary}=await import('../assets/daily-summary-ui.js');
 const ui=initDailySummary({csv:(...args)=>exports.push(args)});
 ids.get('dailyDate').value='2026-11-26';ids.get('dailySupply').value='all';ids.get('dailyStatus').value='all';
 ui.update([order('market',{items:[item({market:true,price:0})]})],[],[]);
 assert.match(ids.get('dailyRows').innerHTML,/白豆腐/);assert(!ids.get('dailyRows').innerHTML.includes('待定時價'));assert(!ids.get('dailyRows').innerHTML.includes('<small>'));assert.equal((ids.get('dailyRows').innerHTML.match(/<td/g)||[]).length,2);
 ids.get('exportDaily').onclick();assert(exports[0][1].some(r=>r.includes('尚有時價未定價')));
 ids.get('dailyStatus').value='shipped';ids.get('dailyStatus').onchange();assert.equal(ids.get('exportDaily').disabled,true);
 }finally{delete globalThis.document;}
});


test('每日彙總排除公司庫存、兩筆租金與電費，畫面合計及CSV都不計入，只有排除品項的原單不算筆數',async()=>{
 const mixed=order('mixed',{items:[item({id:'co',category:'公司庫存',name:'公司木耳',qty:5,price:999}),item({id:'two',category:'兩天一次',name:'兩天麵腸',qty:3,unit:'包',price:100}),item({id:'daily',qty:2}),item({id:'fee-rent',name:'租金位子',category:'額外費用',price:2700,qty:1}),item({id:'fee-rent-2',name:'租金位子（二）',category:'客製化品項',price:3200,qty:1}),item({id:'fee-electricity',name:'電費',category:'其他品項',price:10000,qty:1}),item({id:'old-rent',name:'租金位子（景美）',category:'客製化品項',price:2600,qty:1})]}),onlyExcluded=order('only-excluded',{items:[item({category:'公司庫存'}),item({fee:true,category:'其他品項'})]}),catalogCompany=order('legacy-company',{items:[item({id:'old-company',category:undefined})]});
 const list=[mixed,onlyExcluded,catalogCompany],catalog=[{id:'old-company',category:'公司庫存'}],summary=summarizeDaily(list,[],catalog,options);assert.equal(summary.orderCount,1);assert.deepEqual(summary.rows.map(row=>row.name),['兩天麵腸','白豆腐']);assert.equal(summary.amountCents,72000);assert.equal(summary.units.get('包'),3);assert.equal(summary.units.get('板'),2);assert.equal(summarizeDaily(list,[],catalog,{...options,supply:'公司庫存'}).rows.length,0);
 const nodes=new Map(),exports=[];globalThis.document={getElementById(id){if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',selectedOptions:[{textContent:'全部'}],addEventListener(type,fn){this['on'+type]=fn;}});return nodes.get(id);}};
 try{const {initDailySummary}=await import('../assets/daily-summary-ui.js');const ui=initDailySummary({csv:(...args)=>exports.push(args)});nodes.get('dailyDate').value=options.date;nodes.get('dailySupply').value='all';nodes.get('dailyStatus').value='all';ui.update(list,[],catalog);nodes.get('exportDaily').onclick();const csvText=JSON.stringify(exports);for(const text of ['公司木耳','租金位子','fee-rent','fee-electricity'])assert(!csvText.includes(text));assert(!nodes.get('dailySources').innerHTML.includes('公司庫存'));assert(nodes.get('dailyRows').innerHTML.includes('兩天麵腸'));}finally{delete globalThis.document;}
});


test('僅統計兩天一次與每日叫貨，其他雜項不混入畫面與合計',()=>{
 const s=summarizeDaily([order('mixed',{items:[item(),item({id:'two',category:'兩天一次（冷藏）',name:'麵腸',qty:3}),item({id:'custom',category:'客製化品項',custom:true,qty:50}),item({id:'other',category:'其他品項',qty:50}),item({id:'fee-electricity',category:'每日叫貨',qty:100})]}),order('only-other',{items:[item({category:'其他品項'})]})],[],[],options);
 assert.equal(s.orderCount,1);assert.deepEqual(s.rows.map(r=>r.id),['two','p1']);assert.equal(s.units.get('板'),5);assert.equal(s.amountCents,105000);
});

test('週日三五預設兩類，其他日每日叫貨；手動查看兩天一次不受限制',async()=>{
 for(const day of ['2026-12-06','2026-12-09','2026-12-11'])assert.equal(defaultDailySupply(day),'all');
 for(const day of ['2026-12-07','2026-12-08','2026-12-10','2026-12-12'])assert.equal(defaultDailySupply(day),'每日叫貨');
 const nodes=new Map();globalThis.document={getElementById(id){if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',selectedOptions:[{textContent:'兩天一次'}],addEventListener(type,fn){this['on'+type]=fn;}});return nodes.get(id);}};
 try{const {initDailySummary}=await import('../assets/daily-summary-ui.js');const ui=initDailySummary({csv(){}});nodes.get('dailyDate').value='2026-12-07';nodes.get('dailyStatus').value='all';
 ui.update([order('monday',{createdAt:'2026-12-07T00:00:00+08:00',items:[item(),item({id:'two',name:'臨時麵腸',category:'兩天一次'})]})],[],[]);
 nodes.get('dailyDate').onchange();assert.equal(nodes.get('dailySupply').value,'每日叫貨');assert(!nodes.get('dailyRows').innerHTML.includes('臨時麵腸'));assert(nodes.get('dailyRows').innerHTML.includes('白豆腐'));
 nodes.get('dailySupply').value='兩天一次';nodes.get('dailySupply').onchange();assert(nodes.get('dailyRows').innerHTML.includes('臨時麵腸'));assert(!nodes.get('dailyRows').innerHTML.includes('白豆腐'));
 nodes.get('dailyDate').value='2026-12-09';nodes.get('dailyDate').onchange();assert.equal(nodes.get('dailySupply').value,'all');
 }finally{delete globalThis.document;}
});
