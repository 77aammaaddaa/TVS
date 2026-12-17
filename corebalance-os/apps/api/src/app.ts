import express from 'express';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { noClientOrg } from './middleware/noClientOrg.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import {
  corsAllowListMiddleware,
  securityHeadersMiddleware,
} from './middleware/security.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { headlessRouter } from './routes/headless.js';
import { healthRouter, publicRouter } from './routes/health.js';
import { platformServicesRouter } from './routes/platformServices.js';
import { mountRouter } from './routes/registry.js';
import { workbookRouter } from './routes/workbook.js';
import { getEnv } from './utils/env.js';

export function createApp() {
  const env = getEnv();
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(requestIdMiddleware());
  app.use(securityHeadersMiddleware());
  app.use(corsAllowListMiddleware(env.CORS_ALLOWED_ORIGINS));
  app.use(express.json({ limit: '5mb' }));
  app.use(noClientOrg);

  // Every router MUST be mounted via mountRouter() so listRoutes() CI checks inspect all endpoints
  mountRouter(app, '/health', healthRouter);
  mountRouter(app, '/api/public', publicRouter);
  mountRouter(app, '/api/auth', authRouter);
  mountRouter(app, '/api/workbook', workbookRouter);
  mountRouter(app, '/api/platform', platformServicesRouter);
  mountRouter(app, '/api/v1/headless', headlessRouter);
  mountRouter(app, '/api/admin', adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
