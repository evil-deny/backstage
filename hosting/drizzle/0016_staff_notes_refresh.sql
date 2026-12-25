CREATE TABLE IF NOT EXISTS staff_admin_notes (
 email TEXT PRIMARY KEY NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_data_version (
 id TEXT PRIMARY KEY NOT NULL,
 version INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO admin_data_version(id,version) VALUES ('main',0);
CREATE TRIGGER IF NOT EXISTS admin_version_inventory_insert AFTER INSERT ON inventory BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_inventory_update AFTER UPDATE ON inventory BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_inventory_delete AFTER DELETE ON inventory BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_order_records_insert AFTER INSERT ON order_records BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_order_records_update AFTER UPDATE ON order_records BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_order_records_delete AFTER DELETE ON order_records BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_catalog_state_insert AFTER INSERT ON catalog_state BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_catalog_state_update AFTER UPDATE ON catalog_state BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_catalog_state_delete AFTER DELETE ON catalog_state BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_invoices_insert AFTER INSERT ON billing_invoices BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_invoices_update AFTER UPDATE ON billing_invoices BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_invoices_delete AFTER DELETE ON billing_invoices BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_claims_insert AFTER INSERT ON billing_claims BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_claims_update AFTER UPDATE ON billing_claims BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_claims_delete AFTER DELETE ON billing_claims BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_manual_returns_insert AFTER INSERT ON billing_manual_returns BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_manual_returns_update AFTER UPDATE ON billing_manual_returns BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_manual_returns_delete AFTER DELETE ON billing_manual_returns BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_people_insert AFTER INSERT ON billing_people BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_people_update AFTER UPDATE ON billing_people BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_billing_people_delete AFTER DELETE ON billing_people BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_pillar_records_insert AFTER INSERT ON pillar_records BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_pillar_records_update AFTER UPDATE ON pillar_records BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_pillar_records_delete AFTER DELETE ON pillar_records BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_bonus_settings_insert AFTER INSERT ON bonus_settings BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_bonus_settings_update AFTER UPDATE ON bonus_settings BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_bonus_settings_delete AFTER DELETE ON bonus_settings BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_bonus_attendance_insert AFTER INSERT ON bonus_attendance BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_bonus_attendance_update AFTER UPDATE ON bonus_attendance BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_bonus_attendance_delete AFTER DELETE ON bonus_attendance BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_finance_entries_insert AFTER INSERT ON finance_entries BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_finance_entries_update AFTER UPDATE ON finance_entries BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
CREATE TRIGGER IF NOT EXISTS admin_version_finance_entries_delete AFTER DELETE ON finance_entries BEGIN UPDATE admin_data_version SET version=version+1 WHERE id='main'; END;
