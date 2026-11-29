BEGIN;

CREATE SCHEMA xixlv;
REVOKE ALL ON SCHEMA xixlv FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE xixlv.memberships (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('marketplace','finance','compliance','auditor')),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE xixlv.eligibility (
  product_id uuid PRIMARY KEY,
  tag text NOT NULL DEFAULT 'xixlv-funding' CHECK (tag = 'xixlv-funding'),
  active boolean NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE xixlv.batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES xixlv.eligibility(product_id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  cap_cents bigint NOT NULL CHECK (cap_cents BETWEEN 1 AND 1000000000000),
  other_funds_cents bigint NOT NULL CHECK (other_funds_cents >= 0 AND other_funds_cents < cap_cents),
  UNIQUE (product_id, name)
);

CREATE TABLE xixlv.offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES xixlv.batches(id)
);

CREATE TABLE xixlv.offer_versions (
  offer_id uuid NOT NULL REFERENCES xixlv.offers(id),
  version integer NOT NULL CHECK (version > 0),
  author_id uuid NOT NULL,
  product_snapshot jsonb NOT NULL,
  terms jsonb NOT NULL,
  term_days integer NOT NULL CHECK (term_days IN (30,60,90)),
  rate_kind text NOT NULL CHECK (rate_kind IN ('annual_simple','fixed_term')),
  rate_bps integer NOT NULL CHECK (rate_bps BETWEEN 0 AND 1000000),
  target_cents bigint NOT NULL CHECK (target_cents BETWEEN 1 AND 1000000000000),
  minimum_cents bigint NOT NULL CHECK (minimum_cents > 0),
  maximum_cents bigint NOT NULL CHECK (maximum_cents BETWEEN minimum_cents AND target_cents),
  minimum_viable_cents bigint NOT NULL CHECK (minimum_viable_cents BETWEEN minimum_cents AND target_cents),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (offer_id,version)
);

CREATE TABLE xixlv.reviews (
  offer_id uuid NOT NULL,
  version integer NOT NULL,
  role text NOT NULL CHECK (role IN ('finance','compliance')),
  reviewer_id uuid NOT NULL,
  approved boolean NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (offer_id,version,role),
  UNIQUE (offer_id,version,reviewer_id),
  FOREIGN KEY (offer_id,version) REFERENCES xixlv.offer_versions(offer_id,version)
);

CREATE TABLE xixlv.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  target_id uuid NOT NULL,
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE xixlv.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE xixlv.eligibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE xixlv.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE xixlv.offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE xixlv.offer_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE xixlv.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE xixlv.audit ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION xixlv.require_role(p_role text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'aal','') <> 'aal2' OR NOT coalesce((
    (p_role IS NULL AND (public.is_admin(auth.uid()) OR EXISTS (
      SELECT 1 FROM xixlv.memberships WHERE user_id = auth.uid()
    ))) OR (p_role = 'super' AND public.is_admin(auth.uid()))
    OR EXISTS (SELECT 1 FROM xixlv.memberships WHERE user_id = auth.uid() AND role = p_role)
  ),false) THEN
    RAISE EXCEPTION 'XIXLV role and MFA required' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION xixlv.log(p_action text, p_target uuid, p_details jsonb)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO xixlv.audit(actor_id,action,target_id,details) VALUES(auth.uid(),p_action,p_target,p_details);
$$;

CREATE FUNCTION public.xixlv_set_role(p_user uuid, p_role text, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM xixlv.require_role('super');
  IF p_role IS NULL OR p_role NOT IN ('marketplace','finance','compliance','auditor') OR p_enabled IS NULL
    OR p_user IS NULL OR p_user = auth.uid() THEN RAISE EXCEPTION 'Invalid role assignment'; END IF;
  IF p_enabled THEN
    INSERT INTO xixlv.memberships VALUES(p_user,p_role) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM xixlv.memberships WHERE user_id = p_user AND role = p_role;
  END IF;
  IF FOUND THEN PERFORM xixlv.log('role_changed',p_user,jsonb_build_object('role',p_role,'enabled',p_enabled)); END IF;
END;
$$;

CREATE FUNCTION xixlv.product_snapshot(p_product uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('id',p.id,'merchant_id',s.merchant_id,'name',p.name,
    'description',p.description,'category',p.category,'price',p.price::text,
    'availability',p.quantity,'source_updated_at',p.updated_at,'status',p.status,
    'url','/product/'||p.slug,
    'images',coalesce((SELECT jsonb_agg(i.image_url ORDER BY i.position,i.id) FROM public.product_images i WHERE i.product_id=p.id),'[]'),
    'variant_ids',coalesce((SELECT jsonb_agg(v.id ORDER BY v.id) FROM public.product_variations v WHERE v.product_id=p.id),'[]'))
  FROM public.products p JOIN public.stores s ON s.id = p.store_id
  WHERE p.id = p_product AND s.slug = 'xixlv';
$$;

CREATE FUNCTION public.xixlv_tag_product(p_product uuid, p_active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM xixlv.require_role('marketplace');
  IF p_active IS NULL OR (p_active AND xixlv.product_snapshot(p_product) IS NULL)
    OR (NOT p_active AND NOT EXISTS (SELECT 1 FROM xixlv.eligibility WHERE product_id = p_product)) THEN
    RAISE EXCEPTION 'Product is outside the XIXLV catalogue';
  END IF;
  INSERT INTO xixlv.eligibility(product_id,active) VALUES(p_product,p_active)
  ON CONFLICT (product_id) DO UPDATE SET active=EXCLUDED.active,changed_at=now()
    WHERE xixlv.eligibility.active IS DISTINCT FROM EXCLUDED.active;
  IF FOUND THEN PERFORM xixlv.log('eligibility_changed',p_product,jsonb_build_object('tag','xixlv-funding','active',p_active)); END IF;
END;
$$;

CREATE FUNCTION xixlv.require_eligible(p_product uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE snapshot jsonb;
BEGIN
  PERFORM product_id FROM xixlv.eligibility WHERE product_id=p_product AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product eligibility is disabled'; END IF;
  snapshot := xixlv.product_snapshot(p_product);
  IF snapshot IS NULL OR snapshot->>'status' NOT IN ('active','approved') THEN
    RAISE EXCEPTION 'Product is no longer active in the XIXLV catalogue';
  END IF;
  RETURN snapshot;
END;
$$;

CREATE FUNCTION public.xixlv_create_batch(p_product uuid,p_name text,p_cap bigint,p_other bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result uuid;
BEGIN
  PERFORM xixlv.require_role('marketplace');
  PERFORM xixlv.require_eligible(p_product);
  INSERT INTO xixlv.batches(product_id,name,cap_cents,other_funds_cents)
    VALUES(p_product,btrim(p_name),p_cap,p_other) RETURNING id INTO result;
  PERFORM xixlv.log('batch_created',result,jsonb_build_object('product_id',p_product,'cap_cents',p_cap,'other_funds_cents',p_other));
  RETURN result;
END;
$$;

CREATE FUNCTION public.xixlv_save_offer(p_batch uuid,p_offer uuid,p_expected integer,p_terms jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b xixlv.batches;
  snapshot jsonb;
  current_version integer;
  field text;
  text_fields text[] := ARRAY['title','borrower','purpose','supplier_evidence','open_at','close_at','eligibility',
    'fees','tax','withdrawal','cancellation','default_terms','protection','day_policy','agreement_ref','disclosures','cash_flow_evidence'];
  number_fields text[] := ARRAY['term_days','rate_bps','target_cents','minimum_cents','maximum_cents','minimum_viable_cents'];
  target bigint := (p_terms->>'target_cents')::bigint;
BEGIN
  PERFORM xixlv.require_role('marketplace');
  SELECT * INTO STRICT b FROM xixlv.batches WHERE id=p_batch;
  snapshot := xixlv.require_eligible(b.product_id);
  IF target > b.cap_cents-b.other_funds_cents THEN RAISE EXCEPTION 'Offer target exceeds remaining batch cap'; END IF;
  IF jsonb_typeof(p_terms) IS DISTINCT FROM 'object'
    OR (p_terms - (text_fields || number_fields || ARRAY['rate_kind'])) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Invalid offer fields';
  END IF;
  FOREACH field IN ARRAY text_fields
  LOOP
    IF jsonb_typeof(p_terms->field) IS DISTINCT FROM 'string' OR length(btrim(p_terms->>field)) NOT BETWEEN 1 AND 4000 THEN
      RAISE EXCEPTION 'Missing or invalid term: %',field;
    END IF;
  END LOOP;
  IF (p_terms->>'open_at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' OR (p_terms->>'close_at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
    RAISE EXCEPTION 'Offer dates require a timezone offset';
  END IF;
  IF NOT isfinite((p_terms->>'open_at')::timestamptz) OR NOT isfinite((p_terms->>'close_at')::timestamptz) OR (p_terms->>'open_at')::timestamptz >= (p_terms->>'close_at')::timestamptz THEN RAISE EXCEPTION 'Invalid offer dates'; END IF;
  IF p_offer IS NULL THEN
    IF p_expected IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Invalid initial version'; END IF;
    INSERT INTO xixlv.offers(batch_id) VALUES(b.id) RETURNING id INTO p_offer;
    current_version := 0;
  ELSE
    PERFORM id FROM xixlv.offers WHERE id=p_offer AND batch_id=b.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Offer does not belong to this batch'; END IF;
    SELECT max(version) INTO current_version FROM xixlv.offer_versions WHERE offer_id=p_offer;
    IF current_version IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'Offer was edited. Reload and try again' USING ERRCODE='40001'; END IF;
  END IF;
  INSERT INTO xixlv.offer_versions(offer_id,version,author_id,product_snapshot,terms,term_days,rate_kind,rate_bps,
      target_cents,minimum_cents,maximum_cents,minimum_viable_cents)
    VALUES(p_offer,current_version+1,auth.uid(),snapshot,(SELECT jsonb_object_agg(key,value) FROM jsonb_each_text(p_terms)),(p_terms->>'term_days')::integer,p_terms->>'rate_kind',
      (p_terms->>'rate_bps')::integer,target,(p_terms->>'minimum_cents')::bigint,(p_terms->>'maximum_cents')::bigint,
      (p_terms->>'minimum_viable_cents')::bigint);
  PERFORM xixlv.log('offer_version_saved',p_offer,jsonb_build_object('version',current_version+1,'batch_id',b.id));
  RETURN p_offer;
END;
$$;

CREATE FUNCTION public.xixlv_review_offer(p_offer uuid,p_version integer,p_role text,p_approved boolean,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE author uuid; product uuid;
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('finance','compliance') THEN RAISE EXCEPTION 'Invalid reviewer role'; END IF;
  PERFORM xixlv.require_role(p_role);
  SELECT b.product_id INTO STRICT product FROM xixlv.offers o JOIN xixlv.batches b ON b.id=o.batch_id
    WHERE o.id=p_offer FOR UPDATE OF o;
  PERFORM xixlv.require_eligible(product);
  SELECT author_id INTO STRICT author FROM xixlv.offer_versions WHERE offer_id=p_offer ORDER BY version DESC LIMIT 1;
  IF author=auth.uid() OR p_version IS DISTINCT FROM (SELECT max(version) FROM xixlv.offer_versions WHERE offer_id=p_offer) THEN
    RAISE EXCEPTION 'Independent review of the current version required' USING ERRCODE='42501';
  END IF;
  INSERT INTO xixlv.reviews(offer_id,version,role,reviewer_id,approved,note)
    VALUES(p_offer,p_version,p_role,auth.uid(),p_approved,btrim(p_note));
  PERFORM xixlv.log('offer_reviewed',p_offer,jsonb_build_object('version',p_version,'role',p_role,'approved',p_approved));
END;
$$;

CREATE FUNCTION public.xixlv_workspace(p_search text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM xixlv.require_role();
  RETURN jsonb_build_object(
    'super',public.is_admin(auth.uid()),
    'roles',coalesce((SELECT jsonb_agg(role) FROM xixlv.memberships WHERE user_id=auth.uid()),'[]'),
    'products',coalesce((SELECT jsonb_agg(to_jsonb(row_data)) FROM (
      SELECT ids.id,coalesce(p.name, 'Unavailable product') AS name,p.status,p.updated_at,e.active AS tagged,
        s.id IS NOT NULL AS in_catalogue
      FROM (
        SELECT p0.id FROM public.products p0 JOIN public.stores s0 ON s0.id=p0.store_id AND s0.slug='xixlv'
        UNION SELECT product_id FROM xixlv.eligibility
      ) ids LEFT JOIN public.products p ON p.id=ids.id
      LEFT JOIN public.stores s ON s.id=p.store_id AND s.slug='xixlv'
      LEFT JOIN xixlv.eligibility e ON e.product_id=ids.id
      WHERE coalesce(p.name,'Unavailable product') ILIKE '%'||left(coalesce(p_search,''),100)||'%'
      ORDER BY e.active DESC NULLS LAST,p.name,ids.id LIMIT 100
    ) row_data),'[]'),
    'batches',coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY name) FROM xixlv.batches b),'[]'),
    'offers',coalesce((SELECT jsonb_agg(to_jsonb(v)||jsonb_build_object('batch_id',o.batch_id,'reviews',
      coalesce((SELECT jsonb_agg(jsonb_build_object('role',r.role,'approved',r.approved,'note',r.note)) FROM xixlv.reviews r
        WHERE r.offer_id=v.offer_id AND r.version=v.version),'[]'))) FROM xixlv.offers o
      JOIN LATERAL (SELECT * FROM xixlv.offer_versions WHERE offer_id=o.id ORDER BY version DESC LIMIT 1) v ON true),'[]'),
    'audit', CASE WHEN public.is_admin(auth.uid()) OR EXISTS (
      SELECT 1 FROM xixlv.memberships WHERE user_id=auth.uid() AND role='auditor'
    ) THEN coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (SELECT * FROM xixlv.audit ORDER BY id DESC LIMIT 50) a),'[]') ELSE '[]'::jsonb END
  );
END;
$$;

CREATE FUNCTION public.xixlv_offer_history(p_offer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM xixlv.require_role();
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('version',v.version,'created_at',v.created_at,'terms',v.terms,
    'reviews',coalesce((SELECT jsonb_agg(jsonb_build_object('role',r.role,'approved',r.approved,'note',r.note))
      FROM xixlv.reviews r WHERE r.offer_id=v.offer_id AND r.version=v.version),'[]')) ORDER BY v.version DESC)
    FROM (SELECT * FROM xixlv.offer_versions WHERE offer_id=p_offer ORDER BY version DESC LIMIT 50) v),'[]');
END;
$$;
REVOKE ALL ON FUNCTION public.xixlv_offer_history(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.xixlv_offer_history(uuid) TO authenticated;

-- Illustrations only. Production quote acceptance and funding operations have no entry point.
CREATE FUNCTION public.xixlv_preview_return(p_principal bigint,p_rate_bps integer,p_days integer,p_rate_kind text,p_funding_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE interest bigint; annual_bps numeric;
BEGIN
  IF p_principal IS NULL OR p_principal NOT BETWEEN 1 AND 1000000000000 OR p_rate_bps IS NULL
    OR p_rate_bps NOT BETWEEN 0 AND 1000000 OR p_days IS NULL OR p_days NOT IN (30,60,90)
    OR p_rate_kind IS NULL OR p_rate_kind NOT IN ('annual_simple','fixed_term') OR (p_funding_date IS NOT NULL AND NOT isfinite(p_funding_date)) THEN
    RAISE EXCEPTION 'Invalid illustration inputs' USING ERRCODE='22023';
  END IF;
  IF p_rate_kind='annual_simple' THEN
    interest := round(p_principal::numeric*p_rate_bps*p_days/3650000);
    annual_bps := p_rate_bps;
  ELSE
    interest := round(p_principal::numeric*p_rate_bps/10000);
    annual_bps := round(p_rate_bps::numeric*365/p_days,2);
  END IF;
  RETURN jsonb_build_object('principal_cents',p_principal::text,'interest_cents',interest::text,
    'maturity_cents',(p_principal+interest)::text,'annual_bps',annual_bps::text,'maturity_date',p_funding_date+p_days);
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA xixlv FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.xixlv_workspace(text), public.xixlv_set_role(uuid,text,boolean),
  public.xixlv_tag_product(uuid,boolean), public.xixlv_create_batch(uuid,text,bigint,bigint),
  public.xixlv_save_offer(uuid,uuid,integer,jsonb), public.xixlv_review_offer(uuid,integer,text,boolean,text),
  public.xixlv_preview_return(bigint,integer,integer,text,date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.xixlv_workspace(text), public.xixlv_set_role(uuid,text,boolean),
  public.xixlv_tag_product(uuid,boolean), public.xixlv_create_batch(uuid,text,bigint,bigint),
  public.xixlv_save_offer(uuid,uuid,integer,jsonb), public.xixlv_review_offer(uuid,integer,text,boolean,text),
  public.xixlv_preview_return(bigint,integer,integer,text,date) TO authenticated;

COMMIT;
