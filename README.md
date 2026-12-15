# TerraSift

**AI-Powered Waste Detection and Community Reporting System**  
## Suraj Pednekar · **SDA 2.0 AWS - 09** · ECE  Zeal College of Engineering ##

*Cleaner Environment. Smarter Communities. Real Impact.*

TerraSift gives residents a way to report neighbourhood waste and follow a cleanup from submission to resolution. Citizens send a photo or description to the Telegram bot. AWS processes the report and the maintenance team receives a Telegram card. The public website reads the same DynamoDB records, so a status update made by the team appears on the dashboard.

[Report waste on Telegram](https://t.me/TerraSift_Bot) · [Public API statistics](https://wzro8ed604.execute-api.ap-south-1.amazonaws.com/stats) · [Architecture and API reference](docs/architecture.md)

![TerraSift landing page with the neighbourhood illustration and community impact figures](docs/screenshots/landing.png)

## Run the website

Use Node.js 24 and npm. From the repository root on this computer, run:

```powershell
npm install
npm run dev
```

Open the TerraSift URL printed by Vite, normally [the local landing page](http://localhost:5173/TerraSift/). The [reports dashboard](http://localhost:5173/TerraSift/#/reports) supports direct links and refreshes on GitHub Pages. The local project is already configured to use the deployed AWS API.

For a fresh clone, copy `frontend/.env.example` to `frontend/.env.local` and set these **public** values, or run the AWS setup script below to discover them. Restart Vite after changing configuration.

| Variable | Value for this deployment |
| --- | --- |
| `VITE_API_BASE_URL` | `https://wzro8ed604.execute-api.ap-south-1.amazonaws.com` |
| `VITE_TELEGRAM_BOT_USERNAME` | `TerraSift_Bot` |
| `VITE_GITHUB_URL` | Optional repository URL. The Pages workflow sets it automatically. |

```powershell
npm run build
npm run preview
```

The build is in `frontend/dist/`. The production preview normally opens at [localhost port 4173](http://localhost:4173/TerraSift/).

## Features

- **Citizen reporting.** Submit images or text, share a location or skip it, track earlier reports and request a spoken status update.
- **Maintenance dispatch.** A dedicated group receives report cards. Team updates reach the original reporter.
- **Community impact.** The landing page displays live counts, resolution rate and the five most recent submissions. A failed refresh identifies the last available reading.
- **Public dashboard.** Search by ID or category, filter by status, priority, category and date range, sort by time, choose a page size and open a keyboard-accessible report timeline.
- **Analytics.** Explore status distribution, waste categories and submission counts by day. Charts use all submitted reports, independently of table filters.
- **Public data protection.** The reader publishes a field allowlist. Citizen identities, coordinates, photographs, Telegram identifiers and free-text messages stay outside the website.
- **Legacy support.** Both WTA and TS report IDs are supported. Missing priority and missing history are displayed explicitly.

![Community Reports dashboard showing live submitted reports and analytics](docs/screenshots/reports.png)

[Mobile landing page](docs/screenshots/landing-mobile.png) · [Mobile dashboard](docs/screenshots/reports-mobile.png)

## How a report reaches the website

```mermaid
flowchart LR
    C[Citizen] --> T[Telegram]
    T --> G[API Gateway]
    G --> H[Webhook Lambda]
    H --> W[Worker Lambda]
    W --> D[(DynamoDB)]
    W --> M[Maintenance group]
    M -->|Status change| T
    W -->|Citizen notification| T
    F[React on GitHub Pages] -->|GET reports| G
    G --> R[Read-only Lambda]
    R -->|Read submitted reports| D
```

Rekognition supplies image labels. Application rules estimate the waste category and priority. S3 stores photos privately, Polly produces voice updates, and Parameter Store holds the Telegram token. The frontend uses React, Vite, React Router, Lucide and Recharts with locally bundled fonts and responsive CSS. The existing AWS stack uses CloudFormation, IAM and CloudWatch. [Detailed architecture](docs/architecture.md)

## Deploy or update the AWS reader

The public API is deployed in Mumbai (`ap-south-1`). The original stack is `terrasift-course`, and the reader is owned by `terrasift-course-public-api`. Use the configured AWS CLI v2 profile and run the following from the repository root:

```powershell
.\scripts\Deploy-PublicApi.ps1
.\scripts\Verify-Live.ps1
```

The deployment script reads the original stack outputs, discovers the HTTP API and table, generates the companion template and deploys it. It verifies the public routes, checks the Telegram username and active webhook from AWS, and writes the public settings to the ignored `frontend/.env.local`. It supports `-StackName` and `-Region`. The deployment identity needs CloudFormation, IAM role creation/pass-role, Lambda, API Gateway and log-group management permissions for this extension. The verification script needs stack read access and DynamoDB Scan.

The original bot source, templates, tests and first-install scripts are kept together in `backend/telegram/` to preserve their relative paths. Its README covers the initial Telegram setup. Website updates use the companion deployment script above.

## GitHub Pages

1. Upload this repository to GitHub under the name **TerraSift** with **main** as its default branch.
2. In **Settings → Secrets and variables → Actions → Variables**, add `VITE_API_BASE_URL` and `VITE_TELEGRAM_BOT_USERNAME` using the values above.
3. In **Settings → Pages → Build and deployment**, choose **GitHub Actions**.
4. Run **Deploy TerraSift to GitHub Pages** in the Actions tab, or push to main. The workflow installs the locked dependencies, runs backend tests, builds the frontend and publishes only `frontend/dist`.

The published site uses `https://<github-username>.github.io/TerraSift/`. The Vite base path must match the repository name, including letter case. Hash routing keeps the reports page available after a browser reload. [Vite Pages deployment guide](https://vite.dev/guide/static-deploy.html#github-pages)

## Verification and demonstration

```powershell
npm test
.\scripts\Verify-Live.ps1
```

For browser checks, build the app and keep `npm run preview` running in another terminal. Then run `npm run test:browser`. The suite uses installed Microsoft Edge on Windows. On Linux, install Playwright Chromium with `npx playwright install chromium`. Set `CAPTURE_SCREENSHOTS=1` to regenerate the four README images from the live site.

The live API and table comparison on 15 December 2026 found two submitted reports, one open and one resolved, for a 50% resolution rate. An unfinished draft and a pointer were excluded. These figures describe that verification run. The application reads its numbers from AWS.

For a live class demonstration, send a genuine waste photo or description to the bot, finish or skip the location step, then search the report ID on the dashboard. A maintenance group member can tap **In Progress** or **Resolved**. Refresh the dashboard after the API cache expires or let the visible tab poll automatically. The API caches a full reading for up to 15 seconds and the browser polls every 60 seconds. Automated browser tests exercise creation and status-change visibility with isolated responses. Testing did not submit a new incident or change a real maintenance record.

## Repository layout

| Location | Contents |
| --- | --- |
| `frontend/` | Landing page, reports dashboard, artwork, local configuration example and Vite build |
| `backend/telegram/` | Original webhook, worker, AWS template generator, deployment scripts and tests |
| `backend/public-api/` | Public field allowlist, paginated scan, HTTP handlers and tests |
| `infrastructure/cloudformation/` | Companion stack template generator |
| `scripts/` | Repeatable AWS deployment, bot identity verification and database comparison |
| `tests/` | Desktop and mobile browser verification |
| `docs/` | Architecture, public API reference and verified screenshots |
| `.github/workflows/` | GitHub Pages deployment |

The original local project description is preserved and excluded from Git. Local environment files, dependency directories and generated builds are also ignored.
