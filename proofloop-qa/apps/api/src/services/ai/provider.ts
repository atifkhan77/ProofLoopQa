/** Provider-specific parts of the LLM client: configuration, request shape and response shape. */

export type LlmProvider = 'openai' | 'anthropic' | 'local';

export interface LlmConfig {
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface LlmMessages {
  system: string;
  prompt: string;
}

export interface ProviderRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

const OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULTS: Record<LlmProvider, { baseUrl: string; model: string }> = {
  openai: { baseUrl: OPENAI_BASE_URL, model: 'gpt-4o-mini' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-opus-5-6' },
  // No sensible default: the operator names the server and the model it serves.
  local: { baseUrl: '', model: '' },
};
const ANTHROPIC_VERSION = '2026-10-21';
const MAX_OUTPUT_TOKENS = 16_000;
/** Local servers count this against a context window that is often only 8k. */
const MAX_LOCAL_OUTPUT_TOKENS = 4_096;

const isProvider = (value: string): value is LlmProvider => Object.hasOwn(DEFAULTS, value);

function resolveBaseUrl(provider: LlmProvider, configured: string): string {
  // .env.example presets the OpenAI URL. Switching only AI_PROVIDER must not send an Anthropic key there.
  const isStalePreset = provider === 'anthropic' && configured === OPENAI_BASE_URL;
  return configured && !isStalePreset ? configured : DEFAULTS[provider].baseUrl;
}

/** Settings from the environment, or null when no provider can be called. */
export function readLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig | null {
  const provider = (env.AI_PROVIDER || 'openai').trim().toLowerCase();
  if (!isProvider(provider)) return null;
  const apiKey = env.AI_API_KEY?.trim() ?? '';
  if (!apiKey && provider !== 'local') return null;
  const baseUrl = resolveBaseUrl(provider, (env.AI_BASE_URL ?? '').trim().replace(/\/+$/, ''));
  const model = env.AI_MODEL?.trim() || DEFAULTS[provider].model;
  return baseUrl && model ? { provider, baseUrl, model, apiKey } : null;
}

export function buildProviderRequest(config: LlmConfig, { system, prompt }: LlmMessages): ProviderRequest {
  if (config.provider === 'anthropic') {
    return {
      url: `${config.baseUrl}/messages`,
      headers: { 'x-api-key': config.apiKey, 'anthropic-version': ANTHROPIC_VERSION },
      body: { model: config.model, max_tokens: MAX_OUTPUT_TOKENS, system, messages: [{ role: 'user', content: prompt }] },
    };
  }
  // Current OpenAI models reject max_tokens; local servers often know only that name.
  const limit = config.provider === 'local' ? { max_tokens: MAX_LOCAL_OUTPUT_TOKENS } : { max_completion_tokens: MAX_OUTPUT_TOKENS };
  return {
    url: `${config.baseUrl}/chat/completions`,
    headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
    body: {
      model: config.model,
      ...limit,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    },
  };
}

type JsonRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null;
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Answer text of a complete response; null when it was cut off, refused or has another shape. */
export function readCompletionText(provider: LlmProvider, data: unknown): string | null {
  if (!isRecord(data)) return null;
  if (provider === 'anthropic') {
    if (data.stop_reason !== 'end_turn') return null;
    const text = asArray(data.content)
      .filter((block): block is JsonRecord => isRecord(block) && block.type === 'text')
      .map((block) => (typeof block.text === 'string' ? block.text : ''))
      .join('');
    return text || null;
  }
  const choice = asArray(data.choices)[0];
  if (!isRecord(choice) || !isRecord(choice.message)) return null;
  // Some compatible servers leave finish_reason out.
  if ((choice.finish_reason ?? 'stop') !== 'stop') return null;
  return typeof choice.message.content === 'string' && choice.message.content ? choice.message.content : null;
}
