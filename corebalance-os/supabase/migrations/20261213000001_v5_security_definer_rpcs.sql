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
