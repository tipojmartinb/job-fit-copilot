import {
  Inject,
  Injectable,
  NotFoundException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../config/env.schema.js';

/**
 * Hides the LLM playground in production: the routes answer 404, exactly like
 * a route that does not exist, unless LLM_PLAYGROUND_ENABLED=true (ADR-015).
 */
@Injectable()
export class PlaygroundGuard implements CanActivate {
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService<Env, true>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isProduction =
      this.config.get('NODE_ENV', { infer: true }) === 'production';
    const enabled = this.config.get('LLM_PLAYGROUND_ENABLED', { infer: true });
    if (isProduction && !enabled) {
      const req = context.switchToHttp().getRequest<Request>();
      throw new NotFoundException(`Cannot ${req.method} ${req.path}`);
    }
    return true;
  }
}
