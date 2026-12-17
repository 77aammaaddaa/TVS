// apps/api/src/routes/registry.ts
// EcoFin Pro D19 Route Registry: Every router MUST be mounted via mountRouter()
// so automated tests can inspect every route for auth, permission, and cross-workspace guards.

import type { Application, Router } from 'express';

export interface RouteInfo {
  method: string;
  path: string;
  handlers: unknown[];
}

const prefixes = new WeakMap<Application, Map<unknown, string>>();

export function mountRouter(app: Application, prefix: string, router: Router): void {
  app.use(prefix, router);
  let mounted = prefixes.get(app);
  if (!mounted) {
    mounted = new Map();
    prefixes.set(app, mounted);
  }
  mounted.set(router, prefix);
}

interface ExpressLayer {
  name: string;
  handle: unknown;
  route?: {
    path: unknown;
    methods: Record<string, boolean | undefined>;
    stack?: unknown;
  };
}

function stackOf(holder: unknown): ExpressLayer[] {
  const stack = (holder as { stack?: unknown } | undefined)?.stack;
  return Array.isArray(stack) ? (stack as ExpressLayer[]) : [];
}

function joinPath(prefix: string, routePath: string): string {
  if (routePath === '/' || routePath === '') return prefix === '' ? '/' : prefix;
  return `${prefix}${routePath}`;
}

function extractRoutes(layer: ExpressLayer, prefix: string): RouteInfo[] {
  if (!layer.route) return [];
  const { path, methods } = layer.route;
  if (typeof path !== 'string') {
    throw new Error(`listRoutes: non-string route path under ${prefix}`);
  }
  const handlers = stackOf(layer.route).map((inner) => inner.handle);
  return Object.keys(methods)
    .filter((m) => methods[m])
    .map((m) => ({
      method: m === '_all' ? 'ALL' : m.toUpperCase(),
      path: joinPath(prefix, path),
      handlers,
    }));
}

export function listRoutes(app: Application): RouteInfo[] {
  const mounted = prefixes.get(app) ?? new Map<unknown, string>();
  const out: RouteInfo[] = [];
  const rootRouter = (app as unknown as { _router?: unknown })._router;

  for (const layer of stackOf(rootRouter)) {
    if (layer.route) {
      out.push(...extractRoutes(layer, ''));
      continue;
    }
    if (layer.name !== 'router') continue;
    const prefix = mounted.get(layer.handle);
    if (prefix === undefined) {
      throw new Error(
        'listRoutes: a router was mounted without mountRouter(); all routers must use mountRouter().',
      );
    }
    for (const inner of stackOf(layer.handle)) {
      out.push(...extractRoutes(inner, prefix));
    }
  }

  return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

export const routeKey = (route: Pick<RouteInfo, 'method' | 'path'>): string =>
  `${route.method} ${route.path}`;
