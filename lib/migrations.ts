import { createHash } from "node:crypto";

/**
 * Database migrations, applied in order, each exactly once.
 *
 * RULES (see docs/migrations.md):
 * - Never edit or reorder a migration that has been deployed. Add a new one.
 * - Every migration must work with the PREVIOUS deployment's code too (Vercel
 *   keeps old instances and rollbacks alive). Add first, deploy, remove later.
 * - Keep them quick: they run inside a request on the first cold start after a
 *   deploy, with a lock timeout. No big backfills here.
 * - Previews must use the staging database (docs/staging.md). Until that is
 *   set up they share production, and a migration on a preview branch runs there.
 */

// Tables and columns the app needs. Every statement is safe to run again.
const BASELINE_SQL = `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT,
        plan TEXT NOT NULL DEFAULT 'free',
        stripe_customer_id TEXT,
        stripe_subscription_id TEXT,
        pdf_download_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      -- safe to run repeatedly: adds the billing columns to a users table
      -- created before this migration existed
      ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pdf_download_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_writing_assist_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS google_access_token TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS google_refresh_token TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS google_token_expiry TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_token TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_expiry TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_token TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_expiry TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS country_code TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pricing_tier TEXT;
      -- Paid Pro (one-time passes). pro_until is when the paid time runs out;
      -- NULL on a Pro plan means it was given by an admin (no end date).
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pro_until TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pro_plan TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pro_reminder_sent_for TIMESTAMPTZ;

      -- One row per Razorpay order. Marked paid once, so a payment that's
      -- confirmed by both the checkout and the webhook only adds time once.
      CREATE TABLE IF NOT EXISTS payments (
        order_id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        plan_id TEXT NOT NULL,
        months INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'created',
        payment_id TEXT UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        paid_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);

      -- Auto-renewing Pro plans (Razorpay Subscriptions).
      -- Each successful charge is also a row in payments (order_id "sub_<payment id>").
      CREATE TABLE IF NOT EXISTS pro_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        razorpay_plan_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'created',
        cancel_at_cycle_end BOOLEAN NOT NULL DEFAULT false,
        current_end TIMESTAMPTZ,
        reminder_sent_for TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_pro_subscriptions_user ON pro_subscriptions(user_id);
      -- Which Lettr plan it is: monthly, quarter or yearly.
      ALTER TABLE pro_subscriptions ADD COLUMN IF NOT EXISTS plan_id TEXT NOT NULL DEFAULT 'monthly';
      -- One Razorpay plan per price (e.g. USD_1900), made the first time someone picks it.
      CREATE TABLE IF NOT EXISTS razorpay_plans (
        key TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS support_messages (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        email TEXT NOT NULL,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS activity_log (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        detail TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_activity_log_user ON activity_log(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS rate_limit_events (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_rate_limit_lookup ON rate_limit_events(user_id, endpoint, created_at);

      CREATE TABLE IF NOT EXISTS admin_audit_log (
        id TEXT PRIMARY KEY,
        admin_user_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_user_id TEXT,
        detail TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created ON admin_audit_log(created_at DESC);

      CREATE TABLE IF NOT EXISTS reviews (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        rating INTEGER NOT NULL,
        content TEXT NOT NULL,
        sentiment TEXT,
        likes JSONB NOT NULL DEFAULT '[]',
        dislikes JSONB NOT NULL DEFAULT '[]',
        ai_reply TEXT,
        consent_to_feature BOOLEAN NOT NULL DEFAULT false,
        featured BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_reviews_created ON reviews(created_at DESC);
      ALTER TABLE reviews ADD COLUMN IF NOT EXISTS consent_to_feature BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE reviews ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false;

      CREATE TABLE IF NOT EXISTS resumes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT 'Untitled Resume',
        template TEXT NOT NULL DEFAULT 'classic',
        data JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS idx_resumes_user ON resumes(user_id);

      -- GST invoices. Kept after an account is deleted (tax records), so the
      -- buyer details are copied onto the invoice instead of joined.
      CREATE TABLE IF NOT EXISTS invoice_counters (
        financial_year TEXT PRIMARY KEY,
        last_serial INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        number TEXT NOT NULL UNIQUE,
        financial_year TEXT NOT NULL,
        serial INTEGER NOT NULL,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        buyer_name TEXT,
        buyer_email TEXT NOT NULL,
        buyer_gstin TEXT,
        buyer_state_code TEXT,
        buyer_country TEXT NOT NULL DEFAULT 'IN',
        description TEXT NOT NULL,
        sac TEXT NOT NULL,
        seller_gstin TEXT NOT NULL,
        currency TEXT NOT NULL,
        total INTEGER NOT NULL,
        taxable INTEGER NOT NULL,
        cgst INTEGER NOT NULL DEFAULT 0,
        sgst INTEGER NOT NULL DEFAULT 0,
        igst INTEGER NOT NULL DEFAULT 0,
        tax_type TEXT NOT NULL,
        payment_ref TEXT UNIQUE
      );
      CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_issued ON invoices(issued_at);

      -- One row per AI request: which feature, which model, how many tokens,
      -- and whether it was answered from the reuse cache or the batch API.
      -- Runs the monthly fair-use caps and the admin AI cost view. Rows stay
      -- (without the user) after an account is deleted, as anonymous totals.
      CREATE TABLE IF NOT EXISTS ai_usage_events (
        id BIGSERIAL PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        feature TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0,
        reused BOOLEAN NOT NULL DEFAULT false,
        batch BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_usage_user_feature ON ai_usage_events(user_id, feature, created_at);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage_events(created_at);

      -- Free plan: each AI feature once per person. One row per use, matched
      -- on the account, a one-way code of the (normalised) email and a random
      -- browser code, so a new account doesn't get a new allowance. Rows stay,
      -- without the user, after an account is deleted.
      CREATE TABLE IF NOT EXISTS free_uses (
        id BIGSERIAL PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        email_hash TEXT,
        device_id TEXT,
        feature TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_free_uses_user ON free_uses(user_id, feature);
      CREATE INDEX IF NOT EXISTS idx_free_uses_email ON free_uses(email_hash, feature);
      CREATE INDEX IF NOT EXISTS idx_free_uses_device ON free_uses(device_id, feature);

      -- Saved AI results, so asking again with the same resume and job post
      -- is instant and free. Per user, deleted with the account, 30 days max.
      CREATE TABLE IF NOT EXISTS ai_result_cache (
        key TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        feature TEXT NOT NULL,
        result JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_result_cache_created ON ai_result_cache(created_at);

      -- Job applications tracker (dashboard -> Applications).
      CREATE TABLE IF NOT EXISTS job_applications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        company TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT '',
        url TEXT,
        location TEXT,
        status TEXT NOT NULL DEFAULT 'saved',
        applied_on DATE,
        next_step TEXT,
        next_step_on DATE,
        notes TEXT,
        job_post TEXT,
        resume_id TEXT REFERENCES resumes(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_job_applications_user ON job_applications(user_id, updated_at DESC);

      -- Interview practice answers and the AI's feedback.
      CREATE TABLE IF NOT EXISTS interview_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        company TEXT,
        questions JSONB NOT NULL DEFAULT '[]',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_interview_sessions_user ON interview_sessions(user_id, updated_at DESC);

      -- AI learning loop: was each AI suggestion kept, edited or rejected?
      -- Text is only stored for users who opted in, with personal details removed.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_improvement_consent BOOLEAN NOT NULL DEFAULT false;
      -- Examples are now kept for everyone (personal details removed) unless
      -- the person asked support to stop; then this is true.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_improvement_opt_out BOOLEAN NOT NULL DEFAULT false;
      CREATE TABLE IF NOT EXISTS ai_feedback_events (
        id BIGSERIAL PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        feature TEXT NOT NULL,
        action TEXT NOT NULL,
        input_text TEXT,
        suggestion_text TEXT,
        final_text TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_feedback_created ON ai_feedback_events(created_at);

      -- Replies to 1-2 star reviews wait for a person to approve them.
      ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reply_held BOOLEAN NOT NULL DEFAULT false;

      -- Review analysis can run through the cheaper batch API.
      ALTER TABLE reviews ADD COLUMN IF NOT EXISTS analysis_status TEXT NOT NULL DEFAULT 'done';
      ALTER TABLE reviews ADD COLUMN IF NOT EXISTS analysis_batch_id TEXT;
      ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reply_emailed BOOLEAN NOT NULL DEFAULT false;
      CREATE INDEX IF NOT EXISTS idx_reviews_analysis ON reviews(analysis_status) WHERE analysis_status <> 'done';
`;

export type Migration = { id: string; sql: string };

export const MIGRATIONS: Migration[] = [
  // The schema as it was when migrations were introduced. Every statement is
  // safe to run again, so it is harmless on the live database; there it is
  // recorded as applied without running (see applySchema in db.ts).
  { id: "0001_baseline", sql: BASELINE_SQL },
  // Sign-in counter: a session carries the number it was issued with, and is
  // refused once the account's number moves on (password reset, account claim).
  { id: "0002_auth_epoch", sql: "ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_epoch integer NOT NULL DEFAULT 0;" },
  // Tailored versions: a version is a normal resume row that points at its original.
  // Deleting the original deletes its versions.
  {
    id: "0003_resume_versions",
    sql: `ALTER TABLE resumes ADD COLUMN IF NOT EXISTS parent_id TEXT REFERENCES resumes(id) ON DELETE CASCADE;
ALTER TABLE resumes ADD COLUMN IF NOT EXISTS version_name TEXT;
CREATE INDEX IF NOT EXISTS idx_resumes_parent ON resumes(parent_id);`,
  },
  // Interview practice: the country the person is interviewing in (IN, US, UK, EU, GULF), so the
  // questions and the answer feedback follow that country's norms. Empty means neutral.
  { id: "0004_interview_market", sql: "ALTER TABLE interview_sessions ADD COLUMN IF NOT EXISTS market TEXT;" },
  // Job feed (release 1). Only adds tables, so the previous deployment's code is unaffected.
  // The 'simple' text-search configuration is named because Postgres rejects a generated
  // column built from the default configuration. skill_tokens is filled in code, because the
  // text parser mangles skills such as C++, C#, .NET and Node.js.
  {
    id: "0005_jobs",
    sql: `CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_job_id TEXT NOT NULL,
  company_name TEXT NOT NULL,
  title TEXT NOT NULL,
  location_text TEXT,
  country_code TEXT,
  remote BOOLEAN NOT NULL DEFAULT false,
  salary_min INTEGER,
  salary_max INTEGER,
  currency TEXT,
  description_text TEXT,
  display TEXT NOT NULL DEFAULT 'excerpt' CHECK (display IN ('full', 'excerpt')),
  apply_url TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'removed', 'hidden')),
  dedupe_key TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  skill_tokens TEXT[] NOT NULL DEFAULT '{}',
  hidden_reason TEXT CHECK (hidden_reason IN ('scam', 'admin')),
  content_hash TEXT,
  search tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(company_name, '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(location_text, '')), 'C') ||
    setweight(to_tsvector('simple', coalesce(description_text, '')), 'D')
  ) STORED,
  UNIQUE (source, source_job_id)
);
CREATE INDEX IF NOT EXISTS idx_jobs_search ON jobs USING GIN (search);
CREATE INDEX IF NOT EXISTS idx_jobs_skill_tokens ON jobs USING GIN (skill_tokens);
CREATE INDEX IF NOT EXISTS idx_jobs_status_country_seen ON jobs (status, country_code, first_seen_at DESC);
-- No index on expires_at on purpose: it moves every day for every job, and an indexed column that changes
-- stops Postgres updating a row in place. Expiry runs a scan once per slice, which is cheap at this size.
CREATE INDEX IF NOT EXISTS idx_jobs_dedupe ON jobs (dedupe_key);

-- One row per ingestion run of one source; the admin source-health page reads the latest per source.
CREATE TABLE IF NOT EXISTS job_source_runs (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  fetched INTEGER NOT NULL DEFAULT 0,
  inserted INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_job_source_runs_source ON job_source_runs (source, started_at DESC);`,
  },
  // Release 1, members. Adds only nullable columns and an index, so the previous deployment's code is unaffected.
  // birth_date is empty for current members until they are asked. job_id and job_snapshot let a tracker row keep
  // the job's details after the job expires; the same job cannot be tracked twice by one member.
  {
    id: "0006_birth_date_and_job_link",
    sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date DATE;
ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS job_id TEXT REFERENCES jobs(id) ON DELETE SET NULL;
ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS job_snapshot JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS idx_job_applications_user_job ON job_applications (user_id, job_id) WHERE job_id IS NOT NULL;`,
  },
  // Release 1, matching. Three new tables, nothing changed in existing ones. Every user_id cascades, so deleting an
  // account removes these rows. job_matches.job_id cascades so the cleanup of old jobs can delete a job members were
  // matched to (the tracker keeps its own copy and sets its link to null instead).
  {
    id: "0007_matching",
    sql: `-- What a member is looking for, built from their resume. It never holds a skill the resume lacks.
-- removed_skills is why a skill the member removed is never suggested again.
CREATE TABLE IF NOT EXISTS search_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  target_titles TEXT[] NOT NULL DEFAULT '{}',
  skills TEXT[] NOT NULL DEFAULT '{}',
  removed_skills TEXT[] NOT NULL DEFAULT '{}',
  locations TEXT[] NOT NULL DEFAULT '{}',
  country_code TEXT,
  remote_ok BOOLEAN NOT NULL DEFAULT TRUE,
  source_resume_id TEXT REFERENCES resumes(id) ON DELETE SET NULL,
  learning_consent_at TIMESTAMPTZ,
  consent_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per member and job, so a dismissed job never returns and a job saved from search is never suggested.
CREATE TABLE IF NOT EXISTS job_matches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  score INTEGER NOT NULL DEFAULT 0,
  matched_terms JSONB NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'suggested',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  acted_at TIMESTAMPTZ,
  -- The India date the job was suggested on; empty for a row made by saving a job from search. It drives
  -- the daily limit and the 14 days a Suggested job stays visible.
  suggested_on DATE,
  CONSTRAINT job_matches_state_check CHECK (state IN ('suggested', 'dismissed', 'saved')),
  CONSTRAINT job_matches_user_job_key UNIQUE (user_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_job_matches_user_state ON job_matches (user_id, state, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_job_matches_job ON job_matches (job_id);
CREATE INDEX IF NOT EXISTS idx_job_matches_user_day ON job_matches (user_id, suggested_on);

-- A saved search that emails new jobs. Only the hash of the unsubscribe token is stored.
CREATE TABLE IF NOT EXISTS job_alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query JSONB NOT NULL,
  frequency TEXT NOT NULL DEFAULT 'daily',
  last_sent_at TIMESTAMPTZ,
  paused_at TIMESTAMPTZ,
  unsubscribe_token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT job_alerts_frequency_check CHECK (frequency IN ('daily', 'weekly')),
  CONSTRAINT job_alerts_token_key UNIQUE (unsubscribe_token_hash)
);
CREATE INDEX IF NOT EXISTS idx_job_alerts_user ON job_alerts (user_id);`,
  },
  {
    // Numbered 0008 because billing (planned as 0008) is built later, so billing becomes 0009. Nothing here has left the dev machine.
    id: "0008_member_profiles",
    sql: `
-- One row per member who has a profile page. Contact details are never stored here, so they cannot leak.
-- The address (slug) is random, never made from the name. A profile without a resume is hidden.
CREATE TABLE IF NOT EXISTS member_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  resume_id TEXT REFERENCES resumes(id) ON DELETE SET NULL,
  slug TEXT NOT NULL,
  headline TEXT NOT NULL DEFAULT '',
  show_city BOOLEAN NOT NULL DEFAULT FALSE,
  show_links BOOLEAN NOT NULL DEFAULT FALSE,
  -- The member's own hide switch.
  hidden_at TIMESTAMPTZ,
  -- Shown to other members only from this time. Empty means not scheduled, so not shown: a profile made for a
  -- current member stays empty until their notice email goes out, then becomes that day + 14 days.
  visible_from TIMESTAMPTZ,
  -- When the notice email about this profile was sent (current members only).
  notice_sent_at TIMESTAMPTZ,
  -- Taken down by an admin after a report.
  disabled_at TIMESTAMPTZ,
  disabled_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_member_profiles_slug ON member_profiles (slug);

-- Reports about a profile, handled in /admin/profiles. Kept when the profile goes, as a record of what was reported.
CREATE TABLE IF NOT EXISTS member_profile_reports (
  id TEXT PRIMARY KEY,
  profile_user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  reporter_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled_at TIMESTAMPTZ,
  handled_by TEXT,
  CONSTRAINT member_profile_reports_reason_check CHECK (reason IN ('not_me', 'private_info', 'harassment', 'spam', 'other')),
  CONSTRAINT member_profile_reports_status_check CHECK (status IN ('open', 'actioned', 'dismissed'))
);
CREATE INDEX IF NOT EXISTS idx_member_profile_reports_status ON member_profile_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_member_profile_reports_profile ON member_profile_reports (profile_user_id);`,
  },
  {
    // Billing: failed renewals, events that arrive out of order, and refunds (task 21). Nothing here has left the dev machine.
    id: "0009_billing",
    sql: `
-- When the newest status event (activated, pending, halted, cancelled, charged...) was sent by Razorpay. A status event
-- older than this is ignored, so a late "halted" cannot undo a retry that worked.
ALTER TABLE pro_subscriptions ADD COLUMN IF NOT EXISTS last_event_at TIMESTAMPTZ;

-- Where a refund that Razorpay reports is recorded. Refunds themselves are made by hand in the Razorpay dashboard.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_id TEXT;

-- One row per payment event the handler has acted on. The row is written first and the work (an email, a refund
-- record) happens only if the insert succeeded, so a repeated delivery never does it twice.
-- event_id names the thing acted on, e.g. "renewal-failed:<payment id>" or "refund:<refund id>".
CREATE TABLE IF NOT EXISTS billing_events (
  event_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payment_id TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_billing_events_payment ON billing_events (payment_id);`,
  },
  {
    // Delete all my job data (task 18). Nothing here has left the dev machine.
    id: "0010_job_data_choices",
    sql: `
-- Set when the member deletes all their job data. Suggested jobs stay off while this is set, so the tracker page does
-- not rebuild the search profile from the resume behind their back. The member clears it by turning Suggested back on.
ALTER TABLE users ADD COLUMN IF NOT EXISTS suggested_off_at TIMESTAMPTZ;
-- Set at the same moment and never cleared: the one-time profile notice (backfill) skips this member, so a profile page
-- is not made for someone who deleted their job data.
ALTER TABLE users ADD COLUMN IF NOT EXISTS job_data_deleted_at TIMESTAMPTZ;`,
  },
  {
    // Job pages (core jobs design): how a job is worked and how much experience it asks for. Nullable columns only, so the
    // previous deployment's code is unaffected. They are filled from the job text when a job is next ingested.
    id: "0011_job_mode_experience",
    sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS work_mode TEXT CHECK (work_mode IN ('remote', 'hybrid', 'onsite'));
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS experience_level TEXT CHECK (experience_level IN ('internship', 'fresher', '1-3', '3-5', '5+'));`,
  },
  {
    // Job alerts go out at 10:30 in the member's own time zone. Empty means India time (the existing schedule).
    id: "0012_member_time_zone",
    sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS time_zone TEXT;`,
  },
  {
    // Settings page (member design): optional phone, a work email that can be verified, and a switch that stops all alert emails.
    // Nullable columns only, so the previous deployment's code is unaffected. One verified work address belongs to one account.
    id: "0013_member_settings",
    sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_email_normalised TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_email_token_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_email_token_expiry TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS alerts_off_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS alerts_on_since TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_work_email_verified ON users (work_email_normalised) WHERE work_email_verified_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_work_email_token ON users (work_email_token_hash) WHERE work_email_token_hash IS NOT NULL;`,
  },
  {
    // Own-content profile (member design): what a member writes for their profile page, and two switches for showing their phone and
    // email. `content` stays NULL until the member first saves or imports, and while it is NULL the page is drawn from the chosen resume
    // exactly as before, so nobody's page changes by surprise. The switches are off for every existing and new profile.
    id: "0014_member_profile_content",
    sql: `ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS content JSONB;
-- Counts saves of the content, so an editor left open in an old tab cannot overwrite newer text without being told.
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS content_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS show_phone BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS show_email BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE member_profiles DROP CONSTRAINT IF EXISTS member_profiles_content_size;
ALTER TABLE member_profiles ADD CONSTRAINT member_profiles_content_size CHECK (content IS NULL OR pg_column_size(content) <= 98304);`,
  },
  {
    // A contact email of its own for the profile, so the email switch never has to show the address the member signs in with.
    // Optional; the switch shows this address and nothing else. Not confirmed by email: it is the member's own choice of what to publish.
    id: "0015_member_profile_contact_email",
    sql: `ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS contact_email TEXT;
ALTER TABLE member_profiles DROP CONSTRAINT IF EXISTS member_profiles_contact_email_len;
ALTER TABLE member_profiles ADD CONSTRAINT member_profiles_contact_email_len CHECK (contact_email IS NULL OR char_length(contact_email) <= 254);
-- A switch that was on before this column existed was agreed for the sign-in email, which is no longer ever shown. Turn those off, so the
-- first contact email a member adds is never published on the strength of that old yes. Runs once, when the column is first added.
UPDATE member_profiles SET show_email = FALSE WHERE show_email AND contact_email IS NULL;`,
  },
  {
    // Phone and USA filters (new pages 1): whether a job is full-time, part-time, contract or an internship. A nullable column only, so
    // the previous deployment's code is unaffected. It is filled from the job text when a job is next ingested, and stays empty where
    // the text does not say. The check is NOT VALID: every row is empty, so there is nothing to check, and it does not scan the table.
    id: "0016_job_type",
    sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS job_type TEXT;
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_job_type_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_job_type_check CHECK (job_type IS NULL OR job_type IN ('full-time', 'part-time', 'contract', 'internship')) NOT VALID;`,
  },
  {
    // Report a job (new pages 2): a member says why a job looks wrong. One row per member and job. The member link is cleared, not the
    // report, when an account is deleted, so a report keeps counting without pointing at anyone. A new table only, so the previous
    // deployment's code is unaffected.
    id: "0017_job_reports",
    sql: `CREATE TABLE IF NOT EXISTS job_reports (
  id BIGSERIAL PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('fee', 'messaging', 'fake', 'closed', 'other')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT job_reports_job_user_key UNIQUE (job_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_job_reports_job ON job_reports (job_id);`,
  },
  {
    // Scam warning (new pages 2, screen 9): set by an admin on a job that members reported, and shown as a banner on that job's page.
    // A nullable column only, so the previous deployment's code is unaffected.
    id: "0018_job_scam_warning",
    sql: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS scam_warning_at TIMESTAMPTZ;`,
  },
];

export function checksum(sql: string): string {
  return createHash("sha256").update(sql).digest("hex");
}
