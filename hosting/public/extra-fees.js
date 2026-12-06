export const EXTRA_FEES=[{id:'fee-rent',key:'rent',name:'租金位子'},{id:'fee-rent-2',key:'rent2',name:'租金位子（二）'},{id:'fee-electricity',key:'electricity',name:'廠電費'},{id:'fee-pillar',key:'pillar',name:'柱錢'}];
const SUPPORTED_FEES=EXTRA_FEES;
export const RENT_LOCATIONS=['景美','竹北','木柵','內壢','湖口','龍潭','泰山','鳳凰','樹林','南京','竹南','鶯歌','溪州'];
export const isExtraFee=item=>SUPPORTED_FEES.some(f=>f.id===item.id);
const invalid=()=>{throw Object.assign(Error('額外費用請輸入 0 至 100000000 元的整數金額，每項固定一筆'),{status:400});};
export function extraFeeItems(amounts){
 return EXTRA_FEES.flatMap(f=>{const raw=amounts[f.key];if(raw===''||raw===undefined)return [];const price=Number(raw);if(!Number.isSafeInteger(price)||price<0||price>100000000)invalid();return price?[{id:f.id,name:f.name,price,qty:1,unit:'筆',category:'額外費用',custom:true,fee:true,...(!f.key.startsWith('rent')?{}:{rental:{name:amounts[f.key+'Name']||'',date:amounts[f.key+'Date']||''}})}]:[];});
}
export function validateExtraFee(item){
 const f=SUPPORTED_FEES.find(f=>f.id===item.id);if(!f)return null;
 if((item.name!==f.name&&!(f.key==='electricity'&&item.name==='電費'))||item.qty!==1||item.unit!=='筆'||!Number.isSafeInteger(item.price)||item.price<=0||item.price>100000000)invalid();
 return f;
}

export function requireRentAmount(value){
 if(value===undefined||value===null||String(value).trim()==='')throw Object.assign(Error('請先輸入租金位子，沒有費用請填 0。'),{status:400});
 const amount=Number(value);if(!Number.isSafeInteger(amount)||amount<0||amount>100000000)invalid();return amount;
}

export function requireRentalDetails(amount,details,prefix='rent'){
 if(requireRentAmount(amount)===0)return null;
 const name=typeof details?.name==='string'?details.name.trim():'';
 if(!name||name.length>60)throw Object.assign(Error('請選擇租金位子名稱。'),{status:400,field:prefix+'Name'});
 const date=typeof details?.date==='string'?details.date:'';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Object.assign(Error('請選擇有效的租用日期。'),{status:400,field:prefix+'Date'});
 return {name,date};
}
export function rentalItemName(item){const fee=EXTRA_FEES.find(f=>f.id===item.id);if(fee?.key==='electricity')return fee.name;return fee&&item.name===fee.name&&item.rental?.name&&item.rental?.date?`${fee.name}（${item.rental.name} · ${item.rental.date}）`:item.name;}

export const defaultRentalDate=(now=new Date())=>new Date(new Date(now).getTime()+86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});

export const optionalRentAmount=value=>value===undefined||value===null||String(value).trim()===''?0:requireRentAmount(value);
