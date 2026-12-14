import type { CorsOptions, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.schema.js';

/**
 * CORS for the browser UI (ADR-025): exactly one origin, never a wildcard.
 * The origin goes in a one-item list so a request from any other origin gets
 * no `Access-Control-Allow-Origin` header at all (a plain string would be
 * echoed back for every origin). Only the verbs and the JSON content type the
 * UI uses are allowed; there are no cookies or credentials.
 */
export function corsOptions(webOrigin: string): CorsOptions {
  return {
    origin: [webOrigin],
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type'],
  };
}

/** Enables CORS on the app for the validated `WEB_ORIGIN`. */
export function enableWebCors(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  app.enableCors(corsOptions(config.get('WEB_ORIGIN', { infer: true })));
}
