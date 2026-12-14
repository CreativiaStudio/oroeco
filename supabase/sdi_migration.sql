-- ==============================================================================
-- GIOIELLERIA OROECO — SDI Electronic Invoicing Documents Migration (Idempotente)
-- Provider: Fattura Elettronica API v2.0 (Codice Destinatario SDI: 5NYCUR5)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.oroeco_sdi_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_doc_id INTEGER UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  environment TEXT NOT NULL DEFAULT 'test' CHECK (environment IN ('test', 'prod')),
  sdi_identificativo TEXT,
  sdi_nome_file TEXT,
  sdi_status TEXT NOT NULL DEFAULT 'PREN',
  sdi_message TEXT,
  doc_type TEXT DEFAULT 'TD01',
  invoice_number TEXT,
  invoice_date DATE,
  counterparty_name TEXT,
  counterparty_vat TEXT,
  total_amount NUMERIC(12, 2),
  xml_content TEXT,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  sale_id UUID REFERENCES public.oroeco_sales(id) ON DELETE SET NULL,
  staged_to_inventory BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_oroeco_sdi_docs_direction_created
  ON public.oroeco_sdi_documents(direction, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_oroeco_sdi_docs_sdi_id
  ON public.oroeco_sdi_documents(sdi_identificativo);
CREATE INDEX IF NOT EXISTS idx_oroeco_sdi_docs_staged
  ON public.oroeco_sdi_documents(staged_to_inventory);

ALTER TABLE public.oroeco_sdi_documents ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_oroeco_sdi_documents_updated_at ON public.oroeco_sdi_documents;
CREATE TRIGGER trg_oroeco_sdi_documents_updated_at
  BEFORE UPDATE ON public.oroeco_sdi_documents
  FOR EACH ROW EXECUTE FUNCTION oroeco_update_timestamp();
