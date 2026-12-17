# CoreBalance OS v5.0 — Multi-Tenant Cloud Financial Platform

منصة التشغيل المالي متعدد الكيانات وإدارة الثروات (**Multi-Tenant SaaS**)، مبنية بنفس المواصفات الهندسية والخدمات السحابية لمنصة **EcoFin Pro** وبمطابقة كاملة لكافة موديولات ومحركات شيت **CoreBalance 4.5.0** (الـ 13 موديولاً المالي + 26 فحص تدقيق لحظي + 8 خدمات منصة سحابية).

## هيكل الـ Monorepo القابل للتوسع

- `packages/contracts` (`@corebalance/contracts`): عقود `Zod` الموحدة، صلاحيات `RBAC`، الباقات، ومحركات الحساب العشري النقية (`big.js`).
- `supabase/migrations`: مخطط PostgreSQL 15+ الكامل، سياسات عزل المستأجرين `RLS`، حدود الباقات بالـ `Triggers`، والدوال الذرية `SECURITY DEFINER` (`post_ledger_transaction`, `reverse_ledger_transaction`, `activate_workspace_license`, `offline_process_batch`, `factory_reset_workspace`).
- `apps/api` (`@corebalance/api`): خادم Express 4 + TypeScript بعملاء Supabase الثلاثة (`supabaseForRequest`, `createAuthClient`, `supabaseAdmin`)، حارس `noClientOrg`، وسجل المسارات `mountRouter`.
- `apps/web` (`@corebalance/web`): تطبيق الويب المتجاوب (React + TypeScript + Vite + Tailwind + TanStack Query + طابور الأوفلاين Dexie + دعم ثنائي اللغة RTL/LTR).

## التشغيل السريع

```powershell
cd c:\Users\ELJOK\Documents\mk7x\tvs\corebalance-os
npm install
copy .env.example .env

# تشغيل الخادم الخلفي (المنفذ 3002)
npm run dev:api

# في نافذة أخرى: تشغيل واجهة الويب (المنفذ 5173)
npm run dev:web
```

## ربط مشروع Supabase السحابي الجديد

1. أنشئ مشروعاً جديداً في `https://supabase.com/dashboard`.
2. من **SQL Editor** نفّذ بالترتيب:
   - `supabase/migrations/20261213000000_v5_core_schema_and_rls.sql`
   - `supabase/migrations/20261213000001_v5_security_definer_rpcs.sql`
   - `supabase/seed/01_plans_and_demo.sql`
3. ضع `SUPABASE_URL` و `SUPABASE_ANON_KEY` و `SUPABASE_SERVICE_ROLE_KEY` في ملف `.env`، وسيتحول الخادم تلقائياً من مخزن التطوير المحلي متعدد المستخدمين إلى `supabase_postgres_rls`.

## فحص الأنواع والاختبارات والبناء

```powershell
npm run typecheck
npm test
npm run build
```
