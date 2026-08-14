import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  accountIdFromJwt,
  isFreshOpenAICodexUsageCache,
  normalizeOpenAICodexUsage,
  staleOpenAICodexUsage,
  usageError,
  type OpenAICodexUsage,
  type OpenAICodexUsageCache,
} from "@/lib/openai-codex-usage";

export const dynamic = "force-dynamic";

const SAFE_UNAVAILABLE_ERROR = "OpenAI usage service is unavailable";

declare global {
  var __piOpenAICodexUsageCache: OpenAICodexUsageCache | undefined;
}

function json(data: OpenAICodexUsage, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function accessToken(runtime: ModelRuntime): Promise<string | null> {
  if (!runtime.isUsingOAuth("openai-codex")) return null;
  // getAuth is the SDK's normal refresh path for OAuth credentials.
  const resolved = await runtime.getAuth("openai-codex");
  const token = resolved?.auth.apiKey;
  return typeof token === "string" && token.length > 20 ? token : null;
}

export async function GET(request: Request) {
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";

  try {
    const runtime = await ModelRuntime.create();
    const token = await accessToken(runtime);
    if (!token) {
      globalThis.__piOpenAICodexUsageCache = undefined;
      return json(usageError("not_connected", "OpenAI Codex OAuth is not connected"));
    }

    const accountId = accountIdFromJwt(token);
    if (!accountId) {
      return json(
        usageError("error", "OpenAI account information is unavailable; reconnect OAuth"),
        400,
      );
    }

    const cached = globalThis.__piOpenAICodexUsageCache;
    if (!refresh && isFreshOpenAICodexUsageCache(cached, accountId)) return json(cached.data);

    try {
      const response = await fetch("https://chatgpt.com/backend-api/wham/usage", {
        headers: {
          Authorization: `Bearer ${token}`,
          "ChatGPT-Account-Id": accountId,
          Accept: "application/json",
          "User-Agent": "pi-web/0.8.8",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("usage request failed");

      const data = normalizeOpenAICodexUsage(await response.json());
      globalThis.__piOpenAICodexUsageCache = { at: Date.now(), accountId, data };
      return json(data);
    } catch {
      const stale = staleOpenAICodexUsage(cached, accountId);
      return stale
        ? json(stale)
        : json(usageError("error", SAFE_UNAVAILABLE_ERROR), 502);
    }
  } catch {
    // OAuth, remote response bodies, and SDK errors can contain credentials.
    return json(usageError("error", "Unable to fetch OpenAI usage right now"), 502);
  }
}
