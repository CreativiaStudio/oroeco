-- ==============================================================================
-- ORO&CO GIOIELLERIA — Security Hardening & Analytics Events Migration (Idempotente)
-- Data: 2026-12-09
-- Descrizione:
--   1. Crea la tabella protetta oroeco_analytics_events (accesso solo service_role)
--   2. Abilita RLS su tutte le tabelle oroeco_* e rimuove tutte le policy anon/public/authenticated
--   3. Revoca EXECUTE dalle RPC SECURITY DEFINER (oroeco_record_pos_sale, oroeco_update_timestamp)
--      da PUBLIC, anon e authenticated, riservandole al solo service_role.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.oroeco_analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name TEXT NOT NULL,
  event_id TEXT,
  visitor_id TEXT NOT NULL,
  session_id TEXT,
  page_path TEXT NOT NULL,
  referrer_host TEXT,
  traffic_channel TEXT NOT NULL DEFAULT 'direct',
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  device_type TEXT NOT NULL DEFAULT 'desktop',
  product_sku TEXT,
  product_name TEXT,
  product_brand TEXT,
  product_category TEXT,
  event_value NUMERIC(12,2),
  consent_analytics BOOLEAN NOT NULL DEFAULT false,
  consent_marketing BOOLEAN NOT NULL DEFAULT false,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_created ON public.oroeco_analytics_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created ON public.oroeco_analytics_events(event_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor ON public.oroeco_analytics_events(visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_path ON public.oroeco_analytics_events(page_path);

CREATE TABLE IF NOT EXISTS public.oroeco_ga4_snapshots (
  snapshot_date DATE PRIMARY KEY,
  active_users INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  screen_page_views INTEGER NOT NULL DEFAULT 0,
  view_item_count INTEGER NOT NULL DEFAULT 0,
  add_to_cart_count INTEGER NOT NULL DEFAULT 0,
  begin_checkout_count INTEGER NOT NULL DEFAULT 0,
  purchases_count INTEGER NOT NULL DEFAULT 0,
  user_engagement_count INTEGER NOT NULL DEFAULT 0,
  scroll_count INTEGER NOT NULL DEFAULT 0,
  form_start_count INTEGER NOT NULL DEFAULT 0,
  first_visit_count INTEGER NOT NULL DEFAULT 0,
  breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tabella rollup giornaliero compatto (storico illimitato a bassissimo egress/storage)
CREATE TABLE IF NOT EXISTS public.oroeco_analytics_daily_rollup (
  rollup_date DATE PRIMARY KEY,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  unique_sessions INTEGER NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  product_views INTEGER NOT NULL DEFAULT 0,
  pdp_visitors INTEGER NOT NULL DEFAULT 0,
  add_to_cart INTEGER NOT NULL DEFAULT 0,
  cart_visitors INTEGER NOT NULL DEFAULT 0,
  begin_checkout INTEGER NOT NULL DEFAULT 0,
  checkout_visitors INTEGER NOT NULL DEFAULT 0,
  purchases INTEGER NOT NULL DEFAULT 0,
  buyer_visitors INTEGER NOT NULL DEFAULT 0,
  whatsapp_clicks INTEGER NOT NULL DEFAULT 0,
  phone_clicks INTEGER NOT NULL DEFAULT 0,
  leads_count INTEGER NOT NULL DEFAULT 0,
  channels JSONB NOT NULL DEFAULT '[]'::jsonb,
  devices JSONB NOT NULL DEFAULT '{}'::jsonb,
  top_pages JSONB NOT NULL DEFAULT '[]'::jsonb,
  top_products JSONB NOT NULL DEFAULT '[]'::jsonb,
  top_brands JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Rotazione lossless: aggrega i giorni UTC conclusi in oroeco_analytics_daily_rollup e pota eventi raw > p_keep_days
CREATE OR REPLACE FUNCTION public.oroeco_rollup_and_prune_analytics(
  p_keep_days INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_keep_days INTEGER := GREATEST(7, COALESCE(p_keep_days, 30));
  v_today_utc DATE := (NOW() AT TIME ZONE 'UTC')::date;
  v_cutoff_date DATE := v_today_utc - v_keep_days;
  v_day DATE;
  v_rolled_days INTEGER := 0;
  v_pruned_events INTEGER := 0;
  v_pruned_carts INTEGER := 0;
  v_channels JSONB;
  v_devices JSONB;
  v_top_pages JSONB;
  v_top_products JSONB;
  v_top_brands JSONB;
BEGIN
  FOR v_day IN
    SELECT DISTINCT (e.created_at AT TIME ZONE 'UTC')::date AS d
    FROM public.oroeco_analytics_events e
    WHERE (e.created_at AT TIME ZONE 'UTC')::date < v_today_utc
    ORDER BY d ASC
  LOOP
    SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.sessions DESC, c.visitors DESC), '[]'::jsonb)
    INTO v_channels
    FROM (
      SELECT
        COALESCE(NULLIF(e.traffic_channel, ''), 'direct') AS key,
        COUNT(DISTINCT NULLIF(e.visitor_id, '')) AS visitors,
        COUNT(DISTINCT COALESCE(NULLIF(e.session_id, ''), NULLIF(e.visitor_id, ''))) AS sessions,
        COUNT(*) AS events
      FROM public.oroeco_analytics_events e
      WHERE (e.created_at AT TIME ZONE 'UTC')::date = v_day
      GROUP BY 1
    ) c;

    SELECT jsonb_build_object(
      'desktop', jsonb_build_object(
        'visitors', COUNT(DISTINCT NULLIF(e.visitor_id, '')) FILTER (WHERE e.device_type NOT IN ('mobile', 'tablet')),
        'views', COUNT(*) FILTER (WHERE e.event_name = 'page_view' AND e.device_type NOT IN ('mobile', 'tablet'))
      ),
      'mobile', jsonb_build_object(
        'visitors', COUNT(DISTINCT NULLIF(e.visitor_id, '')) FILTER (WHERE e.device_type = 'mobile'),
        'views', COUNT(*) FILTER (WHERE e.event_name = 'page_view' AND e.device_type = 'mobile')
      ),
      'tablet', jsonb_build_object(
        'visitors', COUNT(DISTINCT NULLIF(e.visitor_id, '')) FILTER (WHERE e.device_type = 'tablet'),
        'views', COUNT(*) FILTER (WHERE e.event_name = 'page_view' AND e.device_type = 'tablet')
      )
    )
    INTO v_devices
    FROM public.oroeco_analytics_events e
    WHERE (e.created_at AT TIME ZONE 'UTC')::date = v_day;

    SELECT COALESCE(jsonb_agg(row_to_json(pg)), '[]'::jsonb)
    INTO v_top_pages
    FROM (
      SELECT
        COALESCE(NULLIF(e.page_path, ''), '/') AS path,
        COUNT(*) AS views,
        COUNT(DISTINCT NULLIF(e.visitor_id, '')) AS "uniqueVisitors"
      FROM public.oroeco_analytics_events e
      WHERE (e.created_at AT TIME ZONE 'UTC')::date = v_day
        AND e.event_name = 'page_view'
      GROUP BY 1
      ORDER BY views DESC
      LIMIT 25
    ) pg;

    SELECT COALESCE(jsonb_agg(row_to_json(pr)), '[]'::jsonb)
    INTO v_top_products
    FROM (
      SELECT
        COALESCE(NULLIF(e.product_sku, ''), NULLIF(e.product_name, ''), 'N/D') AS sku,
        MAX(COALESCE(NULLIF(e.product_name, ''), NULLIF(e.product_sku, ''), 'N/D')) AS name,
        MAX(COALESCE(NULLIF(e.product_brand, ''), 'ORO&CO')) AS brand,
        COUNT(*) FILTER (WHERE e.event_name = 'view_item') AS views,
        COUNT(*) FILTER (WHERE e.event_name = 'add_to_cart') AS "addToCart"
      FROM public.oroeco_analytics_events e
      WHERE (e.created_at AT TIME ZONE 'UTC')::date = v_day
        AND e.event_name IN ('view_item', 'add_to_cart')
      GROUP BY 1
      ORDER BY (COUNT(*) FILTER (WHERE e.event_name = 'add_to_cart') * 3 + COUNT(*) FILTER (WHERE e.event_name = 'view_item')) DESC
      LIMIT 20
    ) pr;

    SELECT COALESCE(jsonb_agg(row_to_json(br)), '[]'::jsonb)
    INTO v_top_brands
    FROM (
      SELECT
        BTRIM(e.product_brand) AS brand,
        COUNT(*) FILTER (WHERE e.event_name = 'view_item') AS views,
        COUNT(*) FILTER (WHERE e.event_name = 'add_to_cart') AS "addToCart"
      FROM public.oroeco_analytics_events e
      WHERE (e.created_at AT TIME ZONE 'UTC')::date = v_day
        AND e.event_name IN ('view_item', 'add_to_cart')
        AND NULLIF(BTRIM(COALESCE(e.product_brand, '')), '') IS NOT NULL
      GROUP BY 1
      ORDER BY (COUNT(*) FILTER (WHERE e.event_name = 'view_item') + COUNT(*) FILTER (WHERE e.event_name = 'add_to_cart') * 3) DESC
      LIMIT 15
    ) br;

    INSERT INTO public.oroeco_analytics_daily_rollup (
      rollup_date,
      unique_visitors,
      unique_sessions,
      page_views,
      product_views,
      pdp_visitors,
      add_to_cart,
      cart_visitors,
      begin_checkout,
      checkout_visitors,
      purchases,
      buyer_visitors,
      whatsapp_clicks,
      phone_clicks,
      leads_count,
      channels,
      devices,
      top_pages,
      top_products,
      top_brands,
      updated_at
    )
    SELECT
      v_day,
      COUNT(DISTINCT NULLIF(e.visitor_id, '')),
      COUNT(DISTINCT COALESCE(NULLIF(e.session_id, ''), NULLIF(e.visitor_id, ''))),
      COUNT(*) FILTER (WHERE e.event_name = 'page_view'),
      COUNT(*) FILTER (WHERE e.event_name = 'view_item'),
      COUNT(DISTINCT NULLIF(e.visitor_id, '')) FILTER (WHERE e.event_name = 'view_item'),
      COUNT(*) FILTER (WHERE e.event_name = 'add_to_cart'),
      COUNT(DISTINCT NULLIF(e.visitor_id, '')) FILTER (WHERE e.event_name = 'add_to_cart'),
      COUNT(*) FILTER (WHERE e.event_name = 'begin_checkout'),
      COUNT(DISTINCT NULLIF(e.visitor_id, '')) FILTER (WHERE e.event_name = 'begin_checkout'),
      COUNT(*) FILTER (WHERE e.event_name = 'purchase'),
      COUNT(DISTINCT NULLIF(e.visitor_id, '')) FILTER (WHERE e.event_name = 'purchase'),
      COUNT(*) FILTER (WHERE e.event_name = 'contact' AND e.metadata->>'method' = 'whatsapp'),
      COUNT(*) FILTER (WHERE e.event_name = 'contact' AND e.metadata->>'method' = 'phone'),
      COUNT(*) FILTER (WHERE e.event_name = 'generate_lead'),
      COALESCE(v_channels, '[]'::jsonb),
      COALESCE(v_devices, '{}'::jsonb),
      COALESCE(v_top_pages, '[]'::jsonb),
      COALESCE(v_top_products, '[]'::jsonb),
      COALESCE(v_top_brands, '[]'::jsonb),
      NOW()
    FROM public.oroeco_analytics_events e
    WHERE (e.created_at AT TIME ZONE 'UTC')::date = v_day
    ON CONFLICT (rollup_date) DO UPDATE SET
      unique_visitors = EXCLUDED.unique_visitors,
      unique_sessions = EXCLUDED.unique_sessions,
      page_views = EXCLUDED.page_views,
      product_views = EXCLUDED.product_views,
      pdp_visitors = EXCLUDED.pdp_visitors,
      add_to_cart = EXCLUDED.add_to_cart,
      cart_visitors = EXCLUDED.cart_visitors,
      begin_checkout = EXCLUDED.begin_checkout,
      checkout_visitors = EXCLUDED.checkout_visitors,
      purchases = EXCLUDED.purchases,
      buyer_visitors = EXCLUDED.buyer_visitors,
      whatsapp_clicks = EXCLUDED.whatsapp_clicks,
      phone_clicks = EXCLUDED.phone_clicks,
      leads_count = EXCLUDED.leads_count,
      channels = EXCLUDED.channels,
      devices = EXCLUDED.devices,
      top_pages = EXCLUDED.top_pages,
      top_products = EXCLUDED.top_products,
      top_brands = EXCLUDED.top_brands,
      updated_at = NOW();

    v_rolled_days := v_rolled_days + 1;
  END LOOP;

  DELETE FROM public.oroeco_analytics_events e
  WHERE (e.created_at AT TIME ZONE 'UTC')::date < v_cutoff_date
    AND EXISTS (
      SELECT 1
      FROM public.oroeco_analytics_daily_rollup r
      WHERE r.rollup_date = (e.created_at AT TIME ZONE 'UTC')::date
    );
  GET DIAGNOSTICS v_pruned_events = ROW_COUNT;

  DELETE FROM public.oroeco_abandoned_carts c
  WHERE c.status = 'active'
    AND (c.email IS NULL OR BTRIM(c.email) = '')
    AND (c.phone IS NULL OR BTRIM(c.phone) = '')
    AND COALESCE(c.last_activity_at, c.created_at) < (NOW() - INTERVAL '60 days');
  GET DIAGNOSTICS v_pruned_carts = ROW_COUNT;

  RETURN jsonb_build_object(
    'rolled_days', v_rolled_days,
    'pruned_events', v_pruned_events,
    'pruned_carts', v_pruned_carts,
    'keep_days', v_keep_days
  );
END;
$$;

DO $$
DECLARE
  pol RECORD;
  tbl RECORD;
  fn RECORD;
BEGIN
  -- 1. Abilita RLS su tutte le tabelle oroeco_*
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename LIKE 'oroeco_%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
  END LOOP;

  -- 2. Rimuove tutte le policy permissive esistenti (tutto il traffico passa dal backend service_role)
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename LIKE 'oroeco_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, pol.tablename);
  END LOOP;

  -- 3. Revoca EXECUTE da PUBLIC, anon e authenticated su tutte le funzioni oroeco_*
  FOR fn IN
    SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'oroeco_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC;', fn.nspname, fn.proname, fn.args);
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM anon;', fn.nspname, fn.proname, fn.args);
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM authenticated;', fn.nspname, fn.proname, fn.args);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO service_role;', fn.nspname, fn.proname, fn.args);
  END LOOP;
END $$;
