CREATE TABLE IF NOT EXISTS bonus_settings (
 id TEXT PRIMARY KEY NOT NULL,
 body TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bonus_attendance (
 id TEXT PRIMARY KEY NOT NULL,
 body TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO bonus_settings(id,body,revision) VALUES('main','{"period":"month","mode":"cumulative","includeFees":false,"tiers":[{"thresholdCents":18000000,"rewardCents":200000},{"thresholdCents":30000000,"rewardCents":200000},{"thresholdCents":40000000,"rewardCents":400000},{"thresholdCents":50000000,"rewardCents":500000}]}',0);
