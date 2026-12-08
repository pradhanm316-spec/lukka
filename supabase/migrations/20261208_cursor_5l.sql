-- 5L+ (500,000+ rows) Keyset Cursor Pagination & Bounds Support

CREATE INDEX IF NOT EXISTS idx_collection_items_coll_batch_id
  ON public.collection_items (collection, batch_id, id);

CREATE OR REPLACE FUNCTION public.get_collection_id_bounds(
  p_collection text,
  p_batch_id text DEFAULT ''
)
RETURNS TABLE(min_id bigint, max_id bigint, total bigint)
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT MIN(id), MAX(id), COUNT(*)::bigint
  FROM public.collection_items
  WHERE collection = p_collection
    AND batch_id = COALESCE(p_batch_id, '');
$$;

REVOKE ALL ON FUNCTION public.get_collection_id_bounds(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_collection_id_bounds(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_collection_cursor_page(
  p_collection text,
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
    FROM public.collection_items
    WHERE collection = p_collection
      AND batch_id = COALESCE(p_batch_id, '')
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

REVOKE ALL ON FUNCTION public.get_collection_cursor_page(text, text, bigint, bigint, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_collection_cursor_page(text, text, bigint, bigint, integer) TO service_role;
