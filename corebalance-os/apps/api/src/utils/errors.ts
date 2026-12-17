import type { ContractErrorCode } from '@corebalance/contracts';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ContractErrorCode;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: ContractErrorCode,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  invalidCredentials: () =>
    new AppError(401, 'INVALID_CREDENTIALS', 'بيانات الدخول غير صحيحة.'),
  accountDisabled: () =>
    new AppError(403, 'ACCOUNT_DISABLED', 'تم تعطيل هذا الحساب. تواصل مع إدارة المنصة.'),
  unauthorized: (msg = 'يرجى تسجيل الدخول للمتابعة.') =>
    new AppError(401, 'UNAUTHORIZED', msg),
  mustChangePassword: () =>
    new AppError(403, 'MUST_CHANGE_PASSWORD', 'يجب تغيير كلمة المرور المؤقتة قبل المتابعة.'),
  workspaceRequired: () =>
    new AppError(400, 'WORKSPACE_REQUIRED', 'يرجى تحديد مساحة العمل النشطة عبر x-workspace-id.'),
  clientOrgForbidden: () =>
    new AppError(
      400,
      'CLIENT_ORG_FORBIDDEN',
      'يُحظر إرسال معرف المساحة في جسم الطلب أو الاستعلام؛ يُحسم من الجلسة فقط.',
    ),
  crossWorkspace: () =>
    new AppError(403, 'CROSS_WORKSPACE_FORBIDDEN', 'غير مصرح بالوصول إلى بيانات مساحة عمل أخرى.'),
  entityIsolation: (msg: string) =>
    new AppError(422, 'ENTITY_ISOLATION_VIOLATION', msg),
  entityAccessDenied: () =>
    new AppError(403, 'ENTITY_ACCESS_DENIED', 'صلاحيتك مقيدة ولا تشمل هذا الكيان المالي.'),
  permissionDenied: (perm: string) =>
    new AppError(403, 'PERMISSION_DENIED', `لا تملك الصلاحية المطلوبة (${perm}).`),
  moduleNotEnabled: (mod: string) =>
    new AppError(403, 'MODULE_NOT_ENABLED', `هذا الموديول (${mod}) غير مفعل في باقتك الحالية.`),
  planLimitExceeded: (resource: string) =>
    new AppError(403, 'PLAN_LIMIT_EXCEEDED', `تجاوزت الحد الأقصى المسموح به في باقتك (${resource}).`),
  superAdminRequired: () =>
    new AppError(403, 'SUPER_ADMIN_REQUIRED', 'هذه الواجهة مخصصة لمشرفي المنصة فقط.'),
  licenseInvalid: () =>
    new AppError(404, 'LICENSE_INVALID', 'كود التفعيل غير صالح.'),
  licenseUsed: () =>
    new AppError(409, 'LICENSE_USED', 'كود التفعيل مستخدم مسبقاً.'),
  licenseSuspended: () =>
    new AppError(403, 'LICENSE_SUSPENDED', 'الترخيص أو الاشتراك موقوف حالياً.'),
  notFound: (msg = 'العنصر المطلوب غير موجود.') =>
    new AppError(404, 'NOT_FOUND', msg),
  validation: (msg: string, details?: unknown) =>
    new AppError(400, 'VALIDATION_ERROR', msg, details),
};
