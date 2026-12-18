-- ==============================================================================
-- GIOIELLERIA OROECO — ARCHIVIO FREDDO CIFRATO R2 (RETENTION 90 GG SU SUPABASE)
-- ==============================================================================
-- Registro dei pacchetti mensili (analytics, scatola nera/audit, movimenti magazzino,
-- consensi cookie) cristallizzati e cifrati AES-256-GCM su Cloudflare R2 prima della
-- potatura automatica da Supabase (> 90 giorni) per rimanere entro i limiti gratuiti.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.oroeco_cold_archives (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset TEXT NOT NULL CHECK (
        dataset IN (
            'analytics_monthly',
            'audit_log',
            'inventory_transactions',
            'cookie_consents'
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

CREATE INDEX IF NOT EXISTS idx_oroeco_cold_archives_dataset_period
    ON public.oroeco_cold_archives (dataset, period_key DESC);
CREATE INDEX IF NOT EXISTS idx_oroeco_cold_archives_archived_at
    ON public.oroeco_cold_archives (archived_at DESC);

ALTER TABLE public.oroeco_cold_archives ENABLE ROW LEVEL SECURITY;
