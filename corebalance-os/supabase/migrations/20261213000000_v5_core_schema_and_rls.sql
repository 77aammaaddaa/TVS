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
