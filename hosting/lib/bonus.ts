import {defaultBonusSettings,normalizeBonusSettings} from '../public/bonus-model.js';
const fail=(status:number,message:string):never=>{throw Object.assign(Error(message),{status});};
export async function bonusSettings(db:D1Database,method:string,body:any){
 const row=await db.prepare("SELECT body,revision FROM bonus_settings WHERE id='main'").first<any>();
 if(method==='GET')return {settings:row?JSON.parse(row.body):defaultBonusSettings(),revision:row?.revision??0,attendance:(await db.prepare('SELECT body,revision FROM bonus_attendance').all<any>()).results.map(r=>({...JSON.parse(r.body),revision:r.revision}))};
 if(method!=='PATCH')fail(405,'不支援的獎金規則操作');
 if(!Number.isSafeInteger(body.revision)||body.revision<0)fail(400,'請提供有效規則版本');
 const settings=normalizeBonusSettings(body.settings),guard=crypto.randomUUID();
 try{await db.batch([
  db.prepare("INSERT OR IGNORE INTO bonus_settings(id,body,revision) VALUES('main',?,0)").bind(JSON.stringify(defaultBonusSettings())),
  db.prepare("UPDATE bonus_settings SET body=?,revision=revision+1 WHERE id='main' AND revision=?").bind(JSON.stringify(settings),body.revision),
  db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard),
  db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(guard)
 ]);}catch{fail(409,'獎金規則已在其他視窗更新，請重新整理再儲存');}
 return {settings,revision:body.revision+1};
}

export async function saveAttendance(db:D1Database,body:any){
 const person={name:String(body.person?.name??'').trim(),phone:String(body.person?.phone??'').replace(/[\s-]/g,'')};
 if(!person.name||person.name.length>60||person.phone.length>40||!Number.isSafeInteger(body.revision)||body.revision<0||!body.days||typeof body.days!=='object'||Array.isArray(body.days))fail(400,'出攤紀錄格式錯誤');
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 const entries=Object.entries(body.days);if(!entries.length||entries.length>42)fail(400,'一次請登記 1 至 42 天');
 for(const [date,status]of entries){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||(date>today&&status!==null)||!['work','rest',null].includes(status as any))fail(400,'出攤日期或狀態錯誤');}
 const id=JSON.stringify([person.name,person.phone]),row=await db.prepare('SELECT body,revision FROM bonus_attendance WHERE id=?').bind(id).first<any>();
 if((row?.revision??0)!==body.revision)fail(409,'出攤紀錄已更新，請重新載入後再儲存');
 const days=row?JSON.parse(row.body).days:{};for(const [date,status]of entries){if(status===null)delete days[date];else days[date]=status;}
 const record={key:id,person,days},guard=crypto.randomUUID();
 try{await db.batch([
 db.prepare('INSERT OR IGNORE INTO bonus_attendance(id,body,revision) VALUES(?,?,0)').bind(id,JSON.stringify({key:id,person,days:{}})),
 db.prepare('UPDATE bonus_attendance SET body=?,revision=revision+1 WHERE id=? AND revision=?').bind(JSON.stringify(record),id,body.revision),
 db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,changes())').bind(guard),db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(guard)
 ]);}catch{fail(409,'出攤紀錄已更新，請重新載入後再儲存');}
 return {...record,revision:body.revision+1};
}
