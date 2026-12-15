import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  StandardSchemaValidationPipe,
  UseFilters,
  UsePipes,
} from '@nestjs/common';
import { z } from 'zod';
import { LlmErrorFilter } from '../llm/llm-error.filter.js';
import {
  profileAttributesSchema,
  updateProfileBodySchema,
  type ProfileAttributesInput,
} from './profile-attributes.js';
import {
  MAX_CV_CHARS,
  MIN_CV_CHARS,
  ProfileService,
} from './profile.service.js';

/**
 * Limits mirror the service. Zod messages name the field and the limit and
 * never include the submitted values (the CV text and the terms are personal).
 */
export const ingestCvBodySchema = z.object({
  label: z.string().trim().min(1).max(80),
  text: z.string().trim().min(MIN_CV_CHARS).max(MAX_CV_CHARS),
  redactTerms: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  profile: profileAttributesSchema.optional(),
});
export type IngestCvBody = z.infer<typeof ingestCvBodySchema>;

export const searchBodySchema = z.object({
  query: z.string().trim().min(1).max(500),
  limit: z.number().int().min(1).max(10).default(3),
});
export type SearchBody = z.infer<typeof searchBodySchema>;

@Controller('profile')
@UseFilters(LlmErrorFilter)
@UsePipes(new StandardSchemaValidationPipe())
export class ProfileController {
  constructor(
    @Inject(ProfileService) private readonly profile: ProfileService,
  ) {}

  @Get()
  list() {
    return this.profile.listCandidates();
  }

  @Post('cv')
  ingestCv(@Body({ schema: ingestCvBodySchema }) body: IngestCvBody) {
    return this.profile.ingestCv(body);
  }

  /** Declared before the param routes; side-effect free (ADR-028). */
  @Post('cv/preview')
  @HttpCode(200)
  previewCv(@Body({ schema: ingestCvBodySchema }) body: IngestCvBody) {
    return this.profile.previewCv({
      text: body.text,
      redactTerms: body.redactTerms,
    });
  }

  @Get(':candidateId/evidence')
  listEvidence(@Param('candidateId', new ParseUUIDPipe()) candidateId: string) {
    return this.profile.listEvidence(candidateId);
  }

  @Post(':candidateId/search')
  @HttpCode(200)
  search(
    @Param('candidateId', new ParseUUIDPipe()) candidateId: string,
    @Body({ schema: searchBodySchema }) body: SearchBody,
  ) {
    return this.profile.search(candidateId, body.query, body.limit);
  }

  @Patch(':candidateId')
  updateProfile(
    @Param('candidateId', new ParseUUIDPipe()) candidateId: string,
    @Body({ schema: updateProfileBodySchema }) body: ProfileAttributesInput,
  ) {
    return this.profile.updateProfile(candidateId, body);
  }

  @Delete(':candidateId')
  @HttpCode(204)
  async remove(
    @Param('candidateId', new ParseUUIDPipe()) candidateId: string,
  ): Promise<void> {
    await this.profile.remove(candidateId);
  }
}
