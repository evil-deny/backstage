import {bonusSummary,defaultBonusSettings,awardProgress,attendanceCalendar,attendanceProgress} from './bonus-model.js?v=return-deduction-20261206';
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>'NT$ '+(c/100).toLocaleString('zh-TW',{maximumFractionDigits:2});
export function initBonus({api,run,toast,csv}){
 let orders=[],bills=[],settings=defaultBonusSettings(),revision=0,serverRevision=0,dirty=false,loaded=false,selected='',summary={rows:[]},attendance=[],attendanceDraft=null,attendanceContext='',attendanceRevision=0,attendanceDirty=false,attendanceDrafts=new Map(),attendanceSaving=new Set();
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});$('bonusMonth').value=today.slice(0,7);$('bonusFrom').value=today.slice(0,7)+'-01';$('bonusTo').value=today;
 function tierRow(t={}){const row=document.createElement('div');row.className='bonus-tier';row.innerHTML=`<label>叫貨達到（元）<input data-bonus-threshold type="number" min="0.01" step="0.01" placeholder="達標金額" value="${esc(t.thresholdCents===undefined?'':t.thresholdCents/100)}"></label><label>獎金（元）<input data-bonus-reward type="number" min="0" step="0.01" placeholder="獎金金額" value="${esc(t.rewardCents===undefined?'':t.rewardCents/100)}"></label><button type="button" data-remove-bonus-tier>移除此級距</button>`;$('bonusTiers').append(row);}
 function loadForm(){dirty=false;revision=serverRevision;$('bonusRulePeriod').value=settings.period;$('bonusMode').value=settings.mode;$('bonusIncludeFees').checked=settings.includeFees;$('bonusTiers').textContent='';for(const tier of settings.tiers.length?settings.tiers:[{}])tierRow(tier);}
 function range(){
  $('bonusMonthField').hidden=settings.period!=='month';$('bonusFromField').hidden=$('bonusToField').hidden=settings.period!=='custom';
  if(settings.period==='all')return {from:'',to:''};
  if(settings.period==='custom'){const from=$('bonusFrom').value,to=$('bonusTo').value;if(!from||!to||from>to)throw Error('請選擇有效的起訖日期');return {from,to};}
  const month=$('bonusMonth').value;if(!/^\d{4}-\d{2}$/.test(month))throw Error('請選擇累計月份');const [year,m]=month.split('-').map(Number);return {from:month+'-01',to:new Date(Date.UTC(year,m,0)).toISOString().slice(0,10)};
 }
 const award=p=>!settings.tiers.length?'尚未設定':(p.unpricedCount?'暫估 ':'')+money(p.awardCents);
 function render(){
  let dates;try{dates=range();summary=bonusSummary(orders,bills,settings,dates);$('bonusError').textContent='';}catch(e){$('bonusError').textContent=e.message;$('bonusPeople').textContent='';$('bonusDays').textContent='';$('exportBonus').disabled=true;return;}
  for(const record of attendance){if(!summary.rows.some(p=>p.key===record.key)&&Object.keys(record.days).some(d=>d.startsWith($('bonusMonth').value)))summary.rows.push({key:record.key,name:record.person.name,phone:record.person.phone,grossCents:0,returnCents:0,amountCents:0,unpricedCount:0,orderCount:0,days:[],...awardProgress(0,settings)});}
  let fullAttendanceTotal=0;for(const p of summary.rows){p.attendance=attendanceProgress($('bonusMonth').value,attendanceDrafts.get(p.key)?.days||attendance.find(a=>a.key===p.key)?.days||{});fullAttendanceTotal+=p.attendance.awardCents;}
  $('bonusRuleDescription').textContent=(settings.period==='month'?'每月重新累計':settings.period==='all'?'持續累計，不歸零':'依自訂日期範圍累計')+'；'+(settings.includeFees?'包含員工訂單中的額外費用':'不含租金位子、電費等額外費用')+'；'+(settings.mode==='highest'?'採最高達標級距獎金':'各達標級距獎金累加')+'；退貨回扣原訂單月份，以扣除後金額判斷補貨獎金。';
  $('bonusRuleStatus').textContent=settings.tiers.length?settings.tiers.map(t=>money(t.thresholdCents)+' → '+money(t.rewardCents)).join('；'):'尚未設定獎金規則，請先填寫達標金額與獎金。';
  $('bonusMetrics').innerHTML=`<article class="metric"><p>原始商品叫貨額</p><strong>${money(summary.grossCents)}</strong><small>${summary.rows.length} 位批發人${summary.unpricedCount?'；尚有 '+summary.unpricedCount+' 筆時價未定':''}</small></article><article class="metric"><p>退貨扣除額</p><strong class="bonus-return-amount">− ${money(summary.returnCents)}</strong><small>回扣原訂單月份</small></article><article class="metric"><p>扣除後累計</p><strong>${money(summary.amountCents)}</strong><small>用於判斷補貨獎金門檻</small></article><article class="metric"><p>補貨達標人數</p><strong>${settings.tiers.length?summary.qualified:'—'}</strong><small>依目前已知金額計算</small></article><article class="metric"><p>獎金合計${attendanceDrafts.size?'（預覽）':''}</p><strong>${summary.unpricedCount?'暫估 ':''}${money(summary.awardCents+fullAttendanceTotal)}</strong><small>本頁計算獎金，未記錄實際發放</small></article>`;
  $('bonusPeople').innerHTML=summary.rows.map(p=>`<tr><td><strong>${esc(p.name)}</strong><small>${p.orderCount} 筆訂單</small></td><td>${money(p.grossCents)}</td><td class="bonus-return-amount">− ${money(p.returnCents)}</td><td class="price">${money(p.amountCents)}${p.unpricedCount?'<small class="daily-unpriced">尚有時價未定</small>':''}</td><td>${!p.configured?'尚未設定':p.nextThresholdCents===null?'最高級距已達成':`還差 <b>${money(p.remainingCents)}</b><small>下一門檻 ${money(p.nextThresholdCents)}</small>`}</td><td><span class="bonus-award ${p.achieved?'is-qualified':''}">${esc(award(p))}</span></td><td><span class="bonus-award ${p.attendance.qualified?'is-qualified':''}">${money(p.attendance.awardCents)}</span><small>${p.attendance.workDays} 天 · ${p.attendance.status}${attendanceDrafts.has(p.key)?'（未儲存預覽）':''}</small></td><td class="price">${p.unpricedCount?'暫估 ':''}${money(p.awardCents+p.attendance.awardCents)}</td><td><button data-bonus-person="${esc(p.key)}">每日明細</button></td></tr>`).join('')||'<tr><td colspan="9" class="empty">這段期間沒有符合條件的批發叫貨訂單</td></tr>';
  if(selected&&!summary.rows.some(p=>p.key===selected))selected='';
  const people=selected?summary.rows.filter(p=>p.key===selected):summary.rows;$('bonusDailyTitle').textContent=(selected?people[0].name+' · ':'')+'每日叫貨與累計';
  $('bonusDays').innerHTML=people.flatMap(p=>p.days.map(d=>({person:p,...d}))).sort((a,b)=>a.date.localeCompare(b.date)||a.person.name.localeCompare(b.person.name,'zh-Hant')).map(d=>`<tr><td>${esc(d.date)}</td><td>${esc(d.person.name)}</td><td>${money(d.grossCents)}</td><td class="bonus-return-amount">− ${money(d.returnCents)}</td><td>${money(d.amountCents)}${d.unpricedCount?'<small class="daily-unpriced">尚有時價未定</small>':''}</td><td class="price">${money(d.cumulativeCents)}</td><td>${!settings.tiers.length?'尚未設定':(d.cumulativeUnpricedCount?'暫估 ':'')+money(d.awardCents)}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">尚無每日明細</td></tr>';
  $('exportBonus').disabled=!summary.rows.length;renderAttendance();
 }
 for(const id of ['bonusMonth','bonusFrom','bonusTo'])$(id).addEventListener('change',render);
 $('bonusRules').addEventListener('input',()=>dirty=true);$('bonusRules').addEventListener('change',()=>dirty=true);
 $('addBonusTier').onclick=()=>{if($('bonusTiers').children.length>=20){toast('最多可設定 20 個級距');return;}dirty=true;tierRow();};
 $('bonusTiers').onclick=e=>{if(e.target.closest('[data-remove-bonus-tier]')){e.target.closest('.bonus-tier').remove();dirty=true;}};
 $('reloadBonusRules').onclick=loadForm;
 $('saveBonusRules').onclick=()=>run(async()=>{
  const tiers=[...$('bonusTiers').querySelectorAll('.bonus-tier')].map(row=>({threshold:row.querySelector('[data-bonus-threshold]').value,reward:row.querySelector('[data-bonus-reward]').value})).filter(t=>t.threshold!==''||t.reward!=='').map(t=>{if(t.threshold===''||t.reward==='')throw Error('每個級距都要填寫門檻與獎金');return {threshold:Number(t.threshold),reward:Number(t.reward)};});
  const button=$('saveBonusRules');button.disabled=true;try{const result=await api('admin/bonus-settings','PATCH',{revision,settings:{period:$('bonusRulePeriod').value,mode:$('bonusMode').value,includeFees:$('bonusIncludeFees').checked,tiers}});settings=result.settings;serverRevision=result.revision;loadForm();render();toast('獎金規則已儲存');}finally{button.disabled=false;}
 });
 document.addEventListener('click',e=>{const b=e.target.closest('[data-bonus-person]');if(b){selected=b.dataset.bonusPerson;render();$('bonusDailyPanel').scrollIntoView({behavior:'smooth',block:'start'});}});
 $('bonusAllPeople').onclick=()=>{selected='';render();};
 $('exportBonus').onclick=()=>{const dates=range();csv('獎金累計-'+(dates.from||'全部')+'-'+(dates.to||'累計')+'.csv',[
  ['起始日',dates.from||'不限'],['結束日',dates.to||'不限'],['規則',$('bonusRuleDescription').textContent],['依目前規則計算，非獎金發放紀錄'],
  ['批發人','原始商品叫貨額（元）','退貨扣除額（元）','扣除後累計（元）','補貨獎金（元）','全勤獎金（元）','獎金合計（元）','出攤天數','全勤狀態','距下一門檻（元）','待定時價筆數'],...summary.rows.map(p=>[p.name,p.grossCents/100,p.returnCents/100,p.amountCents/100,p.configured?p.awardCents/100:'尚未設定',p.attendance.awardCents/100,(p.awardCents+p.attendance.awardCents)/100,p.attendance.workDays,p.attendance.status,p.configured?p.remainingCents/100:'尚未設定',p.unpricedCount]),[],
  ['日期','批發人','原始商品叫貨額（元）','退貨扣除額（元）','扣除後金額（元）','扣除後累計（元）','當日累計達標獎金（元）'],...summary.rows.flatMap(p=>p.days.map(d=>[d.date,p.name,d.grossCents/100,d.returnCents/100,d.amountCents/100,d.cumulativeCents/100,p.configured?d.awardCents/100:'尚未設定']))]);};

 function attendancePeople(){const people=new Map();for(const o of orders.filter(o=>o.channel==='order'&&!o.deletedAt&&o.status!=='cancelled')){const key=JSON.stringify([String(o.name||'').trim(),String(o.phone||'').replace(/[\s-]/g,'')]);people.set(key,{key,name:o.name,phone:o.phone||''});}for(const a of attendance)people.set(a.key,{key:a.key,...a.person});return [...people.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'));}
 function renderAttendance(){
  const people=attendancePeople(),select=$('bonusAttendancePerson'),prior=select.value;
  select.innerHTML=people.map(p=>`<option value="${esc(p.key)}">${esc(p.name)}</option>`).join('');select.value=people.some(p=>p.key===prior)?prior:(people[0]?.key||'');
  const key=select.value,month=$('bonusMonth').value,context=JSON.stringify([key,month]),record=attendance.find(a=>a.key===key);
  const draft=attendanceDrafts.get(key);attendanceDraft=draft?.days||{...(record?.days||{})};attendanceRevision=draft?.revision??record?.revision??0;attendanceContext=context;attendanceDirty=!!draft;
  select.disabled=$('bonusMonth').disabled=false;$('saveBonusAttendance').disabled=!key||!attendanceDirty||attendanceSaving.has(key);$('saveBonusAttendance').textContent=attendanceSaving.has(key)?'儲存中…':'儲存出攤紀錄';
  if(!key){$('bonusCalendar').textContent='尚無批發人訂單';$('bonusAttendanceStatus').textContent='';return;}
  const dates=attendanceCalendar(month),result=attendanceProgress(month,attendanceDraft);
  $('bonusAttendanceStatus').textContent=`當月出攤 ${result.workDays} / 22 天 · ${result.status} · 全勤獎金 ${money(result.awardCents)}${attendanceDirty?'（尚未儲存）':''}`;
  $('bonusCalendar').innerHTML=['一','二','三','四','五','六','日'].map(w=>`<strong class="bonus-weekday">${w}</strong>`).join('')+Array.from({length:(new Date(month+'-01T00:00:00Z').getUTCDay()+6)%7},()=>'<span aria-hidden="true"></span>').join('')+dates.map(date=>{const state=attendanceDraft[date],label=state==='work'?'出攤':state==='rest'?'休息':'未登記';return `<button type="button" class="bonus-date ${state||'unknown'} ${date.startsWith(month)?'':'outside-month'}" data-attendance-date="${date}" ${date>today||attendanceSaving.has(key)?'disabled':''} aria-label="${date} ${label}"><b>${Number(date.slice(5,7))}/${Number(date.slice(8))}</b><span>${label}</span></button>`;}).join('');
 }
 $('bonusAttendancePerson').onchange=renderAttendance;
 $('bonusCalendar').onclick=e=>{const button=e.target.closest('[data-attendance-date]');if(!button||button.disabled)return;const key=$('bonusAttendancePerson').value,date=button.dataset.attendanceDate;if(!key||attendanceSaving.has(key)||date>today)return;let draft=attendanceDrafts.get(key);if(!draft){draft={days:{...attendanceDraft},revision:attendanceRevision,changes:new Map()};attendanceDrafts.set(key,draft);}const state=draft.days[date];if(state==='rest')delete draft.days[date];else draft.days[date]=state==='work'?'rest':'work';draft.changes.set(date,draft.days[date]||null);render();};
 $('reloadBonusAttendance').onclick=()=>{attendanceDrafts.delete($('bonusAttendancePerson').value);render();};
 $('saveBonusAttendance').onclick=()=>run(async()=>{
  const key=$('bonusAttendancePerson').value,person=attendancePeople().find(p=>p.key===key),draft=attendanceDrafts.get(key);if(!person||!draft||attendanceSaving.has(key))return;
  attendanceSaving.add(key);renderAttendance();let saveError='';
  try{const pending=[...draft.changes];while(pending.length){const chunk=pending.slice(0,42),result=await api('admin/bonus-attendance','PATCH',{person:{name:person.name,phone:person.phone},revision:draft.revision,days:Object.fromEntries(chunk)});attendance=attendance.filter(a=>a.key!==result.key).concat(result);draft.revision=result.revision;for(const [date]of chunk)draft.changes.delete(date);pending.splice(0,chunk.length);}attendanceDrafts.delete(key);$('bonusError').textContent='';toast('出攤紀錄已儲存，獎金已重新計算');}
  catch(e){saveError=e.message;throw e;}
  finally{attendanceSaving.delete(key);render();if(saveError)$('bonusError').textContent=saveError;}
 });
 return {update(nextOrders,nextBills,data){orders=nextOrders;bills=nextBills;settings=data.settings;if(data.attendance){const records=new Map(attendance.map(a=>[a.key,a]));for(const record of data.attendance){const current=records.get(record.key);if(!current||record.revision>=current.revision)records.set(record.key,record);}attendance=[...records.values()];}serverRevision=data.revision;if(!dirty)loadForm();if(!loaded){$('bonusRules').open=!settings.tiers.length;loaded=true;}render();}};
}
