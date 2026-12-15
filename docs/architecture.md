# TerraSift architecture

## Two paths through the same report

```mermaid
flowchart LR
    Citizen[Citizen on Telegram] --> TG[Telegram Bot API]
    TG -->|Authenticated POST| Gateway[API Gateway HTTP API]
    Gateway --> Webhook[Webhook Lambda]
    Webhook -->|Async invoke| Worker[Report worker Lambda]
    Worker -->|Private photos| S3[(Amazon S3)]
    Worker --> Rekognition[Amazon Rekognition]
    Worker --> Polly[Amazon Polly]
    Worker -->|Drafts, reports, history| DB[(DynamoDB reports)]
    Worker --> TG
    TG <--> Team[Maintenance group]
    SSM[SSM SecureString] --> Webhook
    SSM --> Worker
    Pages[GitHub Pages / React] -->|Public GET| Gateway
    Gateway --> Reader[Public API Lambda]
    Reader -->|Scan projected fields| DB
```

The original CloudFormation stack owns the bot, worker, API, stage, table, bucket and permissions. The companion stack adds three GET routes to the existing HTTP API. The site has no write endpoint. The maintenance workflow continues to run in Telegram.

## Record lifecycle

A photo or description starts a report. Photo submissions receive Rekognition labels. Application rules estimate material and priority. A citizen can provide coordinates, enter a landmark or skip the location. Completing the location step moves a draft to open. Maintenance staff can assign, begin or resolve work, and the worker records status events and notifies the citizen.

The public reader accepts the worker’s WTA identifier pattern and historical numeric TS identifiers. It requires a recognised submitted status and a valid creation timestamp. Confirmation and maintenance notification flags record message delivery and may be absent on older reports. Draft pointers and reports awaiting location are excluded. Missing priority appears as **Unspecified**, and unrecognised waste categories appear as **Needs review**.

## Public HTTP API

| Route | Response |
| --- | --- |
| `GET /reports?page=1&pageSize=25` | Newest-first summaries and sanitized event histories, total, page, pageSize, revision and asOf. Page one includes stats. |
| `GET /reports/{id}` | One public report and asOf. Malformed IDs return 400. Missing and unfinished reports return 404. |
| `GET /stats` | Total, four status counts, rounded resolution percentage, counts by waste category and by UTC submission day. |
| `GET /health` | The original webhook Lambda’s health response. |

Pagination is one-based and accepts 1–100 rows per page. A client can send the first page’s revision on subsequent requests. A changed revision returns HTTP 409 and the client restarts its read. The frontend retrieves each page once per refresh and reuses the combined result for filtering, detail views and charts. The table uses India Standard Time for display and date filters. The trend chart labels its UTC day grouping explicitly.

Every report is restricted to `id`, `wasteType`, `priority`, `status`, `createdAt`, `updatedAt` and `history`. Only recognised classification values and timestamped status transitions can leave the Lambda. The drawer shows the creation event and recorded history. Older reports may have a current status without a complete history.

## Refresh and scale

The browser polls every 60 seconds while visible and refreshes on returning to the tab. A warm Lambda reuses a fully read snapshot for 15 seconds. With a visible tab and a healthy connection, an update generally appears within about 75 seconds plus request time and database propagation. A failed refresh retains the previous reading with an offline indicator and its sampling time.

The Lambda requests up to 200 records per DynamoDB scan page and follows LastEvaluatedKey even when a page contains no public reports. Its 100-page safety limit returns 503 for the entire request. It never publishes a partial total. A larger deployment would benefit from a submitted-report index and maintained aggregates. DynamoDB’s page size and eventual consistency also affect scans. [AWS scan documentation](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Scan.html)

## Permissions and operating costs

The reader role can scan one table and write its function logs. Its API Gateway invoke permissions are restricted to the three GET routes. Cross-origin GET responses allow public browsers to read the sanitized JSON without credentials. The existing stage limits traffic with a rate of two requests per second and burst of five. Logs expire after seven days. Each cold reader or expired cache may incur a new scan, so costs grow with traffic and table size.

During setup a temporary, IAM-invoked Lambda uses the original webhook role to call Telegram getMe and getWebhookInfo. Only the public username and a webhook-match flag are returned. The script deletes its temporary function after verification. GitHub Actions only builds and publishes static assets.

The generated neighbourhood illustration is bundled locally. DM Sans and Instrument Serif are distributed by Fontsource under the SIL Open Font License. Lucide supplies the interface icons, and the leaf-pin favicon is custom artwork.
