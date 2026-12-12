-- Run this once in your Supabase SQL Editor

CREATE TABLE IF NOT EXISTS sessions (
  id           UUID         DEFAULT gen_random_uuid() PRIMARY KEY,
  session_date TEXT         UNIQUE NOT NULL,
  state        JSONB        NOT NULL DEFAULT '{}',
  updated_at   TIMESTAMPTZ  DEFAULT NOW()
);

-- Sessions are kept forever: power (Elo, src/ratings.ts) is replayed from every
-- scored match, so deleting old sessions would reset everyone's rating.
-- The old 14-day sweep, if it is still scheduled, is removed with:
--   SELECT cron.unschedule('delete-old-sessions');

-- Public access (no auth per PRD design intent)
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public read"   ON sessions FOR SELECT USING (true);
CREATE POLICY "public insert" ON sessions FOR INSERT WITH CHECK (true);
CREATE POLICY "public update" ON sessions FOR UPDATE USING (true);

-- Enable Realtime so postgres_changes events are sent to WebSocket subscribers
ALTER PUBLICATION supabase_realtime ADD TABLE sessions;


-- ── Internal tournament (/internal-match) ────────────────────────────────────
-- Separate table from `sessions` on purpose: the roster must outlive the
-- 14-day pg_cron sweep above, and a non-date key would break that job's
-- session_date::date cast.
CREATE TABLE IF NOT EXISTS tournaments (
  id         TEXT         PRIMARY KEY,
  state      JSONB        NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ  DEFAULT NOW()
);

ALTER TABLE tournaments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public read"   ON tournaments FOR SELECT USING (true);
CREATE POLICY "public insert" ON tournaments FOR INSERT WITH CHECK (true);
CREATE POLICY "public update" ON tournaments FOR UPDATE USING (true);

-- Realtime for the roster, so an edit on /internal/player shows up on every
-- other open device immediately instead of on the next 60s poll.
-- Run this once in the SQL Editor; the table itself already exists.
ALTER PUBLICATION supabase_realtime ADD TABLE tournaments;


-- ── Player photos (/internal/player → rankings) ─────────────────────────────
-- Public bucket so the landing page can show photos; only signed-in admins write.
-- ponytail: old photos are not deleted on replace; clean the bucket by hand if it grows.
INSERT INTO storage.buckets (id, name, public) VALUES ('players', 'players', true)
  ON CONFLICT (id) DO NOTHING;

CREATE POLICY "players photo upload" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'players');


-- ── Achievements blog (/blog, /admin) ────────────────────────────────────────
-- Run this section once. Writers are checked against app_metadata, never
-- user_metadata: sign-up is open and any account can rewrite its own
-- user_metadata, while app_metadata is only settable from SQL / service role.
CREATE TABLE IF NOT EXISTS posts (
  id          UUID         DEFAULT gen_random_uuid() PRIMARY KEY,
  slug        TEXT         UNIQUE NOT NULL,
  title       TEXT         NOT NULL,
  summary     TEXT,
  cover_url   TEXT,
  event_date  DATE,
  content     JSONB,        -- BlockNote document, for editing
  html        TEXT,         -- rendered on save; what the public page shows
  published   BOOLEAN      NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ  DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  DEFAULT NOW()
);

ALTER TABLE posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read published or admin" ON posts FOR SELECT
  USING (published OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
CREATE POLICY "admin insert" ON posts FOR INSERT
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
CREATE POLICY "admin update" ON posts FOR UPDATE
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
CREATE POLICY "admin delete" ON posts FOR DELETE
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- ponytail: replaced or removed images are not deleted; clean the bucket by hand if it grows.
INSERT INTO storage.buckets (id, name, public) VALUES ('blog', 'blog', true)
  ON CONFLICT (id) DO NOTHING;

CREATE POLICY "blog image upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'blog' AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- Grant blog admin. Name the accounts by email on purpose — never copy
-- user_metadata.role, which anyone can set on themselves. The admin must sign
-- out and back in afterwards to get a token that carries the role.
--   UPDATE auth.users
--     SET raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'
--     WHERE email IN ('ADMIN_EMAIL_HERE');
