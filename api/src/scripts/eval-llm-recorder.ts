import type { LlmService } from '../llm/llm.service.js';

/** Which model answered each LLM call, grouped by the fixture being run. */
export class ModelRecorder {
  private current = '';
  private readonly byFixture = new Map<string, string[]>();
  private readonly counts = new Map<string, number>();

  /** Calls recorded from now on belong to `fixture`. */
  begin(fixture: string): void {
    this.current = fixture;
  }

  record(model: string): void {
    const models = this.byFixture.get(this.current) ?? [];
    models.push(model);
    this.byFixture.set(this.current, models);
    this.counts.set(model, (this.counts.get(model) ?? 0) + 1);
  }

  /** The distinct models that answered for `fixture`, in order of first use. */
  modelsFor(fixture: string): string[] {
    return [...new Set(this.byFixture.get(fixture) ?? [])];
  }

  /** Calls answered per model over the whole run, in order of first use. */
  totals(): { model: string; calls: number }[] {
    return [...this.counts].map(([model, calls]) => ({ model, calls }));
  }
}

/**
 * Wraps the model-reporting methods of an LlmService INSTANCE so every call
 * records the model that answered and returns the very same value. Production
 * code calls `generateJson` / `generateText`, which delegate to these methods
 * through `this`, so it is seen without any change to production code.
 */
export function recordModels(
  llm: Pick<LlmService, 'generateJsonWithModel' | 'generateTextWithModel'>,
  recorder: ModelRecorder,
): void {
  const json = llm.generateJsonWithModel.bind(llm);
  const text = llm.generateTextWithModel.bind(llm);
  llm.generateJsonWithModel = (async (...args: Parameters<typeof json>) => {
    const result = await json(...args);
    recorder.record(result.model);
    return result;
  }) as typeof llm.generateJsonWithModel;
  llm.generateTextWithModel = async (...args) => {
    const result = await text(...args);
    recorder.record(result.model);
    return result;
  };
}
