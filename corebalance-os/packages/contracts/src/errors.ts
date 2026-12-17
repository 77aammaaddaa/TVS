export const CONTRACT_ERROR_CODES = [
  'INVALID_CREDENTIALS',
  'ACCOUNT_DISABLED',
  'MUST_CHANGE_PASSWORD',
  'UNAUTHORIZED',
  'WORKSPACE_REQUIRED',
  'CLIENT_ORG_FORBIDDEN',
  'CROSS_WORKSPACE_FORBIDDEN',
  'ENTITY_ISOLATION_VIOLATION',
  'ENTITY_ACCESS_DENIED',
  'PERMISSION_DENIED',
  'MODULE_NOT_ENABLED',
  'PLAN_LIMIT_EXCEEDED',
  'SUPER_ADMIN_REQUIRED',
  'MFA_REQUIRED',
  'LICENSE_INVALID',
  'LICENSE_USED',
  'LICENSE_SUSPENDED',
  'DUPLICATE_IDEMPOTENCY',
  'REVERSAL_ALREADY_APPLIED',
  'SUPPORT_ACCESS_EXPIRED',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const;

export type ContractErrorCode = (typeof CONTRACT_ERROR_CODES)[number];

export interface ApiErrorEnvelope {
  ok: false;
  error: {
    code: ContractErrorCode;
    message: string;
    requestId?: string;
    details?: unknown;
  };
}

export interface ApiSuccessEnvelope<T> {
  ok: true;
  data: T;
  requestId?: string;
}
