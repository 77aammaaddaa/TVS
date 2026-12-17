import pino from 'pino';
import { getEnv } from './env.js';

export const logger = pino({
  level: getEnv().NODE_ENV === 'test' ? 'silent' : 'info',
  redact: ['req.headers.authorization', 'password', 'newPassword', 'token'],
});
