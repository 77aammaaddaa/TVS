-- ============================================================================
-- CoreBalance OS v5.1 — Google Sheet 4.5.0 & PMO v3.1.1 Parity Upgrade
-- Safe & Idempotent Migration (can be re-run without side effects)
-- ============================================================================

-- 1. SVE Extended Strategic/Productivity/Load Columns (SVE!Y1:AA1)
ALTER TABLE public.sve_assets
  ADD COLUMN IF NOT EXISTS moat_scalability numeric(6,2) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS prod_impact integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS mental_load integer NOT NULL DEFAULT 1;

-- 2. Expand SVE liquid_type constraint to support Audience & Unclassified (SVE!Q1)
ALTER TABLE public.sve_assets DROP CONSTRAINT IF EXISTS sve_assets_liquid_type_check;
ALTER TABLE public.sve_assets
  ADD CONSTRAINT sve_assets_liquid_type_check
  CHECK (liquid_type IN (
    'Cash', 'Visa', 'E_Wallet', 'Investment', 'Receivable',
    'Asset_Hardware', 'Asset_Digital', 'Knowledge', 'Audience', 'Unclassified'
  ));

-- 3. Goal Entity Ownership (GOAL!W3)
ALTER TABLE public.goals
  ADD COLUMN IF NOT EXISTS entity_id uuid REFERENCES public.entities(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_goals_workspace_entity
  ON public.goals (workspace_id, entity_id);
