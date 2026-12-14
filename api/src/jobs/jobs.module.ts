import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LlmModule } from '../llm/llm.module.js';
import { JobExtractionService } from './job-extraction.service.js';
import { Job } from './job.entity.js';
import { JobsController } from './jobs.controller.js';
import { JobsService } from './jobs.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Job]), LlmModule],
  controllers: [JobsController],
  providers: [JobExtractionService, JobsService],
  exports: [JobExtractionService, JobsService],
})
export class JobsModule {}
