import { env } from '../../config/env.js';

export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** OpenRouter settings. OpenRouter is the only AI provider; AI_MODEL picks any model it routes to. */
export interface AIConfig {
  /** OPENROUTER_API_KEY. Never logged. */
  apiKey: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  maxRetries: number;
  baseUrl: string;
  /** How structured output is requested; validation is identical in both modes. */
  outputMode: 'json_schema' | 'prompt';
  /** Unified `reasoning.effort`; omitted from requests when unset. */
  reasoningEffort: ReasoningEffort | null;
}

export class AINotConfiguredError extends Error {}

type EnvLike = Pick<
  typeof env,
  | 'OPENROUTER_API_KEY'
  | 'OPENROUTER_BASE_URL'
  | 'AI_MODEL'
  | 'AI_MAX_TOKENS'
  | 'AI_TIMEOUT_MS'
  | 'AI_MAX_RETRIES'
  | 'AI_REASONING_EFFORT'
  | 'AI_OUTPUT_MODE'
>;

/** Resolves AI settings; throws (without echoing values) when a required one is missing. */
export function aiConfig(source: EnvLike = env): AIConfig {
  const missing = [!source.OPENROUTER_API_KEY && 'OPENROUTER_API_KEY', !source.AI_MODEL && 'AI_MODEL'].filter(Boolean);
  if (missing.length) throw new AINotConfiguredError(`AI is not configured: set ${missing.join(' and ')}`);
  return {
    apiKey: source.OPENROUTER_API_KEY!,
    model: source.AI_MODEL!,
    maxTokens: source.AI_MAX_TOKENS,
    timeoutMs: source.AI_TIMEOUT_MS,
    maxRetries: source.AI_MAX_RETRIES,
    baseUrl: source.OPENROUTER_BASE_URL,
    outputMode: source.AI_OUTPUT_MODE,
    reasoningEffort: source.AI_REASONING_EFFORT ?? null,
  };
}

export function isAiConfigured(source: Pick<EnvLike, 'OPENROUTER_API_KEY' | 'AI_MODEL'> = env) {
  return Boolean(source.OPENROUTER_API_KEY && source.AI_MODEL);
}
