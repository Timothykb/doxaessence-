-- Every account, own or tracked. `platform` keeps the schema ready for TikTok, YouTube and LinkedIn.
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY, platform TEXT NOT NULL DEFAULT 'instagram', external_id TEXT,
  username TEXT NOT NULL, is_own INTEGER NOT NULL DEFAULT 0, name TEXT, bio TEXT, website TEXT,
  picture_url TEXT, account_type TEXT, notes TEXT, synced_at TEXT, sync_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (platform, username)
);
-- One row per day, never overwritten by a later day.
CREATE TABLE account_snapshots (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, day TEXT NOT NULL,
  followers INTEGER, following INTEGER, media_count INTEGER, source TEXT NOT NULL,
  PRIMARY KEY (account_id, day)
);
CREATE TABLE account_daily (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, day TEXT NOT NULL, metric TEXT NOT NULL,
  value REAL NOT NULL, source TEXT NOT NULL, synced_at TEXT NOT NULL,
  PRIMARY KEY (account_id, metric, day)
);
CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, keywords TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE content (
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  external_id TEXT, published_at TEXT NOT NULL, format TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '',
  hook TEXT, hook_type TEXT, topic TEXT, permalink TEXT, thumbnail_url TEXT, duration_sec REAL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL, label_source TEXT NOT NULL DEFAULT 'rule',
  source TEXT NOT NULL, metrics_synced_at TEXT, metrics_error TEXT,
  UNIQUE (account_id, external_id)
);
CREATE INDEX content_by_date ON content (account_id, published_at);
-- One row per post per day on which a number changed.
CREATE TABLE content_metrics (
  content_id INTEGER NOT NULL REFERENCES content(id) ON DELETE CASCADE, day TEXT NOT NULL,
  views INTEGER, reach INTEGER, likes INTEGER, comments INTEGER, shares INTEGER, saves INTEGER, interactions INTEGER,
  avg_watch_sec REAL, skip_rate REAL, follows INTEGER, profile_visits INTEGER, source TEXT NOT NULL,
  PRIMARY KEY (content_id, day)
);
CREATE TABLE audience (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, day TEXT NOT NULL,
  kind TEXT NOT NULL, dimension TEXT NOT NULL, key TEXT NOT NULL, value REAL NOT NULL,
  PRIMARY KEY (account_id, kind, dimension, day, key)
);
CREATE TABLE trends (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, platform TEXT, kind TEXT, description TEXT, example TEXT,
  source_url TEXT, source_title TEXT, discovered_on TEXT NOT NULL, last_seen_on TEXT NOT NULL, stage TEXT NOT NULL,
  popularity INTEGER, growth INTEGER, relevance INTEGER, interest INTEGER, competition INTEGER, longevity INTEGER,
  why TEXT, how_to_use TEXT, content_idea TEXT, origin TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE trend_history (trend_id INTEGER NOT NULL REFERENCES trends(id) ON DELETE CASCADE, day TEXT NOT NULL, stage TEXT, score REAL, PRIMARY KEY (trend_id, day));
CREATE TABLE planner (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'idea', platform TEXT NOT NULL DEFAULT 'instagram',
  format TEXT NOT NULL DEFAULT 'REEL', planned_at TEXT, category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  concept TEXT, audience TEXT, why TEXT, hook TEXT, script TEXT, shots TEXT, caption TEXT, hashtags TEXT, cta TEXT, difficulty TEXT,
  notes TEXT, review TEXT, origin TEXT NOT NULL DEFAULT 'manual', content_id INTEGER REFERENCES content(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), updated_at TEXT
);
CREATE TABLE experiments (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, variable TEXT NOT NULL, hypothesis TEXT, metric TEXT NOT NULL,
  label_a TEXT NOT NULL, label_b TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'running', conclusion TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), closed_at TEXT
);
CREATE TABLE experiment_items (
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE, content_id INTEGER NOT NULL REFERENCES content(id) ON DELETE CASCADE,
  variant TEXT NOT NULL CHECK (variant IN ('a','b')), PRIMARY KEY (experiment_id, content_id)
);
CREATE TABLE recommendations (
  id INTEGER PRIMARY KEY, dedupe_key TEXT NOT NULL, title TEXT NOT NULL, why TEXT NOT NULL, evidence TEXT NOT NULL, action TEXT NOT NULL,
  priority TEXT NOT NULL, impact TEXT NOT NULL, link TEXT, status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX recommendations_key ON recommendations (dedupe_key, created_at);
CREATE TABLE reports (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL, data TEXT NOT NULL,
  narrative TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), UNIQUE (kind, period_start)
);
CREATE TABLE analyses (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')));
CREATE INDEX analyses_subject ON analyses (kind, subject, id);
CREATE TABLE chat (id INTEGER PRIMARY KEY, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')));
CREATE TABLE connections (provider TEXT PRIMARY KEY, external_id TEXT, username TEXT, token_enc TEXT NOT NULL, expires_at TEXT, refreshed_at TEXT, status TEXT NOT NULL, error TEXT);
CREATE TABLE sync_runs (id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT, status TEXT NOT NULL, trigger TEXT, stage TEXT, calls INTEGER NOT NULL DEFAULT 0, notes TEXT, error TEXT);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE ai_usage (id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, model TEXT, input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL NOT NULL);
CREATE TABLE login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);

INSERT INTO accounts (username, is_own, name) VALUES ('timothy.boona', 1, 'Timothy Boons');
INSERT INTO categories (name, keywords) VALUES
 ('Faith and Christianity','god,jezus,jesus,geloof,faith,bijbel,bible,gebed,prayer,bidden,kerk,church,christen,christian,genade,grace,heilige geest,psalm,amen'),
 ('Entrepreneurship','ondernemer,ondernemen,entrepreneur,founder,startup,mijn merk,my brand,lancering,launch,eigen bedrijf'),
 ('Business','business,omzet,revenue,klanten,clients,marketing,verkoop,sales,strategie,strategy,investeren,geld,money'),
 ('Fashion','outfit,fashion,mode,kleding,style,stijl,fit check,sneakers,wearing,parfum,fragrance,geur'),
 ('Motivation','motivatie,motivation,discipline,geef niet op,never give up,mindset,hustle,doorzetten'),
 ('Personal development','groei,growth,lessen,lessons,geleerd,learned,gewoontes,habits,jezelf,yourself,healing'),
 ('Behind the scenes','behind the scenes,bts,achter de schermen,making of,proces,process'),
 ('Educational content','how to,hoe je,tips,tutorial,uitleg,stappen,steps,guide,leer'),
 ('Opinions','mening,opinion,unpopular,ik vind,i think,waarom ik,hot take,eerlijk'),
 ('Storytelling','verhaal,story,toen ik,when i was,op een dag,jaren geleden,years ago'),
 ('Personal life','familie,family,vriendin,vrienden,friends,verjaardag,birthday,mama,papa,thuis,home'),
 ('Lifestyle','travel,reizen,vakantie,gym,food,eten,koffie,coffee,weekend,routine'),
 ('Entertainment','pov,grappig,funny,humor,meme,challenge,dance'),
 ('Community','community,samen,together,bedankt,thank you,event,volgers,followers');
