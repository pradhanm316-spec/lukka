-- Luaak Control Center: Core Postgres Schema for Render + Supabase Backend

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.app_users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'User' CHECK (role IN ('Super Admin', 'Admin', 'User')),
  allowed_tabs jsonb NOT NULL DEFAULT '[]'::jsonb,
  allowed_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  pass_hash text NOT NULL DEFAULT '',
  pass_salt text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auth_otps (
  email text PRIMARY KEY,
  code_hash text NOT NULL,
  salt text NOT NULL,
  purpose text NOT NULL DEFAULT 'login',
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  bucket_key text PRIMARY KEY,
  fail_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS public.collection_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection text NOT NULL CHECK (
    collection IN (
      'Orders', 'Sales', 'Products', 'Returns', 'PurchaseOrders',
      'Payments', 'RateCards', 'BankDetails', 'PaymentAdvice', 'BankReco'
    )
  ),
  channel text NOT NULL DEFAULT '',
  batch_id text NOT NULL DEFAULT '',
  row_order integer NOT NULL DEFAULT 0,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_collection_items_coll_order
  ON public.collection_items (collection, row_order, id);

CREATE INDEX IF NOT EXISTS idx_collection_items_coll_channel
  ON public.collection_items (collection, channel);

CREATE INDEX IF NOT EXISTS idx_collection_items_coll_batch_order
  ON public.collection_items (collection, batch_id, row_order, id);

CREATE TABLE IF NOT EXISTS public.collection_staging (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection text NOT NULL,
  batch_id text NOT NULL,
  channel text NOT NULL DEFAULT '',
  row_order integer NOT NULL DEFAULT 0,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_collection_staging_batch
  ON public.collection_staging (collection, batch_id, row_order, id);

CREATE TABLE IF NOT EXISTS public.fk_review_queue (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_file text NOT NULL DEFAULT '',
  sheet_name text NOT NULL DEFAULT '',
  issue_type text NOT NULL DEFAULT '',
  detected_signature text NOT NULL DEFAULT '',
  sample_value text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING_REVIEW',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fk_review_queue_status
  ON public.fk_review_queue (status, created_at DESC);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_staging ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fk_review_queue ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_settings, public.app_users, public.auth_otps,
  public.auth_rate_limits, public.collection_items, public.collection_staging,
  public.fk_review_queue FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.app_settings, public.app_users, public.auth_otps,
  public.auth_rate_limits, public.collection_items, public.collection_staging,
  public.fk_review_queue TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

CREATE POLICY service_role_all_app_settings ON public.app_settings FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_role_all_app_users ON public.app_users FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_role_all_auth_otps ON public.auth_otps FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_role_all_auth_rate_limits ON public.auth_rate_limits FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_role_all_collection_items ON public.collection_items FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_role_all_collection_staging ON public.collection_staging FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_role_all_fk_review_queue ON public.fk_review_queue FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.get_collection_counts(p_batches jsonb DEFAULT '{}'::jsonb)
RETURNS TABLE(collection text, total bigint)
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT ci.collection, count(*)::bigint AS total
  FROM public.collection_items ci
  WHERE ci.batch_id = COALESCE(p_batches ->> ci.collection, '')
  GROUP BY ci.collection;
$$;

REVOKE ALL ON FUNCTION public.get_collection_counts(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_collection_counts(jsonb) TO service_role;
