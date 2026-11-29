BEGIN;

REVOKE EXECUTE ON FUNCTION public.xixlv_preview_return(bigint,integer,integer,text,date),
  public.xixlv_demo_portfolio(), public.xixlv_demo_reserve(uuid,integer,bigint),
  public.xixlv_demo_confirm(uuid,text), public.xixlv_demo_repay(uuid,uuid,bigint)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE xixlv.discoveries (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  category text,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,product_id)
);
ALTER TABLE xixlv.discoveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON xixlv.discoveries FROM PUBLIC, anon, authenticated, service_role;

-- Use the public storefront status rules. Keep the internal financing tag and
-- snapshots out of the player catalogue.
CREATE VIEW xixlv.explore_catalogue AS
SELECT p.id,p.name,p.slug, p.description, nullif(btrim(p.category),'') AS category
FROM public.products p JOIN public.stores s ON s.id=p.store_id
WHERE s.slug='xixlv' AND p.status IN ('approved','active');
REVOKE ALL ON xixlv.explore_catalogue FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.xixlv_discover_product(p_product uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE product xixlv.explore_catalogue;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to collect discoveries' USING ERRCODE='42501'; END IF;
  SELECT * INTO product FROM xixlv.explore_catalogue WHERE id=p_product;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product is unavailable' USING ERRCODE='22023'; END IF;
  INSERT INTO xixlv.discoveries(user_id,product_id,category)
    VALUES(auth.uid(),product.id,lower(product.category)) ON CONFLICT (user_id,product_id) DO NOTHING;
END;
$$;

CREATE FUNCTION public.xixlv_explore(p_search text DEFAULT '', p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); items jsonb; product_count bigint; category_count bigint;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to explore XIXLV' USING ERRCODE='42501'; END IF;
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid catalogue page' USING ERRCODE='22023'; END IF;
  SELECT count(*),count(DISTINCT category) INTO product_count,category_count FROM xixlv.discoveries WHERE user_id=actor;
  SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.name,page.id),'[]') INTO items FROM (
    SELECT p.id,p.name,p.slug,p.category,left(p.description,1600) AS description,
      (SELECT i.image_url FROM public.product_images i WHERE i.product_id=p.id ORDER BY i.position,i.id LIMIT 1) AS image_url,
      EXISTS (SELECT 1 FROM xixlv.discoveries d WHERE d.user_id=actor AND d.product_id=p.id) AS discovered
    FROM xixlv.explore_catalogue p
    WHERE p.name ILIKE '%'||left(coalesce(p_search,''),100)||'%' OR p.category ILIKE '%'||left(coalesce(p_search,''),100)||'%'
    ORDER BY p.name,p.id OFFSET p_offset LIMIT 19
  ) page;
  RETURN jsonb_build_object('products',items - 18,'has_more',jsonb_array_length(items)>18 AND p_offset+18<=10000,
    'discovery_count',product_count,'category_count',category_count,'xp',product_count*10);
END;
$$;

REVOKE ALL ON FUNCTION public.xixlv_discover_product(uuid),public.xixlv_explore(text,integer)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.xixlv_discover_product(uuid),public.xixlv_explore(text,integer) TO authenticated;

COMMIT;
