import type { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '../config/env.schema.js';
import { LlmError } from '../llm/llm.error.js';
import { LlmService, type GeminiClient } from '../llm/llm.service.js';
import { ModelRecorder, recordModels } from './eval-llm-recorder.js';

function fakeLlm() {
  return {
    generateJsonWithModel: vi.fn(),
    generateTextWithModel: vi.fn(),
  };
}

describe('ModelRecorder', () => {
  it('groups the models by the fixture being run, without repeats, and counts calls', () => {
    const recorder = new ModelRecorder();
    recorder.begin('one');
    recorder.record('a');
    recorder.record('a');
    recorder.record('b');
    recorder.begin('two');
    recorder.record('a');

    expect(recorder.modelsFor('one')).toEqual(['a', 'b']);
    expect(recorder.modelsFor('two')).toEqual(['a']);
    expect(recorder.modelsFor('unknown')).toEqual([]);
    expect(recorder.totals()).toEqual([
      { model: 'a', calls: 3 },
      { model: 'b', calls: 1 },
    ]);
  });
});

describe('recordModels', () => {
  it('records the model of each call and returns the very same result', async () => {
    const llm = fakeLlm();
    const json = { value: { ok: true }, model: 'model-b' };
    const text = { text: 'hi', model: 'model-a' };
    llm.generateJsonWithModel.mockResolvedValue(json);
    llm.generateTextWithModel.mockResolvedValue(text);
    const recorder = new ModelRecorder();
    const schema = z.object({ ok: z.boolean() });
    recordModels(llm as never, recorder);
    recorder.begin('f');

    await expect(
      (llm as never as LlmService).generateJsonWithModel('p', schema, {}),
    ).resolves.toBe(json);
    await expect(
      (llm as never as LlmService).generateTextWithModel('p'),
    ).resolves.toBe(text);

    expect(recorder.modelsFor('f')).toEqual(['model-b', 'model-a']);
  });

  it('passes the original arguments through', async () => {
    const llm = fakeLlm();
    const original = llm.generateJsonWithModel;
    original.mockResolvedValue({ value: 1, model: 'm' });
    const schema = z.number();
    recordModels(llm as never, new ModelRecorder());

    await (llm as never as LlmService).generateJsonWithModel('prompt', schema, {
      maxRetries: 1,
    } as never);

    expect(original).toHaveBeenCalledWith('prompt', schema, { maxRetries: 1 });
  });

  it('rethrows an error unchanged and records nothing for it', async () => {
    const llm = fakeLlm();
    const error = new LlmError('rate_limited', 'x', 429);
    llm.generateJsonWithModel.mockRejectedValue(error);
    const recorder = new ModelRecorder();
    recordModels(llm as never, recorder);
    recorder.begin('f');

    await expect(
      (llm as never as LlmService).generateJsonWithModel('p', z.number()),
    ).rejects.toBe(error);
    expect(recorder.totals()).toEqual([]);
  });

  it('also sees the calls made through generateJson, which production code uses', async () => {
    const generateContent = vi.fn().mockResolvedValue({ text: '{"ok":true}' });
    const values: Record<string, unknown> = {
      GEMINI_MODEL: 'primary-model',
      GEMINI_FALLBACK_MODELS: [],
    };
    const service = new LlmService(
      { models: { generateContent } } as unknown as GeminiClient,
      { get: (key: string) => values[key] } as unknown as ConfigService<
        Env,
        true
      >,
    );
    const recorder = new ModelRecorder();
    recordModels(service, recorder);
    recorder.begin('f');

    const value = await service.generateJson(
      'p',
      z.object({ ok: z.boolean() }),
    );

    expect(value).toEqual({ ok: true });
    expect(recorder.modelsFor('f')).toEqual(['primary-model']);
  });
});
