-- ==============================================================================
-- GIOIELLERIA OROECO — Finalizzazione Fatturazione SDI, Fornitori & Archivio Danea
-- ==============================================================================

-- 1. Estensione tabella documenti SDI (sorgente Danea + esteri + allegati privati)
ALTER TABLE public.oroeco_sdi_documents
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'sdi_api',
  ADD COLUMN IF NOT EXISTS counterparty_country TEXT DEFAULT 'IT',
  ADD COLUMN IF NOT EXISTS linked_doc_number TEXT,
  ADD COLUMN IF NOT EXISTS linked_doc_date DATE,
  ADD COLUMN IF NOT EXISTS attachment_storage_path TEXT,
  ADD COLUMN IF NOT EXISTS attachment_filename TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_oroeco_sdi_docs_source_file
  ON public.oroeco_sdi_documents(source, sdi_nome_file)
  WHERE sdi_nome_file IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_oroeco_sdi_docs_date_type
  ON public.oroeco_sdi_documents(invoice_date DESC, doc_type);

-- 2. Rubrica Fornitori (Italiani + Esteri TD17/TD18/TD19)
CREATE TABLE IF NOT EXISTS public.oroeco_suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  danea_code TEXT,
  name TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'IT',
  vat_number TEXT,
  fiscal_code TEXT,
  address TEXT,
  postal_code TEXT,
  city TEXT,
  province TEXT,
  sdi_code TEXT,
  pec TEXT,
  email TEXT,
  phone TEXT,
  is_foreign BOOLEAN NOT NULL DEFAULT false,
  default_td_type TEXT CHECK (default_td_type IS NULL OR default_td_type IN ('TD16', 'TD17', 'TD18', 'TD19')),
  default_vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 22.00,
  regime_fiscale TEXT DEFAULT 'RF18',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_oroeco_suppliers_country_vat
  ON public.oroeco_suppliers(country_code, vat_number)
  WHERE vat_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_oroeco_suppliers_foreign
  ON public.oroeco_suppliers(is_foreign, name);

ALTER TABLE public.oroeco_suppliers ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_oroeco_suppliers_updated_at ON public.oroeco_suppliers;
CREATE TRIGGER trg_oroeco_suppliers_updated_at
  BEFORE UPDATE ON public.oroeco_suppliers
  FOR EACH ROW EXECUTE FUNCTION oroeco_update_timestamp();

-- 3. Indice Archivio Fiscale Privato (Delega Conservazione, Backup .bef, XML ZIP, Excel, PDF Esteri)
CREATE TABLE IF NOT EXISTS public.oroeco_fiscal_archives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('delega_conservazione', 'backup_danea', 'xml_zip', 'anagrafiche_excel', 'foreign_pdf')),
  title TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  item_count INTEGER,
  year_label TEXT,
  sha256 TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_oroeco_fiscal_archives_cat
  ON public.oroeco_fiscal_archives(category, created_at DESC);

ALTER TABLE public.oroeco_fiscal_archives ENABLE ROW LEVEL SECURITY;
