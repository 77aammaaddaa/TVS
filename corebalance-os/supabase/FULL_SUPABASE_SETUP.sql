-- ============================================================================
-- CoreBalance OS v5.0 — Baseline Schema, Multi-Tenant RLS, & Role Grants
-- Architecture: EcoFin Pro Standards + Supabase Postgres Best Practices
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Private non-exposed helper schema (never exposed in PostgREST schemas)
CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- ============================================================================
-- 1. Platform & Multi-Tenancy Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT false,
  is_disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ADR-0004 D6: Platform Super Admins live in a dedicated trust boundary table
CREATE TABLE IF NOT EXISTS public.super_admins (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  mfa_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.plans (
  code text PRIMARY KEY CHECK (code IN ('TRIAL', 'PERSONAL', 'ENTREPRENEUR', 'ENTERPRISE', 'LIFETIME')),
  name_ar text NOT NULL,
  name_en text NOT NULL,
  price_monthly_egp numeric(18,2) NOT NULL DEFAULT 0,
  price_annual_egp numeric(18,2) NOT NULL DEFAULT 0,
  max_entities integer NOT NULL DEFAULT 3,
  max_assets integer NOT NULL DEFAULT 30,
  max_members integer NOT NULL DEFAULT 2,
  max_monthly_tx integer NOT NULL DEFAULT 500,
  enabled_modules text[] NOT NULL DEFAULT '{}',
  is_public boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  name text NOT NULL,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  base_currency text NOT NULL DEFAULT 'EGP' CHECK (base_currency IN ('EGP', 'USD', 'SAR', 'AED', 'EUR')),
  plan_code text NOT NULL DEFAULT 'TRIAL' REFERENCES public.plans(code),
  subscription_status text NOT NULL DEFAULT 'TRIALING' CHECK (subscription_status IN ('ACTIVE', 'TRIALING', 'PAST_DUE', 'SUSPENDED')),
  onboarding_completed boolean NOT NULL DEFAULT false,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'accountant', 'operator', 'viewer')),
  permissions text[] NOT NULL DEFAULT '{}',
  allowed_entity_ids uuid[] DEFAULT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON public.workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_ws ON public.workspace_members(workspace_id);

CREATE TABLE IF NOT EXISTS public.licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  license_key text NOT NULL UNIQUE,
  plan_code text NOT NULL REFERENCES public.plans(code),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'USED', 'SUSPENDED')),
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  activated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  partner_code text,
  notes text,
  activated_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  granted_by_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'success')),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.paired_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_name text NOT NULL,
  device_fingerprint text NOT NULL,
  token_hash text NOT NULL,
  last_sync_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.headless_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  label text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  last_used_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  ip_address text,
  user_agent text,
  request_id text,
  device_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_ws_created ON public.audit_logs(workspace_id, created_at DESC);

-- ============================================================================
-- 2. CoreBalance 4.5.0 Financial Domain Tables (Strictly Scoped to workspace_id)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.entity_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);

CREATE TABLE IF NOT EXISTS public.entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  group_id uuid REFERENCES public.entity_groups(id) ON DELETE SET NULL,
  code text NOT NULL,
  name text NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('Personal', 'Business')),
  currency text NOT NULL DEFAULT 'EGP',
  color text NOT NULL DEFAULT '#4f46e5',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);
CREATE INDEX IF NOT EXISTS idx_entities_ws ON public.entities(workspace_id);

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'Both' CHECK (kind IN ('Income', 'Expense', 'Both')),
  is_circulation_pass_through boolean NOT NULL DEFAULT false,
  is_charity boolean NOT NULL DEFAULT false,
  is_system_income boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name)
);

CREATE TABLE IF NOT EXISTS public.sve_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  valuation_method text NOT NULL CHECK (valuation_method IN ('Liquid', 'Investment', 'Hardware', 'Digital', 'Knowledge', 'Audience')),
  liquid_type text NOT NULL DEFAULT 'Cash',
  liquidity_tier_override text CHECK (liquidity_tier_override IN ('Cash', 'Investment_Asset', 'Illiquid')),
  sub_type text NOT NULL DEFAULT 'Cash_Wallet',
  historical_cost numeric(18,2) NOT NULL DEFAULT 0,
  replacement_cost numeric(18,2) NOT NULL DEFAULT 0,
  doc_score numeric(6,2) NOT NULL DEFAULT 0,
  transfer_score numeric(6,2) NOT NULL DEFAULT 0,
  auto_score numeric(6,2) NOT NULL DEFAULT 0,
  income_score numeric(6,2) NOT NULL DEFAULT 0,
  condition_score smallint NOT NULL DEFAULT 4 CHECK (condition_score BETWEEN 1 AND 5),
  acquisition_date date NOT NULL DEFAULT CURRENT_DATE,
  last_audit_date date,
  asset_state text NOT NULL DEFAULT 'Active' CHECK (asset_state IN ('Active', 'Sold', 'Archived', 'Usufruct')),
  ifrs_level text NOT NULL DEFAULT 'L1' CHECK (ifrs_level IN ('L1', 'L2', 'L3')),
  certainty_pct numeric(5,4) NOT NULL DEFAULT 1.0,
  expected_collection_date date,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);
CREATE INDEX IF NOT EXISTS idx_sve_assets_ws ON public.sve_assets(workspace_id);

CREATE TABLE IF NOT EXISTS public.liabilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE RESTRICT,
  code text NOT NULL,
  creditor text NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  due_date date NOT NULL,
  liabil_type text NOT NULL DEFAULT 'Debt' CHECK (liabil_type IN ('Debt', 'Commitment', 'RoSCA')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);
CREATE INDEX IF NOT EXISTS idx_liabilities_ws ON public.liabilities(workspace_id);

CREATE TABLE IF NOT EXISTS public.goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  estimated_cost numeric(18,2) NOT NULL CHECK (estimated_cost > 0),
  target_date date NOT NULL,
  priority smallint NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 9),
  domino_tier text NOT NULL DEFAULT 'D2' CHECK (domino_tier IN ('D1', 'D2', 'D3', 'D4')),
  funding_pool text NOT NULL DEFAULT 'Free_Cash' CHECK (funding_pool IN ('Free_Cash', 'Linked_Asset', 'Combined_90_Invest')),
  linked_asset_id uuid REFERENCES public.sve_assets(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Postponed', 'Completed', 'Cancelled', 'Failed')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  code text NOT NULL,
  asset_used_id uuid NOT NULL REFERENCES public.sve_assets(id) ON DELETE RESTRICT,
  to_asset_id uuid REFERENCES public.sve_assets(id) ON DELETE RESTRICT,
  trans_date date NOT NULL,
  type text NOT NULL CHECK (type IN ('Income', 'Expense', 'Transfer', 'Equity')),
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  category text NOT NULL DEFAULT '',
  liability_id uuid REFERENCES public.liabilities(id) ON DELETE SET NULL,
  goal_id uuid REFERENCES public.goals(id) ON DELETE SET NULL,
  beneficiary_entity_id uuid REFERENCES public.entities(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  attachment_url text,
  idempotency_key text,
  reversal_of_tx_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  reversed_by_tx_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'offline', 'import')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code),
  UNIQUE (workspace_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_transactions_ws_date ON public.transactions(workspace_id, trans_date DESC);

CREATE TABLE IF NOT EXISTS public.investment_holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  linked_asset_id uuid NOT NULL REFERENCES public.sve_assets(id) ON DELETE RESTRICT,
  code text NOT NULL,
  platform text NOT NULL,
  ticker text NOT NULL,
  name text NOT NULL,
  asset_class text NOT NULL CHECK (asset_class IN ('Crypto', 'US_Stock', 'EGX_Stock', 'Gold_Fund', 'Fixed_Income', 'Equity_Fund', 'Stablecoin', 'Cash')),
  currency text NOT NULL DEFAULT 'EGP',
  manual_price numeric(18,6),
  last_priced_date date,
  price_source text NOT NULL DEFAULT 'live_feed' CHECK (price_source IN ('live_feed', 'manual', 'fallback')),
  shariah_note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);

CREATE TABLE IF NOT EXISTS public.investment_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  holding_id uuid NOT NULL REFERENCES public.investment_holdings(id) ON DELETE CASCADE,
  order_date date NOT NULL,
  order_type text NOT NULL CHECK (order_type IN ('Opening', 'Buy', 'Sell', 'Dividend')),
  quantity numeric(18,8) NOT NULL CHECK (quantity > 0),
  unit_price numeric(18,6) NOT NULL CHECK (unit_price >= 0),
  fee numeric(18,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'EGP',
  amount_base_egp numeric(18,2) NOT NULL CHECK (amount_base_egp >= 0),
  cost_basis_sold_egp numeric(18,2) NOT NULL DEFAULT 0,
  idempotency_key text,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_inv_orders_ws ON public.investment_orders(workspace_id, holding_id);

CREATE TABLE IF NOT EXISTS public.budget_ceilings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  category text NOT NULL,
  monthly_ceiling numeric(18,2) NOT NULL CHECK (monthly_ceiling >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, entity_id, category)
);

CREATE TABLE IF NOT EXISTS public.forecast_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  code text NOT NULL,
  source_name text NOT NULL,
  source_type text NOT NULL DEFAULT 'Receivable' CHECK (source_type IN ('Receivable', 'Installment', 'RoSCA', 'Contract')),
  expected_date date NOT NULL,
  base_amount numeric(18,2) NOT NULL CHECK (base_amount > 0),
  certainty_pct numeric(5,4) NOT NULL DEFAULT 0.85,
  linked_asset_id uuid REFERENCES public.sve_assets(id) ON DELETE SET NULL,
  linked_category text,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);

CREATE TABLE IF NOT EXISTS public.income_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  target_monthly_income numeric(18,2) NOT NULL CHECK (target_monthly_income > 0),
  target_year integer NOT NULL,
  strategy_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wealth_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  period_month text NOT NULL,
  snapshot_date date NOT NULL,
  total_assets numeric(18,2) NOT NULL,
  total_liabilities numeric(18,2) NOT NULL,
  net_worth numeric(18,2) NOT NULL,
  liquid_cash numeric(18,2) NOT NULL,
  audit_health_pct numeric(6,2) NOT NULL,
  note text NOT NULL DEFAULT '',
  entity_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.market_rates_cache (
  id text PRIMARY KEY DEFAULT 'global',
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. Private Session & Security Helper Functions in Schema `app`
-- ============================================================================

CREATE OR REPLACE FUNCTION app.request_header(p_name text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (NULLIF(current_setting('request.headers', true), '')::jsonb ->> lower(p_name)),
    NULL
  );
$$;

CREATE OR REPLACE FUNCTION app.current_workspace_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_raw text;
BEGIN
  v_raw := app.request_header('x-workspace-id');
  IF v_raw IS NULL OR v_raw = '' THEN
    RETURN NULL;
  END IF;
  RETURN v_raw::uuid;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION app.is_workspace_member(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = (SELECT auth.uid())
      AND wm.is_active = true
  )
  OR EXISTS (
    SELECT 1
    FROM public.support_grants sg
    JOIN public.super_admins sa ON sa.auth_user_id = (SELECT auth.uid())
    WHERE sg.workspace_id = p_workspace_id
      AND sg.revoked_at IS NULL
      AND sg.expires_at > now()
  );
$$;

CREATE OR REPLACE FUNCTION app.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.super_admins sa WHERE sa.auth_user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION app.request_header(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.current_workspace_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.is_workspace_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.request_header(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app.current_workspace_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app.is_workspace_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app.is_super_admin() TO authenticated, service_role;

-- ============================================================================
-- 4. Enable RLS & Explicit Policies on Every Table in `public`
--    (Zero deprecated auth.role(); always TO authenticated + USING + WITH CHECK)
-- ============================================================================

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.super_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paired_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.headless_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sve_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investment_holdings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_ceilings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecast_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.income_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wealth_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_rates_cache ENABLE ROW LEVEL SECURITY;

-- User Profiles
CREATE POLICY user_profiles_self_select ON public.user_profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id OR app.is_super_admin());

CREATE POLICY user_profiles_self_update ON public.user_profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- Super Admins
CREATE POLICY super_admins_self_select ON public.super_admins
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = auth_user_id);

-- Public Catalog Plans & Market Cache & Active Announcements
CREATE POLICY plans_read_all ON public.plans
  FOR SELECT TO anon, authenticated
  USING (is_public = true OR app.is_super_admin());

CREATE POLICY market_rates_read_all ON public.market_rates_cache
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY market_rates_write_auth ON public.market_rates_cache
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY announcements_read_active ON public.announcements
  FOR SELECT TO authenticated
  USING (is_active = true OR app.is_super_admin());

CREATE POLICY announcements_super_admin_all ON public.announcements
  FOR ALL TO authenticated
  USING (app.is_super_admin())
  WITH CHECK (app.is_super_admin());

-- Workspaces & Members
CREATE POLICY workspaces_member_select ON public.workspaces
  FOR SELECT TO authenticated
  USING (app.is_workspace_member(id) OR app.is_super_admin());

CREATE POLICY workspaces_auth_insert ON public.workspaces
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = owner_user_id);

CREATE POLICY workspaces_member_update ON public.workspaces
  FOR UPDATE TO authenticated
  USING (app.is_workspace_member(id) OR app.is_super_admin())
  WITH CHECK (app.is_workspace_member(id) OR app.is_super_admin());

CREATE POLICY workspace_members_select ON public.workspace_members
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR app.is_workspace_member(workspace_id) OR app.is_super_admin());

CREATE POLICY workspace_members_manage_insert ON public.workspace_members
  FOR INSERT TO authenticated
  WITH CHECK (
    app.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.workspaces w
      WHERE w.id = workspace_id AND w.owner_user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.workspace_members wm
      WHERE wm.workspace_id = workspace_id
        AND wm.user_id = (SELECT auth.uid())
        AND wm.is_active = true
        AND wm.role IN ('owner', 'admin')
    )
  );

CREATE POLICY workspace_members_manage_update ON public.workspace_members
  FOR UPDATE TO authenticated
  USING (
    app.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.workspace_members wm
      WHERE wm.workspace_id = workspace_id
        AND wm.user_id = (SELECT auth.uid())
        AND wm.is_active = true
        AND wm.role IN ('owner', 'admin')
    )
  )
  WITH CHECK (
    app.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.workspace_members wm
      WHERE wm.workspace_id = workspace_id
        AND wm.user_id = (SELECT auth.uid())
        AND wm.is_active = true
        AND wm.role IN ('owner', 'admin')
    )
  );

-- Licenses (Super Admin only for listing; activation runs via atomic RPC)
CREATE POLICY licenses_super_admin_all ON public.licenses
  FOR ALL TO authenticated
  USING (app.is_super_admin())
  WITH CHECK (app.is_super_admin());

-- Macro for all workspace-scoped operational tables (SELECT/INSERT/UPDATE/DELETE)
DO $$
DECLARE
  t text;
  ws_tables text[] := ARRAY[
    'support_grants',
    'paired_devices',
    'headless_api_keys',
    'audit_logs',
    'entity_groups',
    'entities',
    'categories',
    'sve_assets',
    'liabilities',
    'goals',
    'transactions',
    'investment_holdings',
    'investment_orders',
    'budget_ceilings',
    'forecast_items',
    'income_milestones',
    'wealth_snapshots'
  ];
BEGIN
  FOREACH t IN ARRAY ws_tables LOOP
    EXECUTE format(
      'CREATE POLICY %I_ws_select ON public.%I FOR SELECT TO authenticated USING (app.is_workspace_member(workspace_id));',
      t, t
    );
    IF t <> 'audit_logs' THEN
      EXECUTE format(
        'CREATE POLICY %I_ws_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (app.is_workspace_member(workspace_id));',
        t, t
      );
      EXECUTE format(
        'CREATE POLICY %I_ws_update ON public.%I FOR UPDATE TO authenticated USING (app.is_workspace_member(workspace_id)) WITH CHECK (app.is_workspace_member(workspace_id));',
        t, t
      );
      EXECUTE format(
        'CREATE POLICY %I_ws_delete ON public.%I FOR DELETE TO authenticated USING (app.is_workspace_member(workspace_id));',
        t, t
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 5. Plan Limits Enforcement Triggers (Database-level EcoFin Pro Rule)
-- ============================================================================

CREATE OR REPLACE FUNCTION app.enforce_plan_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_plan public.plans%ROWTYPE;
  v_count integer;
BEGIN
  SELECT p.* INTO v_plan
  FROM public.workspaces w
  JOIN public.plans p ON p.code = w.plan_code
  WHERE w.id = NEW.workspace_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLAN_NOT_FOUND';
  END IF;

  IF TG_TABLE_NAME = 'entities' THEN
    SELECT count(*) INTO v_count FROM public.entities WHERE workspace_id = NEW.workspace_id;
    IF v_count >= v_plan.max_entities THEN
      RAISE EXCEPTION 'PLAN_LIMIT_EXCEEDED:entities';
    END IF;
  ELSIF TG_TABLE_NAME = 'sve_assets' THEN
    SELECT count(*) INTO v_count FROM public.sve_assets WHERE workspace_id = NEW.workspace_id;
    IF v_count >= v_plan.max_assets THEN
      RAISE EXCEPTION 'PLAN_LIMIT_EXCEEDED:assets';
    END IF;
  ELSIF TG_TABLE_NAME = 'workspace_members' THEN
    SELECT count(*) INTO v_count FROM public.workspace_members WHERE workspace_id = NEW.workspace_id AND is_active = true;
    IF v_count >= v_plan.max_members THEN
      RAISE EXCEPTION 'PLAN_LIMIT_EXCEEDED:members';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_limit_entities ON public.entities;
CREATE TRIGGER trg_limit_entities
  BEFORE INSERT ON public.entities
  FOR EACH ROW EXECUTE FUNCTION app.enforce_plan_limits();

DROP TRIGGER IF EXISTS trg_limit_assets ON public.sve_assets;
CREATE TRIGGER trg_limit_assets
  BEFORE INSERT ON public.sve_assets
  FOR EACH ROW EXECUTE FUNCTION app.enforce_plan_limits();

DROP TRIGGER IF EXISTS trg_limit_members ON public.workspace_members;
CREATE TRIGGER trg_limit_members
  BEFORE INSERT ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION app.enforce_plan_limits();

-- Explicit Table Grants for PostgREST Data API (RLS still filters every row!)
GRANT SELECT ON public.plans TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;


-- ============================================================================
-- CoreBalance OS v5.0 — Atomic SECURITY DEFINER RPCs & Audit Writers
-- All functions set `search_path = ''`, check `auth.uid()`, permissions,
-- modules, row locks (`FOR UPDATE`), idempotency keys, and write audit rows.
-- ============================================================================

CREATE OR REPLACE FUNCTION app.write_audit(
  p_workspace_id uuid,
  p_action text,
  p_resource_type text,
  p_resource_id text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text := '';
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT COALESCE(up.email, '') INTO v_email
    FROM public.user_profiles up
    WHERE up.user_id = v_uid;
  END IF;

  INSERT INTO public.audit_logs (
    workspace_id,
    actor_user_id,
    actor_email,
    action,
    resource_type,
    resource_id,
    ip_address,
    user_agent,
    request_id,
    device_id,
    metadata
  ) VALUES (
    p_workspace_id,
    v_uid,
    v_email,
    p_action,
    p_resource_type,
    p_resource_id,
    app.request_header('x-forwarded-for'),
    app.request_header('user-agent'),
    app.request_header('x-request-id'),
    app.request_header('x-device-id'),
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION app.require_permission(p_permission text)
RETURNS public.workspace_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ws uuid := app.current_workspace_id();
  v_must_change boolean := false;
  v_member public.workspace_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT up.must_change_password INTO v_must_change
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  IF COALESCE(v_must_change, false) THEN
    RAISE EXCEPTION 'MUST_CHANGE_PASSWORD';
  END IF;

  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_REQUIRED';
  END IF;

  SELECT * INTO v_member
  FROM public.workspace_members wm
  WHERE wm.workspace_id = v_ws
    AND wm.user_id = v_uid
    AND wm.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CROSS_WORKSPACE_FORBIDDEN';
  END IF;

  IF v_member.role <> 'owner' AND NOT (p_permission = ANY(v_member.permissions)) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED:%', p_permission;
  END IF;

  RETURN v_member;
END;
$$;

CREATE OR REPLACE FUNCTION app.require_module(p_module text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ws uuid := app.current_workspace_id();
  v_enabled text[];
  v_status text;
BEGIN
  SELECT p.enabled_modules, w.subscription_status
  INTO v_enabled, v_status
  FROM public.workspaces w
  JOIN public.plans p ON p.code = w.plan_code
  WHERE w.id = v_ws;

  IF v_status = 'SUSPENDED' THEN
    RAISE EXCEPTION 'LICENSE_SUSPENDED';
  END IF;

  IF NOT (p_module = ANY(v_enabled)) THEN
    RAISE EXCEPTION 'MODULE_NOT_ENABLED:%', p_module;
  END IF;
END;
$$;

-- ============================================================================
-- Atomic License Activation RPC (ADR-0004 D4: SELECT ... FOR UPDATE, zero TOCTOU)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.activate_workspace_license(
  p_license_key text,
  p_workspace_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_lic public.licenses%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = v_uid
      AND wm.role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED:subscription.manage';
  END IF;

  SELECT * INTO v_lic
  FROM public.licenses l
  WHERE l.license_key = upper(trim(p_license_key))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LICENSE_INVALID';
  END IF;

  IF v_lic.status = 'USED' THEN
    RAISE EXCEPTION 'LICENSE_USED';
  END IF;

  IF v_lic.status = 'SUSPENDED' THEN
    RAISE EXCEPTION 'LICENSE_SUSPENDED';
  END IF;

  UPDATE public.licenses
  SET status = 'USED',
      workspace_id = p_workspace_id,
      activated_by = v_uid,
      activated_at = now()
  WHERE id = v_lic.id;

  UPDATE public.workspaces
  SET plan_code = v_lic.plan_code,
      subscription_status = 'ACTIVE',
      updated_at = now()
  WHERE id = p_workspace_id;

  PERFORM app.write_audit(
    p_workspace_id,
    'license.activated',
    'license',
    v_lic.id::text,
    jsonb_build_object('plan_code', v_lic.plan_code)
  );

  RETURN jsonb_build_object(
    'workspace_id', p_workspace_id,
    'plan_code', v_lic.plan_code,
    'status', 'ACTIVE'
  );
END;
$$;

-- ============================================================================
-- Atomic Ledger Transaction Posting RPC (Idempotent + Cross-Workspace & Entity Checks)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.post_ledger_transaction(
  p_asset_used_id uuid,
  p_to_asset_id uuid,
  p_trans_date date,
  p_type text,
  p_amount numeric,
  p_category text,
  p_liability_id uuid DEFAULT NULL,
  p_goal_id uuid DEFAULT NULL,
  p_beneficiary_entity_id uuid DEFAULT NULL,
  p_note text DEFAULT '',
  p_attachment_url text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_source text DEFAULT 'web'
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.workspace_members;
  v_ws uuid;
  v_existing public.transactions;
  v_src_asset public.sve_assets;
  v_dst_asset public.sve_assets;
  v_next_seq integer;
  v_code text;
  v_inserted public.transactions;
BEGIN
  v_member := app.require_permission('ledger.write');
  PERFORM app.require_module('core_ledger');
  v_ws := v_member.workspace_id;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT * INTO v_existing
    FROM public.transactions t
    WHERE t.workspace_id = v_ws AND t.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- Verify source asset belongs to caller's workspace & allowed entities
  SELECT * INTO v_src_asset
  FROM public.sve_assets a
  WHERE a.id = p_asset_used_id AND a.workspace_id = v_ws
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CROSS_WORKSPACE_FORBIDDEN:asset_used_id';
  END IF;

  IF v_member.allowed_entity_ids IS NOT NULL AND NOT (v_src_asset.entity_id = ANY(v_member.allowed_entity_ids)) THEN
    RAISE EXCEPTION 'ENTITY_ACCESS_DENIED';
  END IF;

  IF p_type = 'Transfer' THEN
    IF p_to_asset_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_ERROR:to_asset_required';
    END IF;
    SELECT * INTO v_dst_asset
    FROM public.sve_assets a
    WHERE a.id = p_to_asset_id AND a.workspace_id = v_ws
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'CROSS_WORKSPACE_FORBIDDEN:to_asset_id';
    END IF;
  END IF;

  -- Generate sequential transaction code T0001..T9999 safely
  PERFORM pg_advisory_xact_lock(hashtext('tx_seq_' || v_ws::text));
  SELECT COALESCE(count(*), 0) + 1 INTO v_next_seq
  FROM public.transactions t
  WHERE t.workspace_id = v_ws;
  v_code := 'T' || lpad(v_next_seq::text, 4, '0');

  INSERT INTO public.transactions (
    workspace_id,
    code,
    asset_used_id,
    to_asset_id,
    trans_date,
    type,
    amount,
    category,
    liability_id,
    goal_id,
    beneficiary_entity_id,
    note,
    attachment_url,
    idempotency_key,
    source
  ) VALUES (
    v_ws,
    v_code,
    p_asset_used_id,
    p_to_asset_id,
    p_trans_date,
    p_type,
    p_amount,
    COALESCE(p_category, ''),
    p_liability_id,
    p_goal_id,
    p_beneficiary_entity_id,
    COALESCE(p_note, ''),
    p_attachment_url,
    NULLIF(p_idempotency_key, ''),
    COALESCE(p_source, 'web')
  )
  RETURNING * INTO v_inserted;

  PERFORM app.write_audit(
    v_ws,
    'ledger.transaction_posted',
    'transaction',
    v_inserted.id::text,
    jsonb_build_object('code', v_code, 'type', p_type, 'amount', p_amount)
  );

  RETURN v_inserted;
END;
$$;

-- ============================================================================
-- Atomic Reversal RPC (EcoFin Pro Invariant #6: Never silently delete issued tx)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reverse_ledger_transaction(
  p_tx_id uuid,
  p_reason text DEFAULT 'قيد عكسي لتصحيح حركة'
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.workspace_members;
  v_ws uuid;
  v_orig public.transactions;
  v_rev_type text;
  v_src uuid;
  v_dst uuid;
  v_rev public.transactions;
BEGIN
  v_member := app.require_permission('ledger.reverse');
  v_ws := v_member.workspace_id;

  SELECT * INTO v_orig
  FROM public.transactions t
  WHERE t.id = p_tx_id AND t.workspace_id = v_ws
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF v_orig.reversed_by_tx_id IS NOT NULL OR v_orig.reversal_of_tx_id IS NOT NULL THEN
    RAISE EXCEPTION 'REVERSAL_ALREADY_APPLIED';
  END IF;

  IF v_orig.type = 'Income' THEN
    v_rev_type := 'Expense';
    v_src := v_orig.asset_used_id;
    v_dst := NULL;
  ELSIF v_orig.type = 'Expense' THEN
    v_rev_type := 'Income';
    v_src := v_orig.asset_used_id;
    v_dst := NULL;
  ELSIF v_orig.type = 'Transfer' THEN
    v_rev_type := 'Transfer';
    v_src := v_orig.to_asset_id;
    v_dst := v_orig.asset_used_id;
  ELSE
    v_rev_type := 'Income';
    v_src := v_orig.asset_used_id;
    v_dst := NULL;
  END IF;

  v_rev := public.post_ledger_transaction(
    v_src,
    v_dst,
    CURRENT_DATE,
    v_rev_type,
    v_orig.amount,
    v_orig.category,
    NULL,
    NULL,
    v_orig.beneficiary_entity_id,
    '🔄 عكس ' || v_orig.code || ': ' || COALESCE(p_reason, ''),
    NULL,
    'rev-' || v_orig.id::text,
    'web'
  );

  UPDATE public.transactions SET reversal_of_tx_id = v_orig.id WHERE id = v_rev.id;
  UPDATE public.transactions SET reversed_by_tx_id = v_rev.id WHERE id = v_orig.id;

  PERFORM app.write_audit(
    v_ws,
    'ledger.transaction_reversed',
    'transaction',
    v_orig.id::text,
    jsonb_build_object('reversal_tx_id', v_rev.id, 'reason', p_reason)
  );

  RETURN v_rev;
END;
$$;

-- ============================================================================
-- Offline Batch Sync Processor (`app.offline_process` — EcoFin Pro Offline Rule)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.offline_process_batch(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.workspace_members;
  v_item jsonb;
  v_posted integer := 0;
BEGIN
  v_member := app.require_permission('offline.sync');
  PERFORM app.require_module('offline_sync');

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
    PERFORM public.post_ledger_transaction(
      (v_item ->> 'assetUsedId')::uuid,
      NULLIF(v_item ->> 'toAssetId', '')::uuid,
      (v_item ->> 'transDate')::date,
      v_item ->> 'type',
      (v_item ->> 'amount')::numeric,
      COALESCE(v_item ->> 'category', ''),
      NULLIF(v_item ->> 'liabilityId', '')::uuid,
      NULLIF(v_item ->> 'goalId', '')::uuid,
      NULLIF(v_item ->> 'beneficiaryEntityId', '')::uuid,
      COALESCE(v_item ->> 'note', ''),
      NULL,
      v_item ->> 'idempotencyKey',
      'offline'
    );
    v_posted := v_posted + 1;
  END LOOP;

  RETURN jsonb_build_object('processed', v_posted);
END;
$$;

-- ============================================================================
-- Factory Reset Workspace RPC (Commercial Testing & Clean Onboarding Flow)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.factory_reset_workspace()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.workspace_members;
  v_ws uuid;
BEGIN
  v_member := app.require_permission('migration.manage');
  v_ws := v_member.workspace_id;

  DELETE FROM public.investment_orders WHERE workspace_id = v_ws;
  DELETE FROM public.investment_holdings WHERE workspace_id = v_ws;
  DELETE FROM public.transactions WHERE workspace_id = v_ws;
  DELETE FROM public.budget_ceilings WHERE workspace_id = v_ws;
  DELETE FROM public.forecast_items WHERE workspace_id = v_ws;
  DELETE FROM public.income_milestones WHERE workspace_id = v_ws;
  DELETE FROM public.goals WHERE workspace_id = v_ws;
  DELETE FROM public.liabilities WHERE workspace_id = v_ws;
  DELETE FROM public.sve_assets WHERE workspace_id = v_ws;
  DELETE FROM public.entities WHERE workspace_id = v_ws;
  DELETE FROM public.entity_groups WHERE workspace_id = v_ws;

  INSERT INTO public.entities (workspace_id, code, name, entity_type, currency, color)
  SELECT w.id, 'PERSONAL', 'الذمة الشخصية', 'Personal', w.base_currency, '#2563eb'
  FROM public.workspaces w WHERE w.id = v_ws;

  PERFORM app.write_audit(v_ws, 'workspace.factory_reset', 'workspace', v_ws::text, '{}'::jsonb);

  RETURN jsonb_build_object('reset', true, 'workspace_id', v_ws);
END;
$$;

-- ============================================================================
-- Scoped Audit Writer RPC for Authenticated Service Calls
-- ============================================================================

CREATE OR REPLACE FUNCTION public.write_workspace_audit(
  p_workspace_id uuid,
  p_action text,
  p_resource_type text,
  p_resource_id text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_workspace_id IS NOT NULL
     AND NOT app.is_workspace_member(p_workspace_id)
     AND NOT app.is_super_admin() THEN
    RAISE EXCEPTION 'CROSS_WORKSPACE_FORBIDDEN';
  END IF;

  PERFORM app.write_audit(p_workspace_id, p_action, p_resource_type, p_resource_id, p_metadata);
END;
$$;

-- Security Grants: Revoke PUBLIC/anon on all SECURITY DEFINER functions!
REVOKE ALL ON FUNCTION app.write_audit(uuid, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.require_permission(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.require_module(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.write_workspace_audit(uuid, text, text, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.activate_workspace_license(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_ledger_transaction(uuid, uuid, date, text, numeric, text, uuid, uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reverse_ledger_transaction(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.offline_process_batch(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.factory_reset_workspace() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.write_workspace_audit(uuid, text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.activate_workspace_license(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_ledger_transaction(uuid, uuid, date, text, numeric, text, uuid, uuid, uuid, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_ledger_transaction(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.offline_process_batch(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.factory_reset_workspace() TO authenticated;


-- ============================================================================
-- Seed SaaS Plan Catalog (CoreBalance OS v5.0)
-- ============================================================================

INSERT INTO public.plans (
  code, name_ar, name_en, price_monthly_egp, price_annual_egp,
  max_entities, max_assets, max_members, max_monthly_tx, enabled_modules, is_public
) VALUES
  (
    'TRIAL', 'تجريبية مجانية (14 يوم)', '14-Day Free Trial', 0, 0,
    3, 25, 2, 300,
    ARRAY['core_ledger','sve_engine','investments_live','financial_statements','budget_control','goals_waterfall','cashflow_forecast','executive_dash','audit_inspector','headless_api','offline_sync','team_rbac','migration_studio'],
    true
  ),
  (
    'PERSONAL', 'الأفراد والادخار الذكي', 'Personal Wealth', 199, 1990,
    2, 30, 2, 1000,
    ARRAY['core_ledger','sve_engine','investments_live','financial_statements','budget_control','goals_waterfall','executive_dash','audit_inspector','migration_studio'],
    true
  ),
  (
    'ENTREPRENEUR', 'رواد الأعمال وتعدد الكيانات', 'Entrepreneur Multi-Entity', 499, 4990,
    10, 150, 10, 10000,
    ARRAY['core_ledger','sve_engine','investments_live','financial_statements','budget_control','goals_waterfall','cashflow_forecast','executive_dash','audit_inspector','headless_api','offline_sync','team_rbac','migration_studio'],
    true
  ),
  (
    'ENTERPRISE', 'الشركات القابضة والمكاتب العائلية', 'Holding & Family Office', 1299, 12990,
    100, 2000, 50, 100000,
    ARRAY['core_ledger','sve_engine','investments_live','financial_statements','budget_control','goals_waterfall','cashflow_forecast','executive_dash','audit_inspector','headless_api','offline_sync','team_rbac','migration_studio'],
    true
  ),
  (
    'LIFETIME', 'ترخيص مدى الحياة (المؤسسون)', 'Founder Lifetime License', 0, 0,
    100, 2000, 50, 100000,
    ARRAY['core_ledger','sve_engine','investments_live','financial_statements','budget_control','goals_waterfall','cashflow_forecast','executive_dash','audit_inspector','headless_api','offline_sync','team_rbac','migration_studio'],
    false
  )
ON CONFLICT (code) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  name_en = EXCLUDED.name_en,
  price_monthly_egp = EXCLUDED.price_monthly_egp,
  price_annual_egp = EXCLUDED.price_annual_egp,
  max_entities = EXCLUDED.max_entities,
  max_assets = EXCLUDED.max_assets,
  max_members = EXCLUDED.max_members,
  max_monthly_tx = EXCLUDED.max_monthly_tx,
  enabled_modules = EXCLUDED.enabled_modules;

-- ============================================================================
-- Seed Initial Commercial Licenses & Platform Welcome Announcement
-- ============================================================================

INSERT INTO public.licenses (license_key, plan_code, status, partner_code, notes)
VALUES
  ('CBOS-FOUNDER-2026-PRO1', 'LIFETIME', 'ACTIVE', 'DIRECT', 'ترخيص مؤسسين مدى الحياة جاهز للتجربة'),
  ('CBOS-ENTR-2026-DEMO', 'ENTREPRENEUR', 'ACTIVE', 'TVS', 'باقة رواد الأعمال وتعدد الكيانات')
ON CONFLICT (license_key) DO NOTHING;

INSERT INTO public.announcements (id, title, body, severity, is_active)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'مرحباً بك في منصة CoreBalance OS v5.1 التجارية',
  'تم تفعيل محرك التقييم الذكي SVE 4.5 ومركز الرقابة المالي بـ 29 فحصاً لحظياً وتزامن كامل مع تحديثات الشيت (EQTY/GOAL/FLOW/INV_SNAP) على Supabase PostgreSQL.',
  'info',
  true
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- v5.1 Sheet Parity Upgrades (SVE!Y:AA, SVE!Q1, GOAL!W3)
-- ============================================================================
ALTER TABLE public.sve_assets
  ADD COLUMN IF NOT EXISTS moat_scalability numeric(6,2) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS prod_impact integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS mental_load integer NOT NULL DEFAULT 1;

ALTER TABLE public.sve_assets DROP CONSTRAINT IF EXISTS sve_assets_liquid_type_check;
ALTER TABLE public.sve_assets
  ADD CONSTRAINT sve_assets_liquid_type_check
  CHECK (liquid_type IN (
    'Cash', 'Visa', 'E_Wallet', 'Investment', 'Receivable',
    'Asset_Hardware', 'Asset_Digital', 'Knowledge', 'Audience', 'Unclassified'
  ));

ALTER TABLE public.goals
  ADD COLUMN IF NOT EXISTS entity_id uuid REFERENCES public.entities(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_goals_workspace_entity
  ON public.goals (workspace_id, entity_id);

