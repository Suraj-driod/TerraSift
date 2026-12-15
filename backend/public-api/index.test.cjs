const { test } = require("node:test");
const assert = require("node:assert/strict");
const { publicReport, readSnapshot, createHandler } = require("./index.cjs");
const at = "2026-12-14T19:54:55.000Z";
const sample = (id = "WTA-ABC123", status = "open") => ({
  id: { S: id },
  status: { S: status },
  createdAt: { S: at },
  wasteType: { S: "Plastic (AI estimate)" },
  chat: { S: "private" },
  description: { S: "private" },
});

test("publishes only allowlisted fields, enum values and valid timeline events", () => {
  const item = sample("TS-123", "resolved");
  item.history = {
    L: [
      { S: at + "|resolved" },
      { S: at + "|private" },
      { S: at + "|assigned|private" },
    ],
  };
  item.wasteType.S = "private";
  item.priority = { S: "private" };
  assert.deepEqual(publicReport(item), {
    id: "TS-123",
    status: "resolved",
    createdAt: at,
    updatedAt: at,
    history: [{ at, status: "resolved" }],
    priority: "Unspecified",
    wasteType: "Needs review",
  });
});
test("excludes pointers, drafts, unsupported states and incomplete records", () => {
  for (const item of [
    sample("DRAFT#123"),
    sample("TS-5", "awaiting_location"),
    {},
    sample("TS-22", "other"),
    { ...sample(), createdAt: { S: "invalid" } },
  ])
    assert.equal(publicReport(item), null);
});
test("follows every scan page including empty pages before calculating totals", async () => {
  const cursor = { id: { S: "DRAFT#123" } };
  const snapshot = await readSnapshot(async (key) =>
    key
      ? { Items: [sample(), sample("TS-12", "resolved")] }
      : { Items: [], LastEvaluatedKey: cursor },
  );
  assert.equal(snapshot.stats.total, 2);
  assert.equal(snapshot.stats.resolutionRate, 50);
  assert.deepEqual(snapshot.stats.byCategory, { Plastic: 2 });
  assert.deepEqual(snapshot.stats.byDay, { "2026-12-14": 2 });
  assert.equal(
    (await readSnapshot(async () => ({ Items: [] }))).stats.resolutionRate,
    0,
  );
});
test("bounds scans and never publishes partial statistics", async () => {
  const handler = createHandler(async () => ({
    Items: [],
    LastEvaluatedKey: { id: { S: "TS-1" } },
  }));
  assert.equal((await handler({ routeKey: "GET /stats" })).statusCode, 503);
});
test("shares a short cache across routes and enforces pagination and revision", async () => {
  let reads = 0;
  const handler = createHandler(async () => {
    reads++;
    return { Items: [sample(), sample("TS-12")] };
  });
  const list = (queryStringParameters) =>
    handler({ routeKey: "GET /reports", queryStringParameters });
  const data = JSON.parse((await list({ pageSize: "1" })).body);
  assert.equal(data.reports.length, 1);
  assert.equal(data.total, 2);
  assert.notEqual(
    JSON.parse(
      (await list({ page: "2", pageSize: "1", revision: data.revision })).body,
    ).reports[0].id,
    data.reports[0].id,
  );
  assert.equal((await list({ revision: "outdated" })).statusCode, 409);
  assert.equal((await list({ page: "0" })).statusCode, 400);
  assert.equal((await list({ pageSize: "101" })).statusCode, 400);
  const detail = (id) =>
    handler({ routeKey: "GET /reports/{id}", pathParameters: { id } });
  assert.equal((await detail("TS-12")).statusCode, 200);
  assert.equal((await detail("TS-1")).statusCode, 404);
  assert.equal((await detail("bad")).statusCode, 400);
  assert.equal(reads, 1);
});
