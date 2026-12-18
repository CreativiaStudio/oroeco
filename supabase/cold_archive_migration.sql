-- ==============================================================================
-- GIOIELLERIA OROECO — ARCHIVIO FREDDO CIFRATO R2 (RETENTION 90 GG SU SUPABASE)
-- ==============================================================================
-- Registro dei pacchetti mensili (analytics, scatola nera/audit, movimenti magazzino,
-- consensi cookie, carrelli abbandonati) cristallizzati e cifrati AES-256-GCM su
-- Cloudflare R2 prima della potatura automatica da Supabase (> 90 giorni).
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.oroeco_cold_archives (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset TEXT NOT NULL CHECK (
        dataset IN (
            'analytics_monthly',
            'audit_log',
            'inventory_transactions',
            'cookie_consents',
            'abandoned_carts'
        )
    ),
    period_key TEXT NOT NULL, -- YYYY-MM
    r2_key TEXT NOT NULL UNIQUE,
    encrypted BOOLEAN NOT NULL DEFAULT TRUE,
    row_count INTEGER NOT NULL DEFAULT 0,
    raw_bytes INTEGER NOT NULL DEFAULT 0,
    compressed_bytes INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL,
    summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    archived_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    pruned_at TIMESTAMPTZ,
    UNIQUE (dataset, period_key)
);

ALTER TABLE public.oroeco_cold_archives
    DROP CONSTRAINT IF EXISTS oroeco_cold_archives_dataset_check;

ALTER TABLE public.oroeco_cold_archives
    ADD CONSTRAINT oroeco_cold_archives_dataset_check CHECK (
        dataset IN (
            'analytics_monthly',
            'audit_log',
            'inventory_transactions',
            'cookie_consents',
            'abandoned_carts'
        )
    );

CREATE INDEX IF NOT EXISTS idx_oroeco_cold_archives_dataset_period
    ON public.oroeco_cold_archives (dataset, period_key DESC);
CREATE INDEX IF NOT EXISTS idx_oroeco_cold_archives_archived_at
    ON public.oroeco_cold_archives (archived_at DESC);

ALTER TABLE public.oroeco_cold_archives ENABLE ROW LEVEL SECURITY;

-- RPC di consolidamento giornaliero lossless: alza top_products a 100 / top_pages a 50
-- e NON elimina più oroeco_abandoned_carts (ora archiviati su R2 prima di qualsiasi potatura).
CREATE OR REPLACE FUNCTION public.oroeco_rollup_and_prune_analytics(p_keep_days integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_keep_days INTEGER := GREATEST(7, COALESCE(p_keep_days, 14));
  v_today_utc DATE := (NOW() AT TIME ZONE 'UTC')::date;
  v_cutoff_date DATE := v_today_utc - v_keep_days;
  v_day DATE;
  v_rolled_days INTEGER := 0;
  v_pruned_events INTEGER := 0;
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
      LIMIT 50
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
      LIMIT 100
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
      LIMIT 30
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

  RETURN jsonb_build_object(
    'rolled_days', v_rolled_days,
    'pruned_events', v_pruned_events,
    'pruned_carts', 0,
    'keep_days', v_keep_days
  );
END;
$function$;
