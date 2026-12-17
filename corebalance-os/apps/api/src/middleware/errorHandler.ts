import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorEnvelope, ContractErrorCode } from '@corebalance/contracts';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: ApiErrorEnvelope = {
    ok: false,
    error: {
      code: 'NOT_FOUND',
      message: `المسار غير موجود: ${req.method} ${req.originalUrl}`,
      requestId: req.requestId,
    },
  };
  res.status(404).json(body);
};

function mapDatabaseException(msg: string): { status: number; code: ContractErrorCode; message: string } | null {
  if (msg.includes('PLAN_LIMIT_EXCEEDED')) {
    const res = msg.split(':')[1] ?? 'resource';
    return { status: 403, code: 'PLAN_LIMIT_EXCEEDED', message: `تجاوزت حد الباقة المسموح (${res}).` };
  }
  if (msg.includes('PERMISSION_DENIED')) {
    return { status: 403, code: 'PERMISSION_DENIED', message: 'لا تملك الصلاحية لتنفيذ هذا الإجراء.' };
  }
  if (msg.includes('MODULE_NOT_ENABLED')) {
    return { status: 403, code: 'MODULE_NOT_ENABLED', message: 'هذا الموديول غير مفعل في باقتك الحالية.' };
  }
  if (msg.includes('CROSS_WORKSPACE_FORBIDDEN')) {
    return { status: 403, code: 'CROSS_WORKSPACE_FORBIDDEN', message: 'محاولة وصول عبر مساحة عمل غير مصرح بها.' };
  }
  if (msg.includes('ENTITY_ACCESS_DENIED')) {
    return { status: 403, code: 'ENTITY_ACCESS_DENIED', message: 'صلاحيتك لا تشمل هذا الكيان المالي.' };
  }
  if (msg.includes('MUST_CHANGE_PASSWORD')) {
    return { status: 403, code: 'MUST_CHANGE_PASSWORD', message: 'يجب تغيير كلمة المرور أولاً.' };
  }
  if (msg.includes('LICENSE_USED')) {
    return { status: 409, code: 'LICENSE_USED', message: 'كود التفعيل مستخدم مسبقاً.' };
  }
  if (msg.includes('LICENSE_INVALID')) {
    return { status: 404, code: 'LICENSE_INVALID', message: 'كود التفعيل غير صحيح.' };
  }
  if (msg.includes('LICENSE_SUSPENDED')) {
    return { status: 403, code: 'LICENSE_SUSPENDED', message: 'الاشتراك أو الترخيص موقوف.' };
  }
  if (msg.includes('REVERSAL_ALREADY_APPLIED')) {
    return { status: 409, code: 'REVERSAL_ALREADY_APPLIED', message: 'تم عكس هذه الحركة مسبقاً.' };
  }
  return null;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    const body: ApiErrorEnvelope = {
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        requestId: req.requestId,
        details: err.details,
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const firstMsg = err.issues[0]?.message ?? 'بيانات الإدخال غير صالحة.';
    const body: ApiErrorEnvelope = {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: firstMsg,
        requestId: req.requestId,
        details: err.issues,
      },
    };
    res.status(400).json(body);
    return;
  }

  const rawMessage = err instanceof Error ? err.message : String(err);
  const mappedDb = mapDatabaseException(rawMessage);
  if (mappedDb) {
    res.status(mappedDb.status).json({
      ok: false,
      error: {
        code: mappedDb.code,
        message: mappedDb.message,
        requestId: req.requestId,
      },
    } satisfies ApiErrorEnvelope);
    return;
  }

  logger.error({ err, requestId: req.requestId, path: req.originalUrl }, 'Unhandled API error');
  res.status(500).json({
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'حدث خطأ داخلي غير متوقع في الخادم.',
      requestId: req.requestId,
    },
  } satisfies ApiErrorEnvelope);
};
