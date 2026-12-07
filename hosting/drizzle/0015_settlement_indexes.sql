CREATE INDEX IF NOT EXISTS order_records_owner ON order_records(json_extract(body,'$.orderedBy'));
CREATE INDEX IF NOT EXISTS order_records_person_name ON order_records(trim(json_extract(body,'$.name')));
CREATE INDEX IF NOT EXISTS billing_invoices_person_name ON billing_invoices(trim(json_extract(body,'$.person.name')));
CREATE INDEX IF NOT EXISTS billing_returns_person_name ON billing_manual_returns(trim(json_extract(body,'$.person.name')));
