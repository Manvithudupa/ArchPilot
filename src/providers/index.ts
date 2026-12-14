import type { ProviderConfig } from "../config/config.js";
import { ConfigError } from "../errors.js";
import { redactText } from "../security/redact.js";
import type { GenerateInput, LanguageModelProvider } from "./types.js";

export type { GenerateInput, LanguageModelProvider } from "./types.js";

const DEFAULT_MODELS: Record<string, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  ollama: "llama3.1",
};

const DEFAULT_BASE_URLS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  ollama: "http://127.0.0.1:11434",
};

export function providerApiKey(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (name === "openai") return env.ARCHPILOT_API_KEY ?? env.OPENAI_API_KEY ?? null;
  if (name === "anthropic") return env.ARCHPILOT_API_KEY ?? env.ANTHROPIC_API_KEY ?? null;
  return null;
}

abstract class HttpProvider implements LanguageModelProvider {
  abstract readonly name: string;
  protected readonly apiKey: string | null;
  protected readonly baseUrl: string;
  protected readonly model: string;
  protected readonly defaultMaxTokens: number;

  constructor(config: ProviderConfig, apiKey: string | null) {
    this.apiKey = apiKey;
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URLS[config.name] ?? "").replace(/\/$/, "");
    this.model = config.model ?? DEFAULT_MODELS[config.name] ?? "unknown";
    this.defaultMaxTokens = config.maxTokens ?? 2048;
  }

  protected safePrompt(input: GenerateInput): string {
    const prefix = input.system ? `${redactText(input.system)}\n\n` : "";
    return `${prefix}${redactText(input.prompt)}`;
  }

  protected maxTokens(input: GenerateInput): number {
    return input.maxTokens ?? this.defaultMaxTokens;
  }

  abstract generate(input: GenerateInput): Promise<string>;
}

class NoneProvider implements LanguageModelProvider {
  readonly name = "none";

  async generate(): Promise<string> {
    throw new ConfigError("No AI provider is configured. ArchPilot runs in local-only mode.", {
      hint: "Set `provider.name` in .archipilot/config.json and the matching API key environment variable.",
    });
  }
}

class OpenAICompatibleProvider extends HttpProvider {
  readonly name = "openai";

  async generate(input: GenerateInput): Promise<string> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey ?? ""}`,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: this.maxTokens(input),
        messages: [
          ...(input.system ? [{ role: "system", content: redactText(input.system) }] : []),
          { role: "user", content: redactText(input.prompt) },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      throw new Error(`OpenAI-compatible provider returned HTTP ${response.status}.`);
    }
    const body = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return body.choices?.[0]?.message?.content ?? "";
  }
}

class AnthropicProvider extends HttpProvider {
  readonly name = "anthropic";

  async generate(input: GenerateInput): Promise<string> {
    const response = await fetch(`${this.baseUrl}/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: this.maxTokens(input),
        system: input.system ? redactText(input.system) : undefined,
        messages: [{ role: "user", content: redactText(input.prompt) }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      throw new Error(`Anthropic-compatible provider returned HTTP ${response.status}.`);
    }
    const body = (await response.json()) as { content?: { type?: string; text?: string }[] };
    return body.content?.find((entry) => entry.type === "text")?.text ?? "";
  }
}

class OllamaProvider extends HttpProvider {
  readonly name = "ollama";

  async generate(input: GenerateInput): Promise<string> {
    const response = await fetch(`${this.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        prompt: this.safePrompt(input),
        stream: false,
        options: { num_predict: this.maxTokens(input) },
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      throw new Error(`Ollama provider returned HTTP ${response.status}.`);
    }
    const body = (await response.json()) as { response?: string };
    return body.response ?? "";
  }
}

export function createProvider(
  config: ProviderConfig,
  env: NodeJS.ProcessEnv = process.env,
): LanguageModelProvider {
  if (config.name === "none") return new NoneProvider();
  const apiKey = providerApiKey(config.name, env);
  if (config.name !== "ollama" && !apiKey) {
    throw new ConfigError(`Provider "${config.name}" requires an API key in the environment.`, {
      hint:
        "Set ARCHPILOT_API_KEY (or OPENAI_API_KEY / ANTHROPIC_API_KEY). Never put secrets in .archipilot/config.json.",
    });
  }
  if (config.name === "openai") return new OpenAICompatibleProvider(config, apiKey);
  if (config.name === "anthropic") return new AnthropicProvider(config, apiKey);
  return new OllamaProvider(config, null);
}

export interface ProviderStatus {
  name: string;
  configured: boolean;
  localOnly: boolean;
  message: string;
  baseUrl: string | null;
  model: string | null;
}

export function getProviderStatus(
  config: ProviderConfig,
  env: NodeJS.ProcessEnv = process.env,
): ProviderStatus {
  if (config.name === "none") {
    return {
      name: "none",
      configured: true,
      localOnly: true,
      message: "No provider configured. Repository data stays on this computer.",
      baseUrl: null,
      model: null,
    };
  }
  const keyPresent = config.name === "ollama" || Boolean(providerApiKey(config.name, env));
  return {
    name: config.name,
    configured: keyPresent,
    localOnly: config.name === "ollama",
    message: keyPresent
      ? "Provider configured. Prompts may send selected repository excerpts to this provider."
      : "Provider selected but no API key was found in the environment.",
    baseUrl: config.baseUrl ?? DEFAULT_BASE_URLS[config.name] ?? null,
    model: config.model ?? DEFAULT_MODELS[config.name] ?? null,
  };
}
