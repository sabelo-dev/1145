BEGIN;

CREATE OR REPLACE FUNCTION public.xixlv_explore_challenges(p_search text DEFAULT '', p_offset integer DEFAULT 0, p_filter text DEFAULT 'all')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); items jsonb; product_count bigint; category_count bigint;
  today date := (now() AT TIME ZONE 'Africa/Johannesburg')::date;
  daily_count bigint;
  spotlight jsonb;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to explore XIXLV' USING ERRCODE='42501'; END IF;
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid catalogue page' USING ERRCODE='22023'; END IF;
  IF p_filter IS NULL OR p_filter NOT IN ('all','remaining','collected','saved') THEN
    RAISE EXCEPTION 'Invalid catalogue filter' USING ERRCODE='22023';
  END IF;
  SELECT count(*), count(DISTINCT category), count(*) FILTER (
    WHERE discovered_at >= today::timestamp AT TIME ZONE 'Africa/Johannesburg'
      AND discovered_at < (today+1)::timestamp AT TIME ZONE 'Africa/Johannesburg'
  ) INTO product_count,category_count,daily_count FROM xixlv.discoveries WHERE user_id=actor;
  SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.name,page.id),'[]') INTO items FROM (
    SELECT p.id,p.name,p.slug,p.category,left(p.description,1600) AS description,
      (SELECT i.image_url FROM public.product_images i WHERE i.product_id=p.id ORDER BY i.position,i.id LIMIT 1) AS image_url,
      d.product_id IS NOT NULL AS discovered, w.product_id IS NOT NULL AS saved
    FROM xixlv.explore_catalogue p
    LEFT JOIN xixlv.discoveries d ON d.user_id=actor AND d.product_id=p.id
    LEFT JOIN public.wishlists w ON w.user_id=actor AND w.product_id=p.id
    WHERE (p.name ILIKE '%'||left(coalesce(p_search,''),100)||'%' OR p.category ILIKE '%'||left(coalesce(p_search,''),100)||'%')
      AND (p_filter='all' OR (p_filter='collected' AND d.product_id IS NOT NULL)
        OR (p_filter='remaining' AND d.product_id IS NULL) OR (p_filter='saved' AND w.product_id IS NOT NULL))
    ORDER BY p.name,p.id OFFSET p_offset LIMIT 19
  ) page;
  SELECT to_jsonb(pick) INTO spotlight FROM (
    SELECT p.id,p.name,p.slug,p.category,left(p.description,1600) AS description, photo.image_url,
      d.product_id IS NOT NULL AS discovered,
      EXISTS (SELECT 1 FROM public.wishlists w WHERE w.user_id=actor AND w.product_id=p.id) AS saved
    FROM xixlv.explore_catalogue p
    JOIN LATERAL (
      SELECT i.image_url FROM public.product_images i
      WHERE i.product_id=p.id AND nullif(btrim(i.image_url),'') IS NOT NULL
      ORDER BY i.position,i.id LIMIT 1
    ) photo ON true
    LEFT JOIN xixlv.discoveries d ON d.user_id=actor AND d.product_id=p.id
    ORDER BY (d.product_id IS NULL) DESC, md5(today::text||p.id::text),p.id LIMIT 1
  ) pick;
  RETURN jsonb_build_object('spotlight',spotlight,'products',items - 18,'has_more',jsonb_array_length(items)>18 AND p_offset+18<=10000,
    'discovery_count',product_count,'category_count',category_count,'xp',product_count*10,'daily_complete',daily_count > 0,
    'daily_reset_at',(today+1)::timestamp AT TIME ZONE 'Africa/Johannesburg',
    'has_undiscovered',EXISTS (
      SELECT 1 FROM xixlv.explore_catalogue p
      WHERE NOT EXISTS (SELECT 1 FROM xixlv.discoveries d WHERE d.user_id=actor AND d.product_id=p.id)
    ));
END;
$$;



COMMIT;
