const { createHash } = require("node:crypto");

const reportId = /^(?:TS-\d{1,20}|WTA-[A-Z0-9]{6,12})$/;
const statuses = ["open", "assigned", "in_progress", "resolved"];
const categories = [
  "Plastic",
  "Paper",
  "Metal",
  "Glass",
  "Organic",
  "Mixed materials",
  "General waste",
  "Overflowing bin",
  "Open dumping / street garbage",
  "Needs review",
];
const priorities = ["Low", "Medium", "High"];
function timestamp(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(
      value,
    )
  )
    return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function publicReport(item) {
  const id = item.id?.S;
  const status = item.status?.S;
  const createdAt = timestamp(item.createdAt?.S);
  if (!reportId.test(id) || !statuses.includes(status) || !createdAt)
    return null;
  const history = [];
  for (const event of item.history?.L || []) {
    const [time, state, extra] = (event.S || "").split("|");
    const at = timestamp(time);
    if (at && statuses.includes(state) && extra === undefined)
      history.push({ at, status: state });
  }
  history.sort((a, b) => a.at.localeCompare(b.at));
  const rawType = item.wasteType?.S?.replace(
    / \(AI estimate\)$/i,
    "",
  ).toLowerCase();
  return {
    id,
    status,
    createdAt,
    history,
    updatedAt: timestamp(item.updatedAt?.S) || history.at(-1)?.at || null,
    wasteType:
      categories.find((type) => type.toLowerCase() === rawType) ||
      "Needs review",
    priority:
      priorities.find(
        (value) => value.toLowerCase() === item.priority?.S?.toLowerCase(),
      ) || "Unspecified",
  };
}

function summarize(reports) {
  const byStatus = Object.fromEntries(statuses.map((status) => [status, 0]));
  const byCategory = {};
  const byDay = {};
  for (const report of reports) {
    byStatus[report.status]++;
    byCategory[report.wasteType] = (byCategory[report.wasteType] || 0) + 1;
    const day = report.createdAt.slice(0, 10);
    byDay[day] = (byDay[day] || 0) + 1;
  }
  return {
    total: reports.length,
    byStatus,
    byCategory,
    byDay,
    resolutionRate: reports.length
      ? Math.round((100 * byStatus.resolved) / reports.length)
      : 0,
  };
}

async function readSnapshot(scan) {
  const items = new Map();
  let cursor;
  let pages = 0;
  do {
    if (++pages > 100) throw new Error("Scan budget exceeded");
    const page = await scan(cursor);
    for (const item of page.Items || []) {
      const report = publicReport(item);
      if (report) items.set(report.id, report);
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  const reports = [...items.values()].sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
  );
  const revision = createHash("sha256")
    .update(JSON.stringify(reports))
    .digest("hex");
  return {
    reports,
    revision,
    stats: summarize(reports),
    asOf: new Date().toISOString(),
  };
}

const respond = (statusCode, value) => ({
  statusCode,
  headers: {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "cache-control": "no-store",
  },
  body: JSON.stringify(value),
});

function createHandler(scan) {
  let cached;
  return async (event) => {
    const route = event.routeKey;
    const query = event.queryStringParameters || {};
    const id = event.pathParameters?.id;
    if (!["GET /reports", "GET /stats", "GET /reports/{id}"].includes(route))
      return respond(404, { error: "Unknown route" });
    if (route === "GET /reports/{id}" && !reportId.test(id))
      return respond(400, { error: "Invalid report ID" });
    const page = Number(query.page ?? 1);
    const size = Number(query.pageSize ?? 25);
    if (
      route === "GET /reports" &&
      (!Number.isSafeInteger(page) ||
        page < 1 ||
        !Number.isInteger(size) ||
        size < 1 ||
        size > 100)
    )
      return respond(400, { error: "Invalid pagination" });
    try {
      if (!cached || Date.now() - Date.parse(cached.asOf) >= 15000)
        cached = await readSnapshot(scan);
      const { reports, stats, asOf, revision } = cached;
      if (route === "GET /stats") return respond(200, { stats, asOf });
      if (route === "GET /reports/{id}") {
        const report = reports.find((row) => row.id === id);
        return report
          ? respond(200, { report, asOf })
          : respond(404, { error: "Report not found" });
      }
      if (query.revision && query.revision !== revision)
        return respond(409, { error: "Reports changed. Refresh the list." });
      const start = (page - 1) * size;
      return respond(200, {
        reports: reports.slice(start, start + size),
        total: stats.total,
        page,
        pageSize: size,
        asOf,
        revision,
        ...(page === 1 && { stats }),
      });
    } catch (error) {
      console.error("Public report read failed", error.name);
      return respond(503, { error: "Reports temporarily unavailable" });
    }
  };
}

let client;
exports.handler = createHandler((cursor) => {
  const { DynamoDBClient, ScanCommand } = require("@aws-sdk/client-dynamodb");
  client ||= new DynamoDBClient({});
  return client.send(
    new ScanCommand({
      TableName: process.env.TABLE,
      Limit: 200,
      ExclusiveStartKey: cursor,
      ProjectionExpression: "id,#s,wasteType,priority,createdAt,updatedAt,#h",
      ExpressionAttributeNames: { "#s": "status", "#h": "history" },
    }),
  );
});
Object.assign(exports, { publicReport, readSnapshot, createHandler });
