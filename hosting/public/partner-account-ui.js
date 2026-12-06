const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>'NT$ '+(c/100).toLocaleString('zh-TW',{maximumFractionDigits:2});
export const orderMonth=value=>new Date(value).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7);
const icon=path=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const icons={orders:icon('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 7h6M9 11h6M9 15h3"/>'),bonus:icon('<path d="M8 3h8v7a4 4 0 0 1-8 0V3ZM8 5H4v3a4 4 0 0 0 4 4M16 5h4v3a4 4 0 0 1-4 4M12 14v6M8 21h8"/>'),electricity:icon('<path d="m13 2-8 12h6l-1 8 9-12h-6l1-8Z"/>')};
export function pillarPaymentMarkup(data){
 const pillar=data.pillar;if(!(pillar?.paidCents>0))return '';
 const dateLabel=value=>{const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.getTime())?`${value}（${'日一二三四五六'[date.getUTCDay()]}）`:value;};
 return `<section class="partner-account-card account-visual account-pillar"><div class="account-visual-heading"><span class="account-icon">${icons.orders}</span><h3>柱錢</h3></div><span class="account-month">${esc(data.month)}</span><div class="account-hero"><span>已繳柱錢</span><strong>${money(pillar.paidCents)}</strong></div><details class="pillar-paid-details"><summary>繳費明細（${pillar.records.length} 筆）</summary>${pillar.records.map(record=>`<div class="pillar-paid-record"><time datetime="${esc(record.date)}">${esc(dateLabel(record.date))}</time><strong>${money(record.amountCents)}</strong><span>已繳</span></div>`).join('')}</details></section>`;
}
export function accountSummaryMarkup(data,{now=new Date()}={}){
 const b=data.bonus,e=data.electricity,tiers=b.tiers||[],next=b.nextThresholdCents;
 const paidRatio=e.targetCents>0?Math.max(0,Math.min(100,e.paidCents/e.targetCents*100)):100;
 return `<section class="partner-account-card account-visual account-orders"><div class="account-visual-heading"><span class="account-icon">${icons.orders}</span><h3>尚未繳款訂單</h3></div><div class="account-hero"><strong>${data.unpaidCount}</strong><span>單未繳</span></div><div class="account-mini-grid"><div><span>本月未繳</span><b>${data.monthUnpaidCount} 單</b></div><div><span>待出貨</span><b>${data.pendingCount} 單</b></div></div></section>
 <section class="partner-account-card account-visual account-bonus"><div class="account-visual-heading"><span class="account-icon">${icons.bonus}</span><h3>補貨獎金</h3></div><span class="account-month">${esc(data.month)}</span><div class="account-hero"><span>${!b.configured?'門檻未設定':next===null?'最高門檻已達標':'距下個獎金還差'}</span>${b.configured?`<strong>${money(next===null?0:b.remainingCents)}</strong>`:''}</div><div class="account-bonus-calculation"><div><span>原始商品叫貨額</span><b>${money(b.grossCents??b.amountCents)}</b></div><div class="account-bonus-returns"><span>退貨扣除額</span><b>− ${money(b.returnCents||0)}</b></div><div><span>扣除後累計</span><b>${money(b.amountCents)}</b></div></div>${next?`<progress value="${Math.max(0,Math.min(b.amountCents,next))}" max="${next}" aria-label="補貨獎金進度"></progress><div class="account-progress-labels"><span>扣除後 ${money(b.amountCents)}</span><span>目標 ${money(next)}</span></div>`:`<div class="account-progress-labels"><span>扣除後 ${money(b.amountCents)}</span></div>`}<div class="account-award"><span>${b.unpricedCount?'暫估獎金':'累計獎金'}</span><b>${money(b.awardCents+(b.attendance?.awardCents||0))}</b></div><div class="account-milestones">${tiers.map(t=>`<div class="${b.amountCents>=t.thresholdCents?'achieved':''}"><span class="milestone-dot" aria-hidden="true">${b.amountCents>=t.thresholdCents?'✓':'○'}</span><span>${money(t.thresholdCents)}<b>${b.mode==='cumulative'?'+ ':''}${money(t.rewardCents)}</b></span></div>`).join('')}</div><div class="account-attendance"><span>全勤獎金<small>${b.attendance?.workDays||0} / 22 天 · ${esc(b.attendance?.status||'待完成登記')}</small></span><b>${money(b.attendance?.awardCents||0)}</b></div>${b.unpricedCount?`<span class="account-due">${b.unpricedCount} 項時價待定</span>`:''}</section>
 <section class="partner-account-card account-visual account-electricity"><div class="account-visual-heading"><span class="account-icon">${icons.electricity}</span><h3>廠電費</h3></div><span class="account-month">${esc(data.month)}</span><div class="account-ring"><svg viewBox="0 0 120 120" role="img" aria-label="廠電費已繳 ${money(e.paidCents)}，尚需繳 ${money(e.remainingCents)}"><circle class="ring-track" cx="60" cy="60" r="50"/><circle class="ring-value" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="${paidRatio} 100"/></svg><div><span>${e.remainingCents?'尚需繳':'已繳清'}</span><strong>${money(e.remainingCents)}</strong></div></div><div class="account-mini-grid"><div><span>已繳廠電費</span><b>${money(e.paidCents)}</b></div><div><span>每月應繳</span><b>${money(e.targetCents)}</b></div></div>${e.overpaidCents?`<div class="account-award"><span>超繳</span><b>${money(e.overpaidCents)}</b></div>`:''}</section>${pillarPaymentMarkup(data)}`;
}

const acknowledgedReminders=new Set();
export function showPaymentReminder(data,{now=new Date(),storage=globalThis.localStorage,document=globalThis.document}={}){
 const date=new Date(now).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),day=Number(date.slice(8));
 if(day<25||data.month!==date.slice(0,7)||!(data.unpaidCount>0||data.electricity.remainingCents>0)||document.querySelector('.partner-payment-reminder'))return;
 let email='';try{email=JSON.parse(storage.getItem('fuyuan-partner-google-grant-v1')||'null')?.email||'';}catch{}
 const key='fuyuan-payment-reminder:'+email+':'+date;
 try{if(storage.getItem(key)==='acknowledged')return;}catch{}
 if(acknowledgedReminders.has(key))return;
 const dialog=document.createElement('dialog');dialog.className='partner-payment-reminder';dialog.setAttribute('aria-labelledby','paymentReminderTitle');
 const art=document.createElement('div');art.className='payment-reminder-art';art.textContent='💸';art.setAttribute('aria-hidden','true');
 const title=document.createElement('h2');title.id='paymentReminderTitle';title.textContent=`今天 ${day} 號啦～`;
 const message=document.createElement('p');message.textContent='叮咚！該繳錢囉～讓帳單乖乖歸零吧 ✨';
 const totals=document.createElement('div');totals.className='payment-reminder-totals';
 if(data.unpaidCount>0){const line=document.createElement('div');line.textContent=`未繳訂單　${data.unpaidCount} 單`;totals.append(line);}
 if(data.electricity.remainingCents>0){const line=document.createElement('div');line.textContent=`廠電費還差　${money(data.electricity.remainingCents)}`;totals.append(line);}
 const button=document.createElement('button');button.className='primary';button.textContent='我知道了';button.onclick=()=>{acknowledgedReminders.add(key);try{storage.setItem(key,'acknowledged');}catch{}dialog.close();};
 dialog.addEventListener('cancel',event=>event.preventDefault());dialog.addEventListener('close',()=>dialog.remove());dialog.append(art,title,message,totals,button);document.body.append(dialog);dialog.showModal();button.focus();
}
