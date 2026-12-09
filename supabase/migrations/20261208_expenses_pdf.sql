-- Expenses table (PDF Invoice / Credit Note / Debit Note + Channel Expenses)

CREATE TABLE IF NOT EXISTS public.expenses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  channel text NOT NULL DEFAULT '',
  batch_id text NOT NULL DEFAULT '',
  row_order integer NOT NULL DEFAULT 0,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_batch_order
  ON public.expenses (batch_id, row_order, id);

CREATE INDEX IF NOT EXISTS idx_expenses_batch_id
  ON public.expenses (batch_id, id);

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.expenses FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.expenses TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

CREATE POLICY service_role_all_expenses ON public.expenses FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.get_collection_counts(p_batches jsonb DEFAULT '{}'::jsonb)
RETURNS TABLE(collection text, total bigint)
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT ci.collection, count(*)::bigint AS total
  FROM public.collection_items ci
  WHERE ci.batch_id = COALESCE(p_batches ->> ci.collection, '')
  GROUP BY ci.collection
  UNION ALL
  SELECT 'Expenses'::text AS collection, count(*)::bigint AS total
  FROM public.expenses ex
  WHERE ex.batch_id = COALESCE(p_batches ->> 'Expenses', '');
$$;

REVOKE ALL ON FUNCTION public.get_collection_counts(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_collection_counts(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.get_expenses_id_bounds(p_batch_id text DEFAULT '')
RETURNS TABLE(min_id bigint, max_id bigint, total bigint)
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT MIN(id), MAX(id), COUNT(*)::bigint
  FROM public.expenses
  WHERE batch_id = COALESCE(p_batch_id, '');
$$;

REVOKE ALL ON FUNCTION public.get_expenses_id_bounds(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_expenses_id_bounds(text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_expenses_cursor_page(
  p_batch_id text DEFAULT '',
  p_after_id bigint DEFAULT 0,
  p_max_id bigint DEFAULT NULL,
  p_limit integer DEFAULT 5000
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH page AS (
    SELECT id, data
    FROM public.expenses
    WHERE batch_id = COALESCE(p_batch_id, '')
      AND id > COALESCE(p_after_id, 0)
      AND (p_max_id IS NULL OR id <= p_max_id)
    ORDER BY id ASC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 5000), 1), 10000)
  )
  SELECT jsonb_build_object(
    'items', COALESCE(jsonb_agg(data ORDER BY id ASC), '[]'::jsonb),
    'last_id', COALESCE(MAX(id), COALESCE(p_after_id, 0)),
    'count', COUNT(*)
  )
  FROM page;
$$;

REVOKE ALL ON FUNCTION public.get_expenses_cursor_page(text, bigint, bigint, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_expenses_cursor_page(text, bigint, bigint, integer) TO service_role;
