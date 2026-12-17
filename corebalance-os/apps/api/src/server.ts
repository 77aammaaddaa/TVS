import { createApp } from './app.js';
import { getEnv, isSupabaseConfigured } from './utils/env.js';
import { logger } from './utils/logger.js';

const env = getEnv();
const app = createApp();

app.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      driver: isSupabaseConfigured() ? 'supabase_postgres_rls' : 'local_multi_tenant_store',
    },
    'CoreBalance OS v5.0 API Server listening',
  );
});
