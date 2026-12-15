import { z } from 'zod';

/**
 * Parses a comma-separated list: entries are trimmed, empty ones dropped and
 * duplicates removed (first occurrence wins). Unset means an empty list.
 */
function parseModelList(value: string | undefined): string[] {
  if (value === undefined) return [];
  return [
    ...new Set(
      value
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry !== ''),
    ),
  ];
}

export const envSchema = z
  .object({
    GEMINI_API_KEY: z.string().min(1),
    GEMINI_MODEL: z.string().min(1).default('gemini-3.5-flash'),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
    // Comma-separated models tried, in order, when GEMINI_MODEL keeps failing
    // with rate_limited / unavailable / not_found (ADR-026). Optional: unset
    // means no fallback. Only text generation uses it, never embeddings.
    GEMINI_FALLBACK_MODELS: z.string().optional().transform(parseModelList),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    // Not z.coerce.boolean(): it would turn the string "false" into true.
    LLM_PLAYGROUND_ENABLED: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .default(false),
    // The ONE browser origin allowed by CORS (the Next.js UI). Normalized to an
    // origin (no path, no trailing slash); never a wildcard (ADR-025).
    WEB_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .transform((value) => new URL(value).origin)
      .default('http://localhost:3000'),
    // Runs pending TypeORM migrations when the API starts (ADR-018). Off by default.
    RUN_MIGRATIONS_ON_START: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .default(false),
  })
  // The primary model is never its own fallback.
  .transform((env) => ({
    ...env,
    GEMINI_FALLBACK_MODELS: env.GEMINI_FALLBACK_MODELS.filter(
      (model) => model !== env.GEMINI_MODEL,
    ),
  }));

export type Env = z.infer<typeof envSchema>;

/**
 * Validates the process environment. On failure it throws an error naming the
 * invalid or missing keys only: values (API keys, DB credentials) are never
 * included in the message.
 */
export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (result.success) {
    return result.data;
  }

  const keys = [
    ...new Set(result.error.issues.map((issue) => String(issue.path[0]))),
  ];
  throw new Error(
    `Invalid environment configuration. Missing or invalid keys: ${keys.join(', ')}`,
  );
}
