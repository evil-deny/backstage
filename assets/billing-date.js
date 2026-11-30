export function billDateLabel(value){
 const raw=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw||'日期未提供';
 const date=new Date(raw+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==raw)return raw;
 return `${raw}（週${'日一二三四五六'[date.getUTCDay()]}）`;
}
