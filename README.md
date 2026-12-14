# Claims Tracker

A web app that helps dental and medical billing staff track insurance claims from submission to payment, log denials, and work aging AR.

> **Status:** Complete. Sprint 1 (MVP), Sprint 2 (CI/CD pipeline to Google Cloud Run), and Sprint 3 (search/filters, follow-up dates, payer report, denial code explainer) are done.

## Project Links
- Jira board: (https://londynsworkspace-39665940.atlassian.net/jira/software/projects/CT/boards/34)
- Confluence space:https://londynsworkspace-39665940.atlassian.net/jira/software/projects/CT/boards/34
- Live app (Google Cloud Run): https://claims-tracker-869177360535.us-central1.run.app/

> Note: Atlassian's free plan doesn't allow public/anonymous viewing for Jira or Confluence. Happy to add you as a viewer — just reply with the email you'd like me to use.

## MVP Features (Sprint 1)
| Feature | Jira story | Status |
|---------|------------|--------|
| Add a new claim with required-field validation | CT-4 | Done |
| View all claims (newest first, with age in days) | CT-5 | Done |
| Update claim status (Submitted, Pending, Paid, Denied, Appealed) | CT-6 | Done |
| App containerized and deployed to Cloud Run | CT-8 | Done (Sprint 2) |
| AR aging dashboard (0–30, 31–60, 61–90, 90+ days) | CT-32 | Done |
| Log a denial code and notes on a claim | CT-33 | Done |

## Sprint 3 Features
| Feature | What it does |
|---------|--------------|
| Search and filters | Search by patient ID or procedure code; filter by payer, status, or overdue follow-ups |
| Follow-up dates | Set a follow-up date on any claim; overdue ones are highlighted with a banner count |
| Payer report | Claims, billed, paid, outstanding, and denial rate for each insurance company |
| Denial code explainer | Click "Explain code" on a denial to see what the code means and the next step (CO-4, 16, 18, 22, 27, 29, 45, 50, 96, 97, 119, 197; PR-1, 2, 3) |
| Safer rendering | User-entered text is escaped before it's shown on the page |

## Tech Stack
| Layer | Technology |
|-------|------------|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express |
| Data | In-memory store with fictional demo data (resets when the app restarts) |
| Testing | Jest, Supertest |
| Containers | Docker |
| CI/CD | GitHub Actions (tests on every push and PR; auto-deploy to Cloud Run on merge to main) |
| Hosting | Google Cloud Run |

## Project Structure
```
claims-tracker-final/
├── public/              # Frontend (index.html, style.css, app.js)
├── tests/               # Jest + Supertest API tests
├── .github/workflows/   # GitHub Actions CI
├── server.js            # Express API
├── Dockerfile
└── package.json
```

## API Endpoints
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check used by the deploy pipeline |
| GET | `/api/claims` | List claims, newest first. Optional: `?search=`, `?payer=`, `?status=`, `?overdue=true` |
| GET | `/api/payers` | List of payer names |
| GET | `/api/reports/payers` | Totals and denial rate by payer |
| GET | `/api/denial-codes/:code` | Plain-language explanation and next step for a denial code |
| PUT | `/api/claims/:id/follow-up` | Set or clear a follow-up date (`YYYY-MM-DD`) |
| POST | `/api/claims` | Add a claim |
| PUT | `/api/claims/:id` | Update a claim's status |
| POST | `/api/claims/:id/denials` | Log a denial code and notes |
| GET | `/api/claims/aging` | Unpaid claims grouped by aging bucket |

## Setup

### Run locally
```bash
git clone https://github.com/Londyn03/claims-tracker-final.git
cd claims-tracker-final
npm install
npm start
```
Open http://localhost:8080

### Run tests
```bash
npm test
```

### Run with Docker
```bash
docker build -t claims-tracker .
docker run -p 8080:8080 claims-tracker
```
Open http://localhost:8080

### Deploy to Google Cloud Run (manual)
```bash
gcloud run deploy claims-tracker --source . --region us-central1 --allow-unauthenticated
```

## CI/CD Pipeline (GitHub Actions)
The workflow lives in `.github/workflows/ci.yml`.

| When | What happens |
|------|--------------|
| Push or pull request to `main` | **Test job:** installs dependencies and runs the Jest test suite |
| Push/merge to `main` and tests pass | **Deploy job:** signs in to Google Cloud and deploys to Cloud Run with `gcloud run deploy --source .` |
| After every deploy | **Health check:** calls `/health` up to 5 times. If it fails, traffic is sent back to the previous working revision and the job fails |

If any test fails, the deploy job is skipped, so broken code never reaches production.

### Required GitHub Secrets
| Secret | What it is |
|--------|------------|
| `GCP_PROJECT_ID` | Your Google Cloud project ID |
| `GCP_SA_KEY` | JSON key for a service account with these roles: Cloud Run Admin, Cloud Build Editor, Artifact Registry Administrator, Storage Admin, Service Account User, Service Usage Consumer |

### Environment Variables
| Variable | Default | Notes |
|----------|---------|-------|
| `PORT` | `8080` | Set automatically by Cloud Run |

### Manual rollback
```bash
gcloud run revisions list --service claims-tracker --region us-central1
gcloud run services update-traffic claims-tracker --region us-central1 --to-revisions REVISION_NAME=100
```

## Development Workflow
- Each feature was built on its own branch (`feature/claims-api`, `feature/frontend-dashboard`, `feature/docker-ci`, `docs/readme-update`) and merged into `main` through a pull request.
- GitHub Actions runs the test suite on every push and pull request, and deploys to Cloud Run automatically when tests pass on `main`.

## AI Tool Usage
| Tool | What I used it for |
|------|--------------------|
| Claude (Anthropic) | Generated the starting Express API, frontend, Jest tests, Dockerfile, GitHub Actions workflow, and README draft from my Jira user stories and acceptance criteria |
| Claude (Anthropic) | Planned the Jira epics, user stories, subtasks, and sprints in Unit 11 |

I reviewed and tested all AI-generated code, ran the test suite locally, and adjusted it to match my acceptance criteria.

## Data Privacy
This project uses fictional demo data only. No real patient information (PHI) is stored or sent anywhere.
