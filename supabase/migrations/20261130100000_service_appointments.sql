-- Advance appointments and pre-order inquiries for 1145 Hire.
CREATE TABLE public.service_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.service_listings(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.service_provider_profiles(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  withdrawn boolean NOT NULL DEFAULT false
);
CREATE INDEX service_slots_provider_time ON public.service_slots(provider_id, starts_at) WHERE NOT withdrawn;
CREATE INDEX service_slots_listing_time ON public.service_slots(listing_id, starts_at) WHERE NOT withdrawn;

CREATE TABLE public.service_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id uuid NOT NULL REFERENCES public.service_slots(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE UNIQUE INDEX service_bookings_active_slot ON public.service_bookings(slot_id) WHERE cancelled_at IS NULL;
CREATE INDEX service_bookings_customer ON public.service_bookings(customer_id, created_at DESC);

CREATE TABLE public.service_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.service_listings(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  awaiting_provider boolean NOT NULL DEFAULT true,
  UNIQUE (listing_id, customer_id)
);
CREATE INDEX service_inquiries_customer ON public.service_inquiries(customer_id, updated_at DESC);

CREATE TABLE public.service_inquiry_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  inquiry_id uuid NOT NULL REFERENCES public.service_inquiries(id) ON DELETE CASCADE,
  from_provider boolean NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_inquiry_message_thread ON public.service_inquiry_messages(inquiry_id, id DESC);

ALTER TABLE public.service_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_inquiry_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_slots, public.service_bookings, public.service_inquiries, public.service_inquiry_messages FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.service_available_slots(p_listing uuid, p_day date)
RETURNS TABLE(id uuid, starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.id, s.starts_at, s.ends_at
  FROM public.service_slots s
  JOIN public.service_listings l ON l.id = s.listing_id
  JOIN public.service_provider_profiles p ON p.id = s.provider_id
  WHERE l.id = p_listing AND l.status = 'published' AND p.onboarding_status = 'approved'
    AND NOT s.withdrawn AND s.starts_at > now()
    AND (p_day IS NULL OR (s.starts_at AT TIME ZONE 'Africa/Johannesburg')::date = p_day)
    AND NOT EXISTS (SELECT 1 FROM public.service_bookings b WHERE b.slot_id = s.id AND b.cancelled_at IS NULL)
  ORDER BY s.starts_at LIMIT 30
$$;

CREATE FUNCTION public.service_publish_slot(p_listing uuid, p_start timestamptz, p_end timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_provider uuid; v_slot uuid;
BEGIN
  -- Serialize schedule edits for the provider across all of their listings.
  SELECT id INTO v_provider FROM public.service_provider_profiles
    WHERE user_id = auth.uid() AND onboarding_status = 'approved' FOR UPDATE;
  IF v_provider IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.service_listings WHERE id = p_listing AND provider_id = v_provider AND status = 'published'
  ) THEN RAISE EXCEPTION 'Choose one of your published services.'; END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_start <= now() OR p_start > now() + interval '90 days'
    OR p_end - p_start < interval '15 minutes' OR p_end - p_start > interval '8 hours'
  THEN RAISE EXCEPTION 'Choose a future slot within 90 days, lasting 15 minutes to 8 hours.'; END IF;
  IF EXISTS (SELECT 1 FROM public.service_slots WHERE provider_id = v_provider AND NOT withdrawn
    AND starts_at < p_end AND ends_at > p_start)
  THEN RAISE EXCEPTION 'This slot overlaps another slot on your calendar.'; END IF;
  INSERT INTO public.service_slots(listing_id, provider_id, starts_at, ends_at)
  VALUES(p_listing, v_provider, p_start, p_end) RETURNING id INTO v_slot;
  RETURN v_slot;
END $$;

CREATE FUNCTION public.service_book_slot(p_slot uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_provider uuid; v_booking uuid; v_customer uuid;
BEGIN
  SELECT p.user_id INTO v_provider FROM public.service_slots s
    JOIN public.service_listings l ON l.id = s.listing_id
    JOIN public.service_provider_profiles p ON p.id = s.provider_id
    WHERE s.id = p_slot AND NOT s.withdrawn AND s.starts_at > now()
      AND l.status = 'published' AND p.onboarding_status = 'approved'
    FOR UPDATE OF s;
  IF v_user IS NULL OR v_provider IS NULL OR v_provider = v_user
    THEN RAISE EXCEPTION 'This time is unavailable.'; END IF;
  SELECT id, customer_id INTO v_booking, v_customer FROM public.service_bookings
    WHERE slot_id = p_slot AND cancelled_at IS NULL;
  IF v_customer = v_user THEN RETURN v_booking; END IF;
  IF v_booking IS NOT NULL THEN RAISE EXCEPTION 'This time has already been booked.'; END IF;
  INSERT INTO public.service_bookings(slot_id, customer_id) VALUES(p_slot, v_user) RETURNING id INTO v_booking;
  INSERT INTO public.service_inquiries(listing_id, customer_id, awaiting_provider)
    SELECT listing_id, v_user, false FROM public.service_slots WHERE id = p_slot
    ON CONFLICT (listing_id, customer_id) DO NOTHING;
  PERFORM public.service_notify(v_provider, 'New service booking', 'A client booked an appointment.', '/hire/provider?tab=calendar');
  RETURN v_booking;
END $$;

CREATE FUNCTION public.service_change_slot(p_slot uuid, p_booking uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_slot public.service_slots; v_active public.service_bookings; v_provider uuid; v_user uuid := auth.uid();
BEGIN
  SELECT * INTO v_slot FROM public.service_slots WHERE id = p_slot FOR UPDATE;
  SELECT user_id INTO v_provider FROM public.service_provider_profiles WHERE id = v_slot.provider_id;
  SELECT * INTO v_active FROM public.service_bookings WHERE slot_id = p_slot AND cancelled_at IS NULL;
  IF v_user IS NULL OR (v_user IS DISTINCT FROM v_provider AND v_user IS DISTINCT FROM v_active.customer_id)
    OR v_slot.starts_at <= now() THEN RAISE EXCEPTION 'This appointment cannot be changed.'; END IF;
  IF v_active.id IS DISTINCT FROM p_booking THEN RAISE EXCEPTION 'This appointment has changed. Refresh and try again.'; END IF;
  IF v_user = v_provider THEN
    UPDATE public.service_slots SET withdrawn = true WHERE id = p_slot;
  END IF;
  IF v_active.id IS NOT NULL THEN
    UPDATE public.service_bookings SET cancelled_at = now() WHERE id = v_active.id;
    IF v_user = v_provider THEN
      PERFORM public.service_notify(v_active.customer_id, 'Service booking cancelled', 'The provider cancelled your appointment.', '/hire/orders');
    ELSE
      PERFORM public.service_notify(v_provider, 'Service booking cancelled', 'The client cancelled their appointment.', '/hire/provider?tab=calendar');
    END IF;
  END IF;
END $$;

CREATE FUNCTION public.service_schedule(p_provider boolean)
RETURNS TABLE(slot_id uuid, listing_id uuid, title text, slug text, starts_at timestamptz, ends_at timestamptz,
  booking_id uuid, thread_id uuid, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.id, l.id, l.title, l.slug, s.starts_at, s.ends_at, b.id, i.id,
    CASE WHEN s.withdrawn OR b.cancelled_at IS NOT NULL THEN 'cancelled'
      WHEN b.id IS NOT NULL AND s.ends_at <= now() THEN 'past'
      WHEN b.id IS NOT NULL THEN 'booked' ELSE 'available' END
  FROM public.service_slots s
  JOIN public.service_listings l ON l.id = s.listing_id
  JOIN public.service_provider_profiles p ON p.id = s.provider_id
  LEFT JOIN public.service_bookings b ON b.slot_id = s.id
    AND (CASE WHEN p_provider THEN b.cancelled_at IS NULL OR (s.withdrawn AND b.id = (
      SELECT recent.id FROM public.service_bookings recent WHERE recent.slot_id = s.id
      ORDER BY recent.cancelled_at DESC NULLS FIRST, recent.created_at DESC LIMIT 1
    )) ELSE b.customer_id = auth.uid() END)
  LEFT JOIN public.service_inquiries i ON i.listing_id = l.id AND i.customer_id = b.customer_id
  WHERE CASE WHEN p_provider THEN p.user_id = auth.uid() AND s.ends_at > now()
    AND (NOT s.withdrawn OR b.id IS NOT NULL)
    AND (s.starts_at > now() OR b.id IS NOT NULL)
    ELSE b.id IS NOT NULL AND b.customer_id = auth.uid() END
  ORDER BY (s.ends_at <= now()), CASE WHEN s.ends_at > now() THEN s.starts_at END,
    s.starts_at DESC, b.created_at DESC
  LIMIT 250
$$;

CREATE FUNCTION public.service_inbox(p_provider boolean, p_focus uuid DEFAULT NULL)
RETURNS TABLE(id uuid, listing_id uuid, title text, updated_at timestamptz, awaiting_provider boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.id, l.id, l.title, i.updated_at, i.awaiting_provider
  FROM public.service_inquiries i JOIN public.service_listings l ON l.id = i.listing_id
  JOIN public.service_provider_profiles p ON p.id = l.provider_id
  WHERE CASE WHEN p_provider THEN p.user_id = auth.uid() ELSE i.customer_id = auth.uid() END
  ORDER BY (i.id = p_focus) DESC NULLS LAST, i.updated_at DESC LIMIT 200
$$;

CREATE FUNCTION public.service_read_inquiry(p_thread uuid, p_before bigint DEFAULT NULL)
RETURNS TABLE(id bigint, from_provider boolean, body text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.id, m.from_provider, m.body, m.created_at
  FROM public.service_inquiry_messages m JOIN public.service_inquiries i ON i.id = m.inquiry_id
  JOIN public.service_listings l ON l.id = i.listing_id
  JOIN public.service_provider_profiles p ON p.id = l.provider_id
  WHERE i.id = p_thread AND auth.uid() IN (i.customer_id, p.user_id)
    AND (p_before IS NULL OR m.id < p_before)
  ORDER BY m.id DESC LIMIT 50
$$;

CREATE FUNCTION public.service_send_inquiry(p_listing uuid, p_thread uuid, p_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_provider uuid; v_customer uuid; v_thread uuid := p_thread;
  v_from_provider boolean; v_public boolean; v_body text := btrim(p_body);
BEGIN
  IF v_user IS NULL OR v_body IS NULL OR char_length(v_body) NOT BETWEEN 1 AND 2000
    THEN RAISE EXCEPTION 'Enter a message of 1 to 2,000 characters.'; END IF;
  IF v_thread IS NULL THEN
    SELECT p.user_id, l.status = 'published' AND p.onboarding_status = 'approved'
      INTO v_provider, v_public
      FROM public.service_listings l JOIN public.service_provider_profiles p ON p.id = l.provider_id
      WHERE l.id = p_listing;
    IF v_public IS DISTINCT FROM true OR v_provider = v_user
      THEN RAISE EXCEPTION 'This service is unavailable for new inquiries.'; END IF;
    INSERT INTO public.service_inquiries(listing_id, customer_id) VALUES(p_listing, v_user)
      ON CONFLICT (listing_id, customer_id) DO UPDATE SET updated_at = now() RETURNING id INTO v_thread;
  END IF;
  SELECT i.customer_id, p.user_id INTO v_customer, v_provider
    FROM public.service_inquiries i JOIN public.service_listings l ON l.id = i.listing_id
    JOIN public.service_provider_profiles p ON p.id = l.provider_id
    WHERE i.id = v_thread FOR UPDATE OF i;
  IF v_customer IS NULL OR v_user NOT IN (v_customer, v_provider)
    THEN RAISE EXCEPTION 'This conversation is unavailable.'; END IF;
  v_from_provider := v_provider = v_user;
  INSERT INTO public.service_inquiry_messages(inquiry_id, from_provider, body)
    VALUES(v_thread, v_from_provider, v_body);
  UPDATE public.service_inquiries SET updated_at = now(), awaiting_provider = NOT v_from_provider WHERE id = v_thread;
  IF v_from_provider THEN
    PERFORM public.service_notify(v_customer, 'Service provider replied', 'You have a reply to your inquiry.', '/hire/orders?thread=' || v_thread);
  ELSE
    PERFORM public.service_notify(v_provider, 'New service inquiry', 'A client sent you a message.', '/hire/provider?tab=inbox&thread=' || v_thread);
  END IF;
  RETURN v_thread;
END $$;

REVOKE ALL ON FUNCTION public.service_available_slots(uuid, date), public.service_publish_slot(uuid, timestamptz, timestamptz),
  public.service_book_slot(uuid), public.service_change_slot(uuid, uuid), public.service_schedule(boolean),
  public.service_inbox(boolean, uuid), public.service_read_inquiry(uuid, bigint), public.service_send_inquiry(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_available_slots(uuid, date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_publish_slot(uuid, timestamptz, timestamptz), public.service_book_slot(uuid),
  public.service_change_slot(uuid, uuid), public.service_schedule(boolean), public.service_inbox(boolean, uuid),
  public.service_read_inquiry(uuid, bigint), public.service_send_inquiry(uuid, uuid, text) TO authenticated;
