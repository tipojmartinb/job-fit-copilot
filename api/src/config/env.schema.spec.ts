import { validateEnv } from './env.schema.js';

describe('validateEnv', () => {
  const valid = {
    GEMINI_API_KEY: 'super-secret-gemini-key',
    DATABASE_URL: 'postgres://jfc:jfc@localhost:5432/jfc',
  };

  it('parses valid input and defaults PORT to 3001', () => {
    const env = validateEnv(valid);

    expect(env.GEMINI_API_KEY).toBe(valid.GEMINI_API_KEY);
    expect(env.DATABASE_URL).toBe(valid.DATABASE_URL);
    expect(env.PORT).toBe(3001);
  });

  it('defaults the Gemini model names', () => {
    const env = validateEnv(valid);

    expect(env.GEMINI_MODEL).toBe('gemini-3.5-flash');
    expect(env.GEMINI_EMBEDDING_MODEL).toBe('gemini-embedding-001');
  });

  it('accepts Gemini model names from the environment', () => {
    const env = validateEnv({
      ...valid,
      GEMINI_MODEL: 'custom-model',
      GEMINI_EMBEDDING_MODEL: 'custom-embedding-model',
    });

    expect(env.GEMINI_MODEL).toBe('custom-model');
    expect(env.GEMINI_EMBEDDING_MODEL).toBe('custom-embedding-model');
  });

  it('fails when a Gemini model name is empty, naming the key only', () => {
    expect(() => validateEnv({ ...valid, GEMINI_MODEL: '' })).toThrowError(
      /GEMINI_MODEL/,
    );
    expect(() =>
      validateEnv({ ...valid, GEMINI_EMBEDDING_MODEL: '' }),
    ).toThrowError(/GEMINI_EMBEDDING_MODEL/);
  });

  it('coerces PORT to an integer', () => {
    expect(validateEnv({ ...valid, PORT: '4000' }).PORT).toBe(4000);
  });

  it('accepts the postgresql:// scheme', () => {
    const url = 'postgresql://jfc:jfc@localhost:5432/jfc';
    expect(validateEnv({ ...valid, DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it('fails when GEMINI_API_KEY is missing', () => {
    expect(() =>
      validateEnv({ DATABASE_URL: valid.DATABASE_URL }),
    ).toThrowError(/GEMINI_API_KEY/);
  });

  it('fails when GEMINI_API_KEY is empty', () => {
    expect(() => validateEnv({ ...valid, GEMINI_API_KEY: '' })).toThrowError(
      /GEMINI_API_KEY/,
    );
  });

  it('fails when DATABASE_URL is not a postgres URL', () => {
    expect(() =>
      validateEnv({ ...valid, DATABASE_URL: 'not-a-url' }),
    ).toThrowError(/DATABASE_URL/);
    expect(() =>
      validateEnv({ ...valid, DATABASE_URL: 'mysql://u:p@localhost/db' }),
    ).toThrowError(/DATABASE_URL/);
  });

  it('fails when PORT is not a valid port number', () => {
    for (const port of ['abc', '1.5', '0', '70000']) {
      expect(() => validateEnv({ ...valid, PORT: port })).toThrowError(/PORT/);
    }
  });

  it('defaults NODE_ENV to development', () => {
    expect(validateEnv(valid).NODE_ENV).toBe('development');
  });

  it('accepts development, test and production as NODE_ENV', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      expect(validateEnv({ ...valid, NODE_ENV: nodeEnv }).NODE_ENV).toBe(
        nodeEnv,
      );
    }
  });

  it('fails when NODE_ENV is not a known value, naming the key only', () => {
    let message = '';
    try {
      validateEnv({ ...valid, NODE_ENV: 'staging-secret-name' });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/NODE_ENV/);
    expect(message).not.toContain('staging-secret-name');
  });

  it('defaults LLM_PLAYGROUND_ENABLED to false', () => {
    expect(validateEnv(valid).LLM_PLAYGROUND_ENABLED).toBe(false);
  });

  it('parses LLM_PLAYGROUND_ENABLED as a boolean ("false" is false)', () => {
    expect(
      validateEnv({ ...valid, LLM_PLAYGROUND_ENABLED: 'true' })
        .LLM_PLAYGROUND_ENABLED,
    ).toBe(true);
    expect(
      validateEnv({ ...valid, LLM_PLAYGROUND_ENABLED: 'false' })
        .LLM_PLAYGROUND_ENABLED,
    ).toBe(false);
  });

  it('fails when LLM_PLAYGROUND_ENABLED is not true or false, naming the key only', () => {
    for (const value of ['yes', '1', '']) {
      let message = '';
      try {
        validateEnv({ ...valid, LLM_PLAYGROUND_ENABLED: value });
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toMatch(/LLM_PLAYGROUND_ENABLED/);
      if (value !== '') expect(message).not.toContain(`: ${value}`);
    }
  });

  it('defaults RUN_MIGRATIONS_ON_START to false', () => {
    expect(validateEnv(valid).RUN_MIGRATIONS_ON_START).toBe(false);
  });

  it('parses RUN_MIGRATIONS_ON_START as a boolean ("false" is false)', () => {
    expect(
      validateEnv({ ...valid, RUN_MIGRATIONS_ON_START: 'true' })
        .RUN_MIGRATIONS_ON_START,
    ).toBe(true);
    expect(
      validateEnv({ ...valid, RUN_MIGRATIONS_ON_START: 'false' })
        .RUN_MIGRATIONS_ON_START,
    ).toBe(false);
  });

  it('fails when RUN_MIGRATIONS_ON_START is not true or false, naming the key only', () => {
    for (const value of ['yes', '1', '']) {
      let message = '';
      try {
        validateEnv({ ...valid, RUN_MIGRATIONS_ON_START: value });
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toMatch(/RUN_MIGRATIONS_ON_START/);
      if (value !== '') expect(message).not.toContain(`: ${value}`);
    }
  });

  it('defaults WEB_ORIGIN to the local Next.js dev server', () => {
    expect(validateEnv(valid).WEB_ORIGIN).toBe('http://localhost:3000');
  });

  it('accepts an http or https origin for WEB_ORIGIN and normalizes it', () => {
    expect(
      validateEnv({ ...valid, WEB_ORIGIN: 'https://app.example.com' })
        .WEB_ORIGIN,
    ).toBe('https://app.example.com');
    expect(
      validateEnv({ ...valid, WEB_ORIGIN: 'http://localhost:3100/' })
        .WEB_ORIGIN,
    ).toBe('http://localhost:3100');
  });

  it('fails when WEB_ORIGIN is a wildcard, not a URL or not http(s), naming the key only', () => {
    for (const value of ['*', 'not-a-url', 'ftp://files.example.com', '']) {
      let message = '';
      try {
        validateEnv({ ...valid, WEB_ORIGIN: value });
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toMatch(/WEB_ORIGIN/);
      if (value !== '') expect(message).not.toContain(`: ${value}`);
    }
  });

  it('lists every invalid key name', () => {
    expect(() =>
      validateEnv({ DATABASE_URL: 'nope', PORT: 'abc' }),
    ).toThrowError(
      /GEMINI_API_KEY.*DATABASE_URL.*PORT|DATABASE_URL.*PORT.*GEMINI_API_KEY/s,
    );
  });

  it('never includes provided values in the error message', () => {
    const secret = 'super-secret-value-123';
    const badUrl = 'mysql://user:hunter2-password@localhost/db';
    let message = '';
    try {
      validateEnv({
        GEMINI_API_KEY: secret,
        DATABASE_URL: badUrl,
        PORT: secret,
      });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(secret);
    expect(message).not.toContain('hunter2-password');
    expect(message).not.toContain(badUrl);
  });

  describe('GEMINI_FALLBACK_MODELS', () => {
    it('defaults to an empty list when unset', () => {
      expect(validateEnv(valid).GEMINI_FALLBACK_MODELS).toEqual([]);
    });

    it('parses a comma-separated list, trimming and keeping the order', () => {
      expect(
        validateEnv({
          ...valid,
          GEMINI_FALLBACK_MODELS: ' model-a ,model-b,  model-c',
        }).GEMINI_FALLBACK_MODELS,
      ).toEqual(['model-a', 'model-b', 'model-c']);
    });

    it('drops empty entries and treats an empty or blank value as no fallback', () => {
      expect(
        validateEnv({ ...valid, GEMINI_FALLBACK_MODELS: 'a,, ,b,' })
          .GEMINI_FALLBACK_MODELS,
      ).toEqual(['a', 'b']);
      for (const value of ['', '   ', ',,']) {
        expect(
          validateEnv({ ...valid, GEMINI_FALLBACK_MODELS: value })
            .GEMINI_FALLBACK_MODELS,
        ).toEqual([]);
      }
    });

    it('removes duplicates and the primary model (default and configured)', () => {
      expect(
        validateEnv({
          ...valid,
          GEMINI_FALLBACK_MODELS: 'gemini-3.5-flash,a,a,b,a',
        }).GEMINI_FALLBACK_MODELS,
      ).toEqual(['a', 'b']);
      expect(
        validateEnv({
          ...valid,
          GEMINI_MODEL: 'custom',
          GEMINI_FALLBACK_MODELS: 'a, custom ,b',
        }).GEMINI_FALLBACK_MODELS,
      ).toEqual(['a', 'b']);
    });

    it('fails on a non-string value, naming the key only', () => {
      let message = '';
      try {
        validateEnv({ ...valid, GEMINI_FALLBACK_MODELS: 12345 });
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toMatch(/GEMINI_FALLBACK_MODELS/);
      expect(message).not.toContain('12345');
    });

    it('keeps the other keys untouched', () => {
      const env = validateEnv({ ...valid, GEMINI_FALLBACK_MODELS: 'a' });

      expect(env.GEMINI_MODEL).toBe('gemini-3.5-flash');
      expect(env.PORT).toBe(3001);
    });
  });
});
