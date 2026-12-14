import OpenAI from "openai";

const provider = process.env.AI_PROVIDER?.trim().toLowerCase() || "groq";
const useCloudflare = provider === "cloudflare";

export const AI_MODEL = useCloudflare
  ? "@cf/openai/gpt-oss-120b"
  : process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
export const AI_FAST_MODEL = useCloudflare
  ? "@cf/openai/gpt-oss-20b"
  : process.env.GROQ_FAST_MODEL?.trim() || "openai/gpt-oss-20b";

let client: OpenAI | null = null;

export function getAIClient(): OpenAI {
  if (client) return client;

  if (useCloudflare) {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const apiKey = process.env.CLOUDFLARE_API_TOKEN?.trim();
    if (!accountId || !apiKey) {
      throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required");
    }

    client = new OpenAI({
      baseURL: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1`,
      apiKey,
    });
    return client;
  }

  if (provider !== "groq") {
    throw new Error("AI_PROVIDER must be groq or cloudflare");
  }

  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured");
  }

  client = new OpenAI({ baseURL: "https://api.groq.com/openai/v1", apiKey });
  return client;
}

export function completionTokenLimit(limit: number) {
  return useCloudflare ? { max_tokens: limit } : { max_completion_tokens: limit };
}
