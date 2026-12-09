import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  tokensFromApiUsage,
  totalsFromModelUsage,
  usageFromStreamEvent,
} from './tokenUsage.ts';

describe('totalsFromModelUsage', () => {
  it('sums every model and cache tokens into input', () => {
    assert.deepEqual(
      totalsFromModelUsage({
        a: { inputTokens: 100, outputTokens: 50 },
        b: {
          inputTokens: 10,
          outputTokens: 5,
          cacheReadInputTokens: 200,
          cacheCreationInputTokens: 30,
        },
      }),
      { inputTokens: 340, outputTokens: 55 }
    );
  });

  it('empty usage is zero', () => {
    assert.deepEqual(totalsFromModelUsage(undefined), {
      inputTokens: 0,
      outputTokens: 0,
    });
  });
});

describe('usageFromStreamEvent', () => {
  it('reads message_start and message_delta', () => {
    assert.deepEqual(
      usageFromStreamEvent({
        type: 'message_start',
        message: { usage: { input_tokens: 100, output_tokens: 0 } },
      }),
      { inputTokens: 100, outputTokens: 0 }
    );
    assert.deepEqual(
      usageFromStreamEvent({
        type: 'message_delta',
        usage: { output_tokens: 42 },
      }),
      { inputTokens: 0, outputTokens: 42 }
    );
  });
});

describe('tokensFromApiUsage', () => {
  it('reads Anthropic-style usage', () => {
    assert.deepEqual(
      tokensFromApiUsage({
        input_tokens: 10,
        output_tokens: 4,
        cache_read_input_tokens: 5,
      }),
      { inputTokens: 15, outputTokens: 4 }
    );
  });
});
