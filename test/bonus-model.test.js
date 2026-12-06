import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultBonusSettings,normalizeBonusSettings,awardProgress,bonusSummary,attendanceCalendar,attendanceProgress} from '../assets/bonus-model.js';
const settings=normalizeBonusSettings({period:'month',mode:'highest',includeFees:false,tiers:[{threshold:100,reward:10},{threshold:200,reward:30}]});
const item=(id,qty,price,category='公司庫存')=>({id,qty,price,category});
const order=(id,date,items,extra={})=>({id,createdAt:date,items,channel:'order',name:'甲',phone:'0912-345-678',status:'new',...extra});
test('金額達標邊界與最高或累加級距，未設定不發獎金',()=>{
 assert.equal(awardProgress(9999,settings).awardCents,0);assert.equal(awardProgress(10000,settings).awardCents,1000);assert.equal(awardProgress(20000,settings).awardCents,3000);assert.equal(awardProgress(20000,{...settings,mode:'cumulative'}).awardCents,4000);assert.equal(awardProgress(1e6,{...settings,tiers:[]}).configured,false);assert.equal(awardProgress(50000000,defaultBonusSettings()).awardCents,1300000);
 assert.throws(()=>normalizeBonusSettings({...settings,tiers:[{threshold:1,reward:0},{threshold:1,reward:3}]}));
 for(const threshold of [-1,0,1.001,Infinity,NaN])assert.throws(()=>normalizeBonusSettings({...settings,tiers:[{threshold,reward:1}]}));
 assert.equal(normalizeBonusSettings({...settings,tiers:[{threshold:0.29,reward:0.01}]}).tiers[0].thresholdCents,29);
});
test('每天每人跨分類累加、排除取消刪除顧客與額外費用',()=>{
 const orders=[order('a','2026-11-01T01:00:00Z',[item('a',2,30),item('b',1,40,'兩天一次'),item('fee-rent',1,2000,'額外費用')]),order('b','2026-11-02T01:00:00Z',[item('c',1,120,'每日叫貨')],{status:'shipped',phone:'0912 345 678'}),order('c','2026-11-02T01:00:00Z',[item('a',1,500)],{name:'乙'}),...['cancelled','deleted','customer'].map((x,i)=>order(x,'2026-11-02T01:00:00Z',[item('a',1,999)],{status:x==='cancelled'?x:'new',deletedAt:x==='deleted'?'2026-11-02':null,channel:x==='customer'?x:'order'}))];
 const result=bonusSummary(orders,[],settings);assert.equal(result.rows.length,2);const p=result.rows.find(p=>p.name==='甲');assert.equal(p.amountCents,22000);assert.deepEqual(p.days.map(d=>d.cumulativeCents),[10000,22000]);assert.equal(p.awardCents,3000);assert.equal(result.amountCents,72000);
 assert.equal(bonusSummary(orders,[],{...settings,includeFees:true}).amountCents,272000);
 assert.equal(bonusSummary(orders.filter(o=>o.id!=='b'),[],settings).rows.find(p=>p.name==='甲').awardCents,1000);
});
test('依台灣下單日篩選，時價採結帳實價，原始叫貨量不受少出貨改動',()=>{
 const orders=[order('a','2026-10-31T16:01:00Z',[{...item('market',5,0),market:true,shippedQty:3}]),order('b','2026-11-01T15:59:00Z',[item('unknown',1,0)]),order('c','2026-11-01T16:00:00Z',[item('fixed',1,999)])];
 const bills=[{lines:[{orderId:'a',id:'market',unitPriceCents:2500}]}];const r=bonusSummary(orders,bills,settings,{from:'2026-11-01',to:'2026-11-01'});assert.equal(r.rows[0].orderCount,2);assert.equal(r.amountCents,12500);assert.equal(r.unpricedCount,1);assert.equal(r.rows[0].days[0].date,'2026-11-01');assert.equal(r.rows[0].awardCents,1000);
});


test('頁面讀取月份、顯示達標明細與 CSV，錯誤日期停用匯出',async()=>{
 const ids=new Map(),exports=[],requests=[];
 const element=()=>({value:'',checked:false,innerHTML:'',textContent:'',children:[],disabled:false,addEventListener(type,fn){this['on'+type]=fn;},append(child){this.children.push(child);}});
 globalThis.document={getElementById(id){if(!ids.has(id))ids.set(id,element());return ids.get(id);},createElement:element,addEventListener(){}};
 try{const {initBonus}=await import('../assets/bonus-ui.js');const ui=initBonus({api:async(path,method,body)=>{requests.push({path,method,body});return {key:JSON.stringify([body.person.name,body.person.phone.replace(/[\s-]/g,'')]),person:body.person,days:body.days,revision:1};},run:fn=>fn(),toast:()=>{},csv:(...args)=>exports.push(args)});ids.get('bonusMonth').value='2026-11';
 ui.update([order('a','2026-11-01T01:00:00Z',[item('a',1,250)])],[],{settings,revision:1});assert.match(ids.get('bonusPeople').innerHTML,/甲/);assert.match(ids.get('bonusPeople').innerHTML,/NT\$ 30/);assert.match(ids.get('bonusDays').innerHTML,/2026-11-01/);assert.equal(ids.get('bonusMonthField').hidden,false);assert(!ids.get('bonusCalendar').innerHTML.includes('data-attendance-date="2026-10'));assert(!ids.get('bonusCalendar').innerHTML.includes('data-attendance-date="2026-12'));assert.equal((ids.get('bonusCalendar').innerHTML.match(/data-attendance-date=/g)||[]).length,30);assert.equal((ids.get('bonusCalendar').innerHTML.match(/<span aria-hidden="true"><\/span>/g)||[]).length,6);ids.get('exportBonus').onclick();assert(exports[0][1].some(r=>r.includes(250)));
 ids.get('bonusCalendar').onclick({target:{closest:()=>({dataset:{attendanceDate:'2026-11-01'}})}});assert.equal(ids.get('bonusMonth').disabled,false);assert.match(ids.get('bonusAttendanceStatus').textContent,/尚未儲存/);await ids.get('saveBonusAttendance').onclick();assert.equal(requests[0].path,'admin/bonus-attendance');assert.equal(requests[0].body.days['2026-11-01'],'work');assert.equal(ids.get('bonusMonth').disabled,false);ids.get('bonusMonth').value='';ids.get('bonusMonth').onchange();assert.equal(ids.get('exportBonus').disabled,true);assert.match(ids.get('bonusError').textContent,/月份/);
 }finally{delete globalThis.document;}
});


test('全勤僅看當月出攤至少22天，休息或未登記不影響達標',()=>{
 const dates=attendanceCalendar('2026-11');assert.equal(dates.length,30);assert.equal(dates[0],'2026-11-01');assert.equal(dates.at(-1),'2026-11-30');
 const days=Object.fromEntries(dates.slice(0,21).map(date=>[date,'work']));assert.equal(attendanceProgress('2026-11',days).awardCents,0);assert.equal(attendanceProgress('2026-11',days).status,'尚差 1 天');
 days['2026-11-22']='work';let result=attendanceProgress('2026-11',days);assert.equal(result.workDays,22);assert.equal(result.missing,8);assert.equal(result.qualified,true);assert.equal(result.awardCents,200000);
 for(const date of dates.slice(22))days[date]='rest';assert.equal(attendanceProgress('2026-11',days).awardCents,200000);
 const crowdedRest=Object.fromEntries(dates.map((date,i)=>[date,i<8?'rest':'work']));assert.equal(attendanceProgress('2026-11',crowdedRest).awardCents,200000);
 const screenshot=Object.fromEntries(dates.map(date=>[date,'work']));screenshot['2026-10-28']='work';assert.equal(attendanceProgress('2026-11',screenshot).workDays,30);assert.equal(attendanceProgress('2026-11',screenshot).awardCents,200000);
 assert.equal(attendanceCalendar('2028-02').length,29);assert.equal(attendanceCalendar('2027-02').length,28);
});

test('熱銷排行可排除租金電費，淨銷售額仍保留實際收費',async()=>{
 const {analyze}=await import('../assets/metrics.js');const r=analyze([{...order('fee','2026-11-01T00:00:00Z',[{...item('fee-rent',1,2500,'額外費用'),name:'租金位子',unit:'筆',picked:true},{...item('p1',2,50),name:'商品',unit:'包',picked:true}]),status:'shipped',returns:[]}]);assert.equal(r.revenue,2600);const goods=analyze([{...order('fee','2026-11-01T00:00:00Z',[{...item('fee-rent',1,2500,'額外費用'),name:'租金位子（景美）',picked:true},{...item('p1',2,50),name:'商品',picked:true}]),status:'shipped',returns:[]}],{excludeFees:true});assert.equal(goods.revenue,100);assert.equal(goods.qty,2);assert.equal(goods.rows.length,1);assert.deepEqual(r.rows.filter(i=>!i.extraFee).map(i=>i.id),['p1']);
});


test('出攤日期即時重算全勤，月份人員自由切換保留草稿，失敗可重試且不覆蓋未編輯日期',async()=>{
 const ids=new Map(),requests=[],element=()=>({value:'',checked:false,innerHTML:'',textContent:'',children:[],disabled:false,addEventListener(t,f){this['on'+t]=f;},append(c){this.children.push(c);}});
 globalThis.document={getElementById(id){if(!ids.has(id))ids.set(id,element());return ids.get(id);},createElement:element,addEventListener(){}};
 const key=JSON.stringify(['甲','']),otherKey=JSON.stringify(['乙','']),days=Object.fromEntries(attendanceCalendar('2026-10').map((date,i)=>[date,new Date(date+'T00:00:00Z').getUTCDay()%6===0?'rest':'work']));let record={key,person:{name:'甲',phone:''},days,revision:4},fail=false;
 const initial={settings,revision:1,attendance:[record]},orders=[{...order('a','2026-10-01T01:00:00Z',[item('a',1,250)]),phone:''},{...order('b','2026-10-01T01:00:00Z',[item('b',1,250)]),name:'乙',phone:''}];
 try{const {initBonus}=await import('../assets/bonus-ui.js');const ui=initBonus({api:async(path,method,body)=>{requests.push(body);if(fail)throw Error('模擬連線失敗');assert.equal(body.revision,record.revision);const next={...record.days};for(const [date,status]of Object.entries(body.days))if(status===null)delete next[date];else next[date]=status;record={...record,days:next,revision:record.revision+1};return record;},run:fn=>fn(),toast:()=>{},csv:()=>{}});
 ids.get('bonusMonth').value='2026-10';ui.update(orders,[],initial);ids.get('bonusAttendancePerson').value=key;ids.get('bonusAttendancePerson').onchange();assert.match(ids.get('bonusAttendanceStatus').textContent,/22 \/ 22/);assert.match(ids.get('bonusAttendanceStatus').textContent,/NT\$ 2,000/);
 const click=date=>ids.get('bonusCalendar').onclick({target:{closest:()=>({dataset:{attendanceDate:date}})}});
 click('2026-10-01');assert.equal(ids.get('bonusMonth').disabled,false);assert.equal(ids.get('bonusAttendancePerson').disabled,false);assert.match(ids.get('bonusPeople').innerHTML,/21 天/);assert.match(ids.get('bonusPeople').innerHTML,/未儲存預覽/);
 ids.get('bonusAttendancePerson').value=otherKey;ids.get('bonusAttendancePerson').onchange();assert.equal(ids.get('saveBonusAttendance').disabled,true);ids.get('bonusAttendancePerson').value=key;ids.get('bonusAttendancePerson').onchange();assert.match(ids.get('bonusAttendanceStatus').textContent,/21 \/ 22/);
 ids.get('bonusMonth').value='2026-11';ids.get('bonusMonth').onchange();click('2026-11-02');ui.update(orders,[],initial);assert.match(ids.get('bonusAttendanceStatus').textContent,/尚未儲存/);
 fail=true;await assert.rejects(ids.get('saveBonusAttendance').onclick(),/連線失敗/);assert.equal(ids.get('saveBonusAttendance').disabled,false);assert.match(ids.get('bonusError').textContent,/連線失敗/);
 fail=false;await ids.get('saveBonusAttendance').onclick();assert.deepEqual(requests.at(-1).days,{'2026-10-01':'rest','2026-11-02':'work'});assert.equal(record.days['2026-10-02'],'work');assert.equal(ids.get('saveBonusAttendance').disabled,true);assert(!ids.get('bonusAttendanceStatus').textContent.includes('尚未儲存'));ui.update(orders,[],initial);assert.equal(ids.get('saveBonusAttendance').disabled,true);
 ids.get('bonusMonth').value='2026-10';ids.get('bonusMonth').onchange();assert.match(ids.get('bonusPeople').innerHTML,/21 天/);assert(!ids.get('bonusPeople').innerHTML.includes('未儲存預覽'));
 }finally{delete globalThis.document;}
});


test('獎金列原始叫貨額與退貨扣除額，扣除後跨門檻則重新計算獎金，退貨回扣原訂單月份',()=>{
 const o=order('bonus-return','2026-11-01T00:00:00Z',[item('n',1000,180),item('fee-rent',1,2700,'額外費用'),item('fee-electricity',1,1000,'額外費用')],{status:'returned',returns:[{id:'n',qty:10,price:180,returnedAt:'2026-12-06T00:00:00Z'},{id:'fee-rent',qty:1,price:2700}]});const rules=defaultBonusSettings();
 const result=bonusSummary([o],[],rules,{from:'2026-11-01',to:'2026-11-30'}),p=result.rows[0];assert.equal(p.grossCents,18000000);assert.equal(p.returnCents,180000);assert.equal(p.amountCents,17820000);assert.equal(p.awardCents,0);assert.equal(p.remainingCents,180000);assert.equal(p.days[0].date,'2026-11-01');assert.equal(p.days[0].grossCents,18000000);assert.equal(p.days[0].returnCents,180000);assert.equal(p.days[0].cumulativeCents,17820000);assert.equal(result.returnCents,180000);
 const december=bonusSummary([o],[],rules,{from:'2026-12-01',to:'2026-12-31'});assert.equal(december.returnCents,0);assert.equal(december.rows.length,0);assert.equal(o.items[0].qty,1000);assert.equal(o.returns[0].qty,10);
 const paidCredit={lines:[],credits:[{orderId:o.id,appliedCents:180000}]};assert.equal(bonusSummary([o],[paidCredit],rules).returnCents,180000);
});
test('獎金退貨採原時價結帳單價，多次退貨逐筆計算；全退歸零、未定時價不編造金額',()=>{
 const o=order('market-return','2026-11-02T00:00:00Z',[{...item('n',10,0),market:true}],{returns:[{id:'n',qty:2,price:999},{id:'n',qty:1,price:999}]});
 let p=bonusSummary([o],[],settings).rows[0];assert.equal(p.unpricedCount,1);assert.equal(p.returnCents,0);
 p=bonusSummary([o],[{lines:[{orderId:o.id,id:'n',unitPriceCents:12345}]}],settings).rows[0];assert.equal(p.grossCents,123450);assert.equal(p.returnCents,37035);assert.equal(p.amountCents,86415);
 const full={...o,returns:[{id:'n',qty:10}]};p=bonusSummary([full],[{lines:[{orderId:o.id,id:'n',unitPriceCents:12345}]}],settings).rows[0];assert.equal(p.amountCents,0);assert.equal(p.awardCents,0);
 assert.equal(bonusSummary([{...o,status:'cancelled'},{...o,id:'deleted',deletedAt:'now'}],[],settings).rows.length,0);
});
