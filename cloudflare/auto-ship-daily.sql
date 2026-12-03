-- One-time, idempotent status repair for existing daily-supply-only staff orders.
-- Their stock was already deducted when ordered: do not change inventory again.
UPDATE order_records AS o
SET body=json_set(o.body,
 '$.status','shipped',
 '$.shippedAt',strftime('%Y-%m-%dT%H:%M:%fZ','now'),
 '$.shortagePolicy','backorder',
 '$.pickSelectionVersion',1,
 '$.items',json((SELECT json_group_array(json_set(j.value,'$.picked',json('true'),'$.pickQty',json_extract(j.value,'$.qty'),'$.shippedQty',json_extract(j.value,'$.qty'))) FROM json_each(o.body,'$.items') j))),
 revision=revision+1
WHERE json_extract(o.body,'$.channel')='order'
 AND json_extract(o.body,'$.status') IN ('new','picking')
 AND json_extract(o.body,'$.deletedAt') IS NULL
 AND json_extract(o.body,'$.archivedAt') IS NULL
 AND EXISTS(SELECT 1 FROM json_each(o.body,'$.items') j WHERE json_extract(j.value,'$.category')='每日叫貨' AND COALESCE(json_extract(j.value,'$.custom'),0)=0)
 AND NOT EXISTS(SELECT 1 FROM json_each(o.body,'$.items') j WHERE NOT (
  (COALESCE(json_extract(j.value,'$.category'),'')='每日叫貨' AND COALESCE(json_extract(j.value,'$.custom'),0)=0)
  OR (json_extract(j.value,'$.id') IN ('fee-rent','fee-rent-2','fee-electricity') AND json_extract(j.value,'$.custom')=1)
 ));
