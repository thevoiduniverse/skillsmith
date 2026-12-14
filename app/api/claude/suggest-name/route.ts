import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { completionTokenLimit, getAIClient, AI_FAST_MODEL } from "@/lib/claude/client";
import { checkRateLimit, recordUsage } from "@/lib/claude/rate-limiter";
import { headers } from "next/headers";

/* ─── Simple in-memory rate limiter for anonymous users ─── */
const anonBuckets = new Map<string, { count: number; resetAt: number }>();
const ANON_HOURLY_LIMIT = 10;

function checkAnonRateLimit(ip: string): { allowed: boolean; resetAt: Date | null } {
  const now = Date.now();
  const bucket = anonBuckets.get(ip);

  if (!bucket || now > bucket.resetAt) {
    anonBuckets.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return { allowed: true, resetAt: null };
  }

  if (bucket.count >= ANON_HOURLY_LIMIT) {
    return { allowed: false, resetAt: new Date(bucket.resetAt) };
  }

  bucket.count++;
  return { allowed: true, resetAt: null };
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // Rate limiting: DB-backed for authed users, in-memory for anonymous
  if (user) {
    const rateLimit = await checkRateLimit(user.id);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded", resetAt: rateLimit.resetAt },
        { status: 429 }
      );
    }
  } else {
    const headersList = await headers();
    const ip = headersList.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const anonLimit = checkAnonRateLimit(ip);
    if (!anonLimit.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Sign up for higher limits!", resetAt: anonLimit.resetAt },
        { status: 429 }
      );
    }
  }

  const { description } = await request.json();

  try {
    const ai = getAIClient();
    const response = await ai.chat.completions.create({
      model: AI_FAST_MODEL,
      // Reasoning and the visible name share the completion budget.
      ...completionTokenLimit(512),
      messages: [
        {
          role: "system",
          content: description
            ? "Generate a short, creative skill name (2-4 words) based on the description. Return ONLY the name, nothing else. No quotes, no punctuation, no explanation."
            : "Generate a short, creative, unique skill name (2-4 words) for an AI assistant skill. Be creative and varied. Return ONLY the name, nothing else. No quotes, no punctuation, no explanation.",
        },
        { role: "user", content: description || "Generate a random skill name" },
      ],
    });

    const name = response.choices[0]?.message?.content?.trim();
    if (!name) {
      return NextResponse.json({ error: "The AI model returned an empty skill name" }, { status: 502 });
    }

    // Only record usage for authenticated users
    if (user) {
      await recordUsage(
        user.id,
        "suggest-name",
        response.usage?.prompt_tokens || 0,
        response.usage?.completion_tokens || 0
      );
    }

    return NextResponse.json({ name });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate name" },
      { status: 500 }
    );
  }
}
