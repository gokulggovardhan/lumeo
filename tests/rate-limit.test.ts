import assert from "node:assert/strict";
import test from "node:test";
import {
  checkRateLimit,
  connectingIp,
  rateLimitRuleFor,
  type RateLimitBinding,
} from "../worker/rate-limit.ts";

function fakeBinding(limit: number): RateLimitBinding & { keys: string[] } {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return { success: next <= limit };
    },
  };
}

function post(path: string, headers: Record<string, string> = {}) {
  return new Request(`https://lumeo.in${path}`, {
    method: "POST",
    headers,
  });
}

test("sensitive POST routes have rules; tool/page GETs never limited", () => {
  assert.ok(rateLimitRuleFor("POST", "/admin/login"));
  assert.ok(rateLimitRuleFor("POST", "/api/feedback"));
  assert.equal(rateLimitRuleFor("GET", "/admin/login"), null);
  assert.equal(rateLimitRuleFor("GET", "/pdf/merge"), null);
  assert.equal(rateLimitRuleFor("POST", "/pdf/merge"), null);
  assert.ok(rateLimitRuleFor("POST", "/admin/login/"));
  assert.ok(rateLimitRuleFor("POST", "/api/feedback/"));
});

test("identity is cf-connecting-ip only, never forwarded headers", () => {
  const spoofed = post("/api/feedback", {
    "x-forwarded-for": "1.2.3.4",
    "x-real-ip": "5.6.7.8",
  });
  assert.equal(connectingIp(spoofed), null);
  const real = post("/api/feedback", {
    "cf-connecting-ip": "9.9.9.9",
    "x-forwarded-for": "1.2.3.4",
  });
  assert.equal(connectingIp(real), "9.9.9.9");
});

test("burst over limit sheds with 429 + Retry-After + honest copy", async () => {
  const env = { RL_FEEDBACK: fakeBinding(2) };
  const headers = { "cf-connecting-ip": "9.9.9.9" };
  assert.equal(await checkRateLimit(post("/api/feedback", headers), env), null);
  assert.equal(await checkRateLimit(post("/api/feedback", headers), env), null);
  const shed = await checkRateLimit(post("/api/feedback", headers), env);
  assert.equal(shed?.status, 429);
  assert.equal(shed?.headers.get("Retry-After"), "60");
  const body = (await shed?.json()) as { message: string };
  assert.match(body.message, /Too many messages/);
});

test("different IPs do not share a bucket; missing binding fails open", async () => {
  const env = { RL_ADMIN_LOGIN: fakeBinding(1) };
  assert.equal(
    await checkRateLimit(post("/admin/login", { "cf-connecting-ip": "1.1.1.1" }), env),
    null,
  );
  assert.equal(
    await checkRateLimit(post("/admin/login", { "cf-connecting-ip": "2.2.2.2" }), env),
    null,
  );
  assert.equal(
    await checkRateLimit(post("/admin/login", { "cf-connecting-ip": "1.1.1.1" }), {}),
    null,
  );
  assert.equal(await checkRateLimit(post("/admin/login"), env), null);
});

test("global API shed applies to unknown /api POSTs only", async () => {
  const env = { RL_API_GLOBAL: fakeBinding(1) };
  const headers = { "cf-connecting-ip": "3.3.3.3" };
  assert.equal(await checkRateLimit(post("/api/unknown", headers), env), null);
  const shed = await checkRateLimit(post("/api/unknown", headers), env);
  assert.equal(shed?.status, 429);
  const page = new Request("https://lumeo.in/pdf/split", { headers });
  assert.equal(await checkRateLimit(page, env), null);
});
