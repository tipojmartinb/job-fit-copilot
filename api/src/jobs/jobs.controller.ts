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
import { JobsService } from './jobs.service.js';

/** Input limits: the posting is trimmed, then 200–20000 characters. */
export const createJobBodySchema = z.object({
  text: z.string().trim().min(200).max(20000),
});
export type CreateJobBody = z.infer<typeof createJobBodySchema>;

@Controller('jobs')
@UseFilters(LlmErrorFilter)
@UsePipes(new StandardSchemaValidationPipe())
export class JobsController {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  @Post()
  create(@Body({ schema: createJobBodySchema }) body: CreateJobBody) {
    return this.jobs.create(body.text);
  }

  /** Optional `candidateId`: adds that candidate's latest match to each job. */
  @Get()
  list(
    @Query('candidateId', new ParseUUIDPipe({ optional: true }))
    candidateId?: string,
  ) {
    return this.jobs.listRecent(candidateId);
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.jobs.findOne(id);
  }
}
