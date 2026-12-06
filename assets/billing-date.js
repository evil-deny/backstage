export function billDateLabel(value){
 const raw=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw||'日期未提供';
 const date=new Date(raw+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==raw)return raw;
 return `${raw}（週${'日一二三四五六'[date.getUTCDay()]}）`;
}

export function orderDateTimeLabel(value){
 if(!value)return '下單時間未提供';
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return '下單時間未提供';
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
 const weekday={Sun:'日',Mon:'一',Tue:'二',Wed:'三',Thu:'四',Fri:'五',Sat:'六'}[parts.weekday];
 return `${parts.year}/${parts.month}/${parts.day}（${weekday}）${parts.hour}:${parts.minute}`;
}
