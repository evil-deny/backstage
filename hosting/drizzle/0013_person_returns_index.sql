CREATE INDEX IF NOT EXISTS billing_returns_owner_source ON billing_manual_returns(json_extract(body,'$.orderedBy'),json_extract(body,'$.source'));
