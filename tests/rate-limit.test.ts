import assert from "node:assert/strict";
import test from "node:test";
import {
  adminLoginE2eBypassEnabled,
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

test("admin e2e bypass: loopback + flag only, production never bypasses", async () => {
  const headers = { "cf-connecting-ip": "127.0.0.1" };
  const loopback = () =>
    new Request("http://127.0.0.1:8787/admin/login", { method: "POST", headers });
  const production = () =>
    new Request("https://lumeo.in/admin/login", { method: "POST", headers });

  // Flag on loopback: even an exhausted login binding is bypassed, so the
  // 15-sign-in Admin e2e lifecycle cannot shed its own WebKit project.
  const e2eEnv = {
    RL_ADMIN_LOGIN: fakeBinding(0),
    LUMEO_ADMIN_E2E_RATE_LIMIT_BYPASS: "1",
  };
  assert.equal(adminLoginE2eBypassEnabled(loopback(), e2eEnv), true);
  assert.equal(
    adminLoginE2eBypassEnabled(
      new Request("http://[::1]:8787/admin/login", { method: "POST", headers }),
      e2eEnv,
    ),
    true,
  );
  assert.equal(await checkRateLimit(loopback(), e2eEnv), null);

  // Same flag on the production host must NOT bypass: limit still sheds.
  assert.equal(adminLoginE2eBypassEnabled(production(), e2eEnv), false);
  assert.equal((await checkRateLimit(production(), e2eEnv))?.status, 429);

  // Loopback without the flag stays limited (no implicit local weakening).
  const noFlagEnv = { RL_ADMIN_LOGIN: fakeBinding(0) };
  assert.equal(adminLoginE2eBypassEnabled(loopback(), noFlagEnv), false);
  assert.equal((await checkRateLimit(loopback(), noFlagEnv))?.status, 429);

  // Bypass is scoped to admin login only; other rules stay enforced locally.
  const feedbackEnv = {
    RL_FEEDBACK: fakeBinding(0),
    LUMEO_ADMIN_E2E_RATE_LIMIT_BYPASS: "1",
  };
  const feedback = new Request("http://127.0.0.1:8787/api/feedback", {
    method: "POST",
    headers,
  });
  assert.equal((await checkRateLimit(feedback, feedbackEnv))?.status, 429);
});
