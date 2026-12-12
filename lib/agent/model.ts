import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";
const DEFAULT_OPENAI_MODEL = "gpt-5.1";

export type ChatModelChoice = { provider: "anthropic" | "openai"; modelId: string };

/**
 * `CHAT_MODEL` picks the chat model as "provider:model" (e.g. "anthropic:claude-sonnet-5-5",
 * "openai:gpt-5.1"). Without it, use whichever provider has a key, preferring Anthropic.
 */
export function resolveChatModel(): ChatModelChoice | null {
  const configured = process.env.CHAT_MODEL?.trim();
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());

  if (configured) {
    const [provider, ...rest] = configured.split(":");
    const modelId = rest.join(":");
    if ((provider === "anthropic" || provider === "openai") && modelId) {
      return { provider, modelId };
    }
    // A bare model id: infer the provider from its name.
    return { provider: configured.startsWith("claude") ? "anthropic" : "openai", modelId: configured };
  }
  if (hasAnthropic) return { provider: "anthropic", modelId: DEFAULT_ANTHROPIC_MODEL };
  if (hasOpenAi) return { provider: "openai", modelId: DEFAULT_OPENAI_MODEL };
  return null;
}

export function isChatConfigured() {
  return resolveChatModel() !== null;
}

export function getChatModel(): LanguageModel {
  const choice = resolveChatModel();
  if (!choice) {
    throw new Error("Chat is not configured: set ANTHROPIC_API_KEY or OPENAI_API_KEY.");
  }
  if (choice.provider === "anthropic") {
    return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(choice.modelId);
  }
  return createOpenAI({ apiKey: process.env.OPENAI_API_KEY })(choice.modelId);
}
