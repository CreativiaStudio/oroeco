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
