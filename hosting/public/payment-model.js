export const collectedCents=b=>Number.isSafeInteger(b.collectedCents)?b.collectedCents:b.paidAt?(b.payableCents||0):0;
export const outstandingCents=b=>Math.max(0,(b.payableCents||0)-collectedCents(b));
export const paidPortionCents=(b,amount)=>b.paidAt?amount:Math.round(amount*Math.max(0,Math.min(1,(b.payableCents||0)>0?collectedCents(b)/b.payableCents:0)));
