import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StandardSchemaValidationPipe,
  UseFilters,
  UsePipes,
} from '@nestjs/common';
import { z } from 'zod';
import { LlmErrorFilter } from '../llm/llm-error.filter.js';
import { MatchingService } from './matching.service.js';

export const createMatchBodySchema = z.object({ candidateId: z.uuid() });
export type CreateMatchBody = z.infer<typeof createMatchBodySchema>;

@Controller('jobs')
@UseFilters(LlmErrorFilter)
@UsePipes(new StandardSchemaValidationPipe())
export class MatchingController {
  constructor(
    @Inject(MatchingService) private readonly matching: MatchingService,
  ) {}

  /** Computes a match (embeddings + one LLM call) and stores it. */
  @Post(':jobId/match')
  create(
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body({ schema: createMatchBodySchema }) body: CreateMatchBody,
  ) {
    return this.matching.match(jobId, body.candidateId);
  }

  /** The latest stored match: no LLM call and no side effects (ADR-023). */
  @Get(':jobId/match')
  latest(
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Query('candidateId', new ParseUUIDPipe()) candidateId: string,
  ) {
    return this.matching.findLatest(jobId, candidateId);
  }
}
