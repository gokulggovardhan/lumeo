import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildAdminBackup,
  type BackupData,
  type BackupTable,
} from "../lib/admin/backup.ts";
import {
  RESTORE_DELETE_ORDER,
  RESTORE_INSERT_ORDER,
  applyRestoreSynthetic,
  planRestore,
  type RestorePlan,
  type RestoreStore,
} from "../lib/admin/backup-restore.ts";

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const live: BackupData = {
  tool_categories: [{ id: 1, slug: "old" }],
  pdf_tools: [{ id: 10, slug: "old-tool", category_id: 1 }],
  announcements: [{ id: 100, title: "Old" }],
  seo_settings: [{ id: 1000, route: "/", title: "Old" }],
  site_settings: [{ key: "maintenance_mode", value: { enabled: true } }],
};

const target: BackupData = {
  tool_categories: [
    { id: 2, slug: "merge" },
    { id: 3, slug: "split" },
  ],
  pdf_tools: [
    { id: 20, slug: "merge-pdf", category_id: 2 },
    { id: 21, slug: "split-pdf", category_id: 3 },
    { id: 22, slug: "standalone", category_id: null },
  ],
  announcements: [],
  seo_settings: [{ route: "/", title: "Lumeo" }],
  site_settings: [{ key: "maintenance_mode", value: { enabled: false } }],
};

// Deliberately NON-atomic fake: deletes then inserts table by table and can
// throw mid-replace, so rollback semantics are actually exercised. A real
// production store must instead be one database transaction.
class FakeStore implements RestoreStore {
  data: BackupData;
  reads = 0;
  writes = 0;
  events: string[] = [];
  failAt: BackupTable | null = null;
  failuresLeft = 0;

  constructor(initial: BackupData) {
    this.data = structuredClone(initial);
  }

  async readAll(): Promise<BackupData> {
    this.reads += 1;
    this.events.push("read");
    return structuredClone(this.data);
  }

  async replaceAll(data: BackupData, plan: RestorePlan): Promise<void> {
    this.writes += 1;
    this.events.push("replace");
    for (const step of plan.steps) {
      if (step.action === "delete") {
        this.data[step.table] = [];
      } else {
        if (this.failAt === step.table && this.failuresLeft > 0) {
          this.failuresLeft -= 1;
          throw new Error(`synthetic failure at ${step.table}`);
        }
        this.data[step.table] = structuredClone(data[step.table]);
      }
    }
  }
}

const options = { typed: "RESTORE", safetyCreatedAt: "2026-12-27T00:00:00.000Z" };

test("plan orders deletes children-first and inserts parents-first", async () => {
  const backup = await buildAdminBackup(target, "2026-12-27T00:00:00.000Z");
  const planned = await planRestore(backup);
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  assert.deepEqual([...RESTORE_INSERT_ORDER], [
    "tool_categories", "pdf_tools", "announcements", "seo_settings", "site_settings",
  ]);
  assert.deepEqual([...RESTORE_DELETE_ORDER], [...RESTORE_INSERT_ORDER].reverse());
  assert.deepEqual(
    planned.plan.steps.map((s) => `${s.action}:${s.table}`),
    [
      "delete:site_settings", "delete:seo_settings", "delete:announcements",
      "delete:pdf_tools", "delete:tool_categories",
      "insert:tool_categories", "insert:pdf_tools", "insert:announcements",
      "insert:seo_settings", "insert:site_settings",
    ],
  );
  assert.equal(planned.plan.totalRows, 7);
  assert.equal(planned.plan.checksumSha256, backup.checksumSha256);
  assert.deepEqual(planned.plan.counts, backup.counts);
});

test("apply restores synthetic rows, safety snapshot read before any write", async () => {
  const backup = await buildAdminBackup(target, "2026-12-27T00:00:00.000Z");
  const store = new FakeStore(live);
  const result = await applyRestoreSynthetic(backup, store, options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.status, "restored");
  assert.deepEqual(store.data, target);
  assert.deepEqual(store.events, ["read", "replace", "read"]);
  const expectedSafety = await buildAdminBackup(live, options.safetyCreatedAt);
  assert.equal(result.safetyChecksumSha256, expectedSafety.checksumSha256);
});

test("re-applying the same backup is an idempotent no-op", async () => {
  const backup = await buildAdminBackup(target, "2026-12-27T00:00:00.000Z");
  const store = new FakeStore(live);
  assert.equal((await applyRestoreSynthetic(backup, store, options)).ok, true);
  const second = await applyRestoreSynthetic(backup, store, options);
  assert.equal(second.ok, true);
  if (second.ok) assert.equal(second.status, "already-restored");
  assert.equal(store.writes, 1);
  assert.deepEqual(store.data, target);
});

test("tampered checksum, extra table and wrong typed word fail closed, zero writes", async () => {
  const backup = await buildAdminBackup(target, "2026-12-27T00:00:00.000Z");

  const tampered = structuredClone(backup);
  (tampered.data.pdf_tools[0] as { slug: string }).slug = "evil";
  const storeA = new FakeStore(live);
  assert.deepEqual(await applyRestoreSynthetic(tampered, storeA, options), {
    ok: false, reason: "checksum-mismatch", safetyChecksumSha256: null,
  });
  assert.equal(storeA.writes, 0);
  assert.deepEqual(storeA.data, live);

  const extra = structuredClone(backup) as unknown as { data: Record<string, unknown> };
  extra.data.feedback_queries = [{ email: "x@example.com" }];
  const storeB = new FakeStore(live);
  const extraResult = await applyRestoreSynthetic(extra, storeB, options);
  assert.equal(extraResult.ok, false);
  assert.equal(storeB.writes, 0);
  assert.deepEqual(storeB.data, live);

  const storeC = new FakeStore(live);
  const typedResult = await applyRestoreSynthetic(backup, storeC, {
    ...options, typed: "restore",
  });
  assert.deepEqual(typedResult, {
    ok: false, reason: "type-restore-required", safetyChecksumSha256: null,
  });
  assert.equal(storeC.reads, 0, "no snapshot read before typed gate");
  assert.equal(storeC.writes, 0);
});

test("malformed, identity-less, duplicate and dangling rows fail closed", async () => {
  const cases: Array<{ data: BackupData; reason: string }> = [
    {
      data: { ...target, announcements: ["not-a-row"] },
      reason: "invalid-row:announcements",
    },
    {
      data: { ...target, announcements: [{ title: "No identity" }] },
      reason: "missing-row-identity:announcements",
    },
    {
      data: {
        ...target,
        tool_categories: [{ id: 2, slug: "a" }, { id: 2, slug: "b" }],
      },
      reason: "duplicate-row-identity:tool_categories",
    },
    {
      data: {
        ...target,
        pdf_tools: [{ id: 20, slug: "orphan", category_id: 999 }],
      },
      reason: "dangling-category-id:pdf_tools",
    },
  ];
  for (const { data, reason } of cases) {
    // Checksum is valid for these payloads; row validation must still stop it.
    const backup = await buildAdminBackup(data, "2026-12-27T00:00:00.000Z");
    const store = new FakeStore(live);
    const result = await applyRestoreSynthetic(backup, store, options);
    assert.deepEqual(result, { ok: false, reason, safetyChecksumSha256: null });
    assert.equal(store.writes, 0);
    assert.deepEqual(store.data, live);
  }
});

test("partial failure mid-replace rolls back to the exact safety snapshot", async () => {
  const backup = await buildAdminBackup(target, "2026-12-27T00:00:00.000Z");
  const store = new FakeStore(live);
  store.failAt = "seo_settings";
  store.failuresLeft = 1;
  const result = await applyRestoreSynthetic(backup, store, options);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "apply-failed-rolled-back");
  assert.ok(result.safetyChecksumSha256);
  assert.deepEqual(store.data, live);
});

test("rollback failure is reported distinctly, never as success", async () => {
  const backup = await buildAdminBackup(target, "2026-12-27T00:00:00.000Z");
  const store = new FakeStore(live);
  store.failAt = "pdf_tools";
  store.failuresLeft = 99;
  const result = await applyRestoreSynthetic(backup, store, options);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "apply-failed-rollback-failed");
  assert.ok(result.safetyChecksumSha256);
  assert.notDeepEqual(store.data, live, "partial state must stay visible/honest");
});

test("synthetic restore stays unwired: no production import, no DB client", () => {
  const moduleSource = read("lib/admin/backup-restore.ts");
  for (const banned of ["createClient", "supabase", ".from(", ".rpc(", "service_role"]) {
    assert.ok(!moduleSource.includes(banned), `module must not use ${banned}`);
  }
  for (const path of [
    "app/admin/(protected)/settings/page.tsx",
    "app/admin/(protected)/settings/actions.ts",
    "app/admin/(protected)/settings/backup/route.ts",
    "lib/admin/backup-store.ts",
  ]) {
    const source = read(path);
    assert.ok(!source.includes("backup-restore"), `${path} must not import restore`);
    assert.ok(!source.includes("applyRestoreSynthetic"), `${path} must not apply restore`);
  }
});

test("verifier conditions: string/oversize/duplicate-slug payloads fail closed", async () => {
  const backup = await buildAdminBackup(target, "2026-12-27T00:00:00.000Z");
  assert.deepEqual(await planRestore(JSON.stringify(backup)), {
    ok: false,
    reason: "invalid-payload",
  });
  const oversize = {
    ...backup,
    padding: "x".repeat(5 * 1024 * 1024 + 1),
  };
  assert.deepEqual(await planRestore(oversize), {
    ok: false,
    reason: "payload-too-large",
  });
  const dupSlug = await buildAdminBackup(
    {
      ...target,
      pdf_tools: [
        { id: 20, slug: "merge-pdf", category_id: 1 },
        { id: 21, slug: "merge-pdf", category_id: 1 },
      ],
    },
    "2026-12-27T00:00:00.000Z",
  );
  assert.deepEqual(await planRestore(dupSlug), {
    ok: false,
    reason: "duplicate-row-identity:pdf_tools",
  });
});
