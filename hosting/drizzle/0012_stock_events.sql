CREATE TABLE IF NOT EXISTS stock_events (
 id TEXT PRIMARY KEY NOT NULL,
 request_id TEXT NOT NULL UNIQUE,
 product_id TEXT NOT NULL,
 created_at TEXT NOT NULL,
 kind TEXT NOT NULL,
 body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS stock_events_product_date ON stock_events(product_id,created_at);

CREATE INDEX IF NOT EXISTS pending_order_stock ON order_records(json_extract(body,'$.status')) WHERE json_extract(body,'$.deletedAt') IS NULL;

CREATE INDEX IF NOT EXISTS stock_events_date ON stock_events(created_at);
