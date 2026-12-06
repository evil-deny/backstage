CREATE TABLE IF NOT EXISTS pillar_records(id TEXT PRIMARY KEY NOT NULL,body TEXT NOT NULL,deleted_at TEXT,revision INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS finance_entries(id TEXT PRIMARY KEY NOT NULL,body TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1);
INSERT OR IGNORE INTO pillar_records(id,body)
 SELECT 'order:'||o.id,json_object('id','order:'||o.id,'person',json_object('name',json_extract(o.body,'$.name'),'phone',COALESCE(json_extract(o.body,'$.phone'),'')),'orderedBy',json_extract(o.body,'$.orderedBy'),'date',substr(datetime(json_extract(o.body,'$.createdAt'),'+8 hours'),1,10),'amountCents',CAST(round(json_extract(i.value,'$.price')*json_extract(i.value,'$.qty')*100) AS INTEGER),'orderId',o.id,'paid',0)
 FROM order_records o,json_each(o.body,'$.items') i WHERE json_extract(i.value,'$.id')='fee-pillar' OR json_extract(i.value,'$.name')='柱錢';
INSERT INTO pillar_records(id,body)
 SELECT COALESCE('order:'||json_extract(i.value,'$.orderId'),'bill:'||b.id),json_object('id',COALESCE('order:'||json_extract(i.value,'$.orderId'),'bill:'||b.id),'person',json(json_extract(b.body,'$.person')),'date',json_extract(b.body,'$.date'),'amountCents',sum(json_extract(i.value,'$.grossCents')),'orderId',json_extract(i.value,'$.orderId'),'paid',CASE WHEN json_extract(b.body,'$.paidAt') IS NOT NULL THEN 1 ELSE 0 END,'paidAt',json_extract(b.body,'$.paidAt'),'billId',b.id)
 FROM billing_invoices b,json_each(b.body,'$.lines') i WHERE json_extract(i.value,'$.id')='fee-pillar' OR json_extract(i.value,'$.name')='柱錢' GROUP BY b.id,json_extract(i.value,'$.orderId') ON CONFLICT(id) DO UPDATE SET body=excluded.body;

CREATE INDEX IF NOT EXISTS finance_entries_date ON finance_entries(json_extract(body,'$.date'));
