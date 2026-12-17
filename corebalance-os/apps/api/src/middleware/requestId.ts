import crypto from 'node:crypto';
import type { RequestHandler } from 'express';

export function requestIdMiddleware(): RequestHandler {
  return (req, res, next) => {
    const incoming = req.header('x-request-id');
    const id = incoming && incoming.length <= 64 ? incoming : crypto.randomUUID();
    req.requestId = id;
    res.setHeader('x-request-id', id);
    next();
  };
}
