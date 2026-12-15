import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LlmError } from '../llm/llm.error.js';
import { LlmService } from '../llm/llm.service.js';
import { Candidate } from './candidate.entity.js';
import { chunkCv } from './cv-chunker.js';
import { EMBEDDING_DIMENSIONS, Evidence } from './evidence.entity.js';
import { redact, type RedactionCounts } from './pii-redactor.js';
import {
  definedAttributes,
  type CandidateProfile,
  type ProfileAttributesInput,
} from './profile-attributes.js';

/** Accepted CV length, in characters, after trimming. */
export const MIN_CV_CHARS = 200;
export const MAX_CV_CHARS = 30000;

export interface IngestCvInput {
  label: string;
  text: string;
  redactTerms?: readonly string[];
  /** Optional attributes for the flags; only the given ones are updated. */
  profile?: ProfileAttributesInput;
}

export interface IngestCvResult {
  candidateId: string;
  chunks: number;
  /** How many values of each type were redacted; never the values. */
  redactions: RedactionCounts;
}

export interface PreviewCvInput {
  text: string;
  redactTerms?: readonly string[];
}

export interface PreviewCvResult {
  /** Exactly what an ingest would chunk, embed and store. */
  redactedText: string;
  /** How many values of each type were redacted; never the values. */
  redactions: RedactionCounts;
  /** How many evidence items an ingest of this input would create. */
  chunkCount: number;
}

export interface EvidenceItem {
  id: string;
  source: string;
  text: string;
}

export interface CandidateSummary {
  id: string;
  label: string;
  evidenceCount: number;
  createdAt: Date;
}

export interface SearchResult extends EvidenceItem {
  /** Cosine distance to the query: 0 is identical, smaller is closer. */
  distance: number;
}

/** pgvector text literal: `[0.1,0.2,...]`, cast with `::vector` in the SQL. */
const toVectorLiteral = (vector: readonly number[]) => `[${vector.join(',')}]`;

const toProfile = (
  candidate: Pick<
    Candidate,
    'id' | 'countryCode' | 'authorizedCountries' | 'utcOffsetMinutes'
  >,
): CandidateProfile => ({
  candidateId: candidate.id,
  countryCode: candidate.countryCode,
  authorizedCountries: candidate.authorizedCountries ?? [],
  utcOffsetMinutes: candidate.utcOffsetMinutes,
});

@Injectable()
export class ProfileService {
  constructor(
    @Inject(LlmService) private readonly llm: LlmService,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  /**
   * Redacts, chunks and embeds a CV, then stores the evidence in ONE
   * transaction. Ingesting the same `label` again replaces that candidate's
   * evidence, so there are never duplicates. Nothing leaves this method
   * before redaction: the embedder only sees redacted text (ADR-020), and
   * errors never echo the CV or the redaction terms.
   */
  async ingestCv(input: IngestCvInput): Promise<IngestCvResult> {
    const { redacted, chunks } = this.prepareCv(input);

    // Embedding is a network call: do it before opening the transaction.
    const vectors = await this.llm.embed(
      chunks.map((chunk) => `${chunk.source}\n${chunk.text}`),
      { taskType: 'RETRIEVAL_DOCUMENT' },
    );
    const wrongSize = vectors.find((v) => v.length !== EMBEDDING_DIMENSIONS);
    if (wrongSize !== undefined) {
      throw new LlmError(
        'invalid_output',
        `Embedding size ${wrongSize.length} does not match the ${EMBEDDING_DIMENSIONS} dimensions of the evidence table`,
      );
    }

    const candidateId = await this.dataSource.transaction(async (manager) => {
      // Two ingestions of the same label must not both create a candidate.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        input.label,
      ]);
      const existing = await manager.findOne(Candidate, {
        where: { label: input.label },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
      const candidate =
        existing ?? (await manager.save(Candidate, { label: input.label }));
      const attributes = definedAttributes(input.profile ?? {});
      if (Object.keys(attributes).length > 0) {
        await manager.update(Candidate, { id: candidate.id }, attributes);
      }
      await manager.delete(Evidence, { candidateId: candidate.id });
      for (const [index, chunk] of chunks.entries()) {
        // clock_timestamp() (not now()) keeps rows in CV order by created_at.
        await manager.query(
          `INSERT INTO evidence (candidate_id, source, text, embedding, created_at)
           VALUES ($1, $2, $3, $4::vector, clock_timestamp())`,
          [
            candidate.id,
            chunk.source,
            chunk.text,
            toVectorLiteral(vectors[index]!),
          ],
        );
      }
      return candidate.id;
    });

    return { candidateId, chunks: chunks.length, redactions: redacted.counts };
  }

  /**
   * What an ingest would store, without storing anything: the same redaction
   * and chunking as `ingestCv` (one shared step), and NOTHING else. No
   * embedding, no LLM call, no database access, no lock. Lets the user review
   * what would leave the machine before any embedding happens (ADR-028).
   * Counts only, never the removed values.
   */
  async previewCv(input: PreviewCvInput): Promise<PreviewCvResult> {
    const { redacted, chunks } = this.prepareCv(input);
    return {
      redactedText: redacted.text,
      redactions: redacted.counts,
      chunkCount: chunks.length,
    };
  }

  /**
   * The pure part of an ingest, shared with the preview so both always agree:
   * validates the length, redacts, chunks and requires at least one chunk.
   */
  private prepareCv(input: PreviewCvInput) {
    const text = input.text.trim();
    if (text.length < MIN_CV_CHARS || text.length > MAX_CV_CHARS) {
      throw new BadRequestException(
        `text must be between ${MIN_CV_CHARS} and ${MAX_CV_CHARS} characters`,
      );
    }
    const redacted = redact(text, { terms: input.redactTerms ?? [] });
    const chunks = chunkCv(redacted.text);
    if (chunks.length === 0) {
      throw new BadRequestException(
        'No evidence could be extracted from the text',
      );
    }
    return { redacted, chunks };
  }

  /**
   * Candidates for the UI's selector: id, label, how many evidence items they
   * have and when they were created. No CV text, no attributes, no vectors.
   */
  async listCandidates(): Promise<{ candidates: CandidateSummary[] }> {
    const rows: {
      id: string;
      label: string;
      evidenceCount: number | string;
      createdAt: Date;
    }[] = await this.dataSource.query(
      `SELECT c.id, c.label, c.created_at AS "createdAt",
              count(e.id)::int AS "evidenceCount"
       FROM candidates c
       LEFT JOIN evidence e ON e.candidate_id = c.id
       GROUP BY c.id
       ORDER BY c.created_at DESC, c.id DESC`,
    );
    return {
      candidates: rows.map((row) => ({
        id: row.id,
        label: row.label,
        evidenceCount: Number(row.evidenceCount),
        createdAt: row.createdAt,
      })),
    };
  }

  /** Lists a candidate's evidence in CV order, without vectors. */
  async listEvidence(
    candidateId: string,
  ): Promise<{ count: number; evidence: EvidenceItem[] }> {
    await this.requireCandidate(candidateId);
    const rows = await this.dataSource.getRepository(Evidence).find({
      where: { candidateId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const evidence = rows.map(({ id, source, text }) => ({ id, source, text }));
    return { count: evidence.length, evidence };
  }

  /**
   * Nearest evidence to `query` by cosine distance, ascending. The query is
   * redacted like a CV is (no terms are known here) and embedded as a query.
   * Exact scan: there is no vector index (ADR-019).
   */
  async search(
    candidateId: string,
    query: string,
    limit: number,
  ): Promise<{ results: SearchResult[] }> {
    await this.requireCandidate(candidateId);
    const [vector] = await this.llm.embed([redact(query).text], {
      taskType: 'RETRIEVAL_QUERY',
    });
    return { results: await this.searchByVector(candidateId, vector!, limit) };
  }

  /**
   * The exact cosine scan itself, for callers that already hold the query
   * vector (matching embeds all its queries in one call). Does not check that
   * the candidate exists: an unknown id simply has no rows.
   */
  async searchByVector(
    candidateId: string,
    vector: readonly number[],
    limit: number,
  ): Promise<SearchResult[]> {
    const rows: SearchResult[] = await this.dataSource.query(
      `SELECT id, source, text, embedding <=> $1::vector AS distance
       FROM evidence
       WHERE candidate_id = $2
       ORDER BY embedding <=> $1::vector ASC, id ASC
       LIMIT $3`,
      [toVectorLiteral(vector), candidateId, limit],
    );
    return rows.map(({ id, source, text, distance }) => ({
      id,
      source,
      text,
      distance: Number(distance),
    }));
  }

  /** The attributes the flags use; 404 for an unknown candidate. */
  async getProfile(candidateId: string): Promise<CandidateProfile> {
    return toProfile(await this.requireCandidateRow(candidateId));
  }

  /** Updates only the given attributes (null / [] clear); 404 if unknown. */
  async updateProfile(
    candidateId: string,
    input: ProfileAttributesInput,
  ): Promise<CandidateProfile> {
    const candidate = await this.requireCandidateRow(candidateId);
    const attributes = definedAttributes(input);
    if (Object.keys(attributes).length === 0) return toProfile(candidate);
    await this.dataSource
      .getRepository(Candidate)
      .update({ id: candidateId }, attributes);
    return toProfile({
      id: candidate.id,
      countryCode: candidate.countryCode,
      authorizedCountries: candidate.authorizedCountries,
      utcOffsetMinutes: candidate.utcOffsetMinutes,
      ...attributes,
    });
  }

  /** Deletes a candidate; its evidence goes with it (ON DELETE CASCADE). */
  async remove(candidateId: string): Promise<void> {
    const result = await this.dataSource
      .getRepository(Candidate)
      .delete({ id: candidateId });
    if (result.affected === 0) {
      throw new NotFoundException(`Candidate ${candidateId} not found`);
    }
  }

  private async requireCandidateRow(candidateId: string): Promise<Candidate> {
    const candidate = await this.dataSource
      .getRepository(Candidate)
      .findOneBy({ id: candidateId });
    if (candidate === null) {
      throw new NotFoundException(`Candidate ${candidateId} not found`);
    }
    return candidate;
  }

  private async requireCandidate(candidateId: string): Promise<void> {
    const rows: unknown[] = await this.dataSource.query(
      'SELECT id FROM candidates WHERE id = $1',
      [candidateId],
    );
    if (rows.length === 0) {
      throw new NotFoundException(`Candidate ${candidateId} not found`);
    }
  }
}
