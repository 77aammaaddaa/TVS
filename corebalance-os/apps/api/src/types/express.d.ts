import type {
  AuthenticatedPrincipal,
  WorkspaceSummary,
} from '@corebalance/contracts';
import type { RequestMeta } from '../utils/supabase.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      accessToken?: string;
      requestMeta: RequestMeta;
      principal?: AuthenticatedPrincipal;
      activeWorkspace?: WorkspaceSummary;
    }
  }
}
