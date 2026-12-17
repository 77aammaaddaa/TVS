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
