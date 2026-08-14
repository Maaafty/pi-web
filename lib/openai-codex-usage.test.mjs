import assert from "node:assert/strict";
import test from "node:test";

const subject = await import("./openai-codex-usage.ts");

test("extracts nested account id from unicode-safe base64url JWT", () => {
  const payload = Buffer.from(JSON.stringify({
    name: "测试",
    "https://api.openai.com/auth": { chatgpt_account_id: "acct_123" },
  })).toString("base64url");

  assert.equal(subject.accountIdFromJwt(`x.${payload}.y`), "acct_123");
  assert.equal(subject.accountIdFromJwt("bad"), null);
});

test("normalizes windows, string credits and spend control", () => {
  const usage = subject.normalizeOpenAICodexUsage({
    plan_type: "plus",
    rate_limit: {
      primary_window: { used_percent: 120, limit_window_seconds: 3600 },
      secondary_window: { remaining_percent: 12 },
    },
    credits: { has_credits: true, balance: "4.50" },
    spend_control: {
      reached: true,
      individual_limit: {
        source: "plan",
        limit: "100.00",
        used: "90.00",
        remaining: "10.00",
        remaining_percent: 10,
        reset_at: 1700000000,
      },
    },
    rate_limit_reached_type: { type: "secondary" },
  }, "2020-01-01T00:00:00.000Z");

  assert.equal(usage.primary.usedPercent, 100);
  assert.equal(usage.primary.remainingPercent, 0);
  assert.equal(usage.credits.balance, "4.50");
  assert.equal(usage.individualLimit.limit, "100.00");
  assert.equal(usage.individualLimit.remainingPercent, 10);
  assert.equal(usage.spendControlReached, true);
  assert.equal(usage.rateLimitReachedType, "secondary");
  assert.equal(subject.tightestRemaining(usage), 0);
});

test("ignores malformed reset dates and clamps explicit remaining values", () => {
  const usage = subject.normalizeOpenAICodexUsage({
    rate_limit: {
      primary_window: { remaining_percent: -4, reset_at: "not-a-date" },
    },
  });

  assert.equal(usage.primary.remainingPercent, 0);
  assert.equal(usage.primary.resetsAt, null);
});

test("scopes the 60-second cache to one account", () => {
  const data = subject.normalizeOpenAICodexUsage({}, "2020-01-01T00:00:00.000Z");
  const cache = { at: 1_000, accountId: "acct-1", data };

  assert.equal(subject.isFreshOpenAICodexUsageCache(cache, "acct-1", 60_999), true);
  assert.equal(subject.isFreshOpenAICodexUsageCache(cache, "acct-1", 61_000), false);
  assert.equal(subject.isFreshOpenAICodexUsageCache(cache, "acct-2", 1_001), false);
});

test("returns stale data only for the matching account without mutating cache", () => {
  const data = subject.normalizeOpenAICodexUsage({}, "2020-01-01T00:00:00.000Z");
  const cache = { at: 1_000, accountId: "acct-1", data };
  const stale = subject.staleOpenAICodexUsage(cache, "acct-1");

  assert.equal(stale.stale, true);
  assert.match(stale.error, /unavailable/i);
  assert.equal(cache.data.stale, false);
  assert.equal(subject.staleOpenAICodexUsage(cache, "acct-2"), null);
});
