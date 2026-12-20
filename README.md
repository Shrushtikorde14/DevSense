# DevSense

DevSense is a web application for analyzing uploaded JavaScript and JSX
repositories. It summarizes source relationships and static-analysis findings
in a project dashboard, with analysis history and heuristic health and quality
scores.

## Features

- Register and sign in; authenticated sessions survive page refreshes.
- Upload and manage private repository ZIP archives.
- Inspect analysis history, source-file metrics, findings, and project trends.
- Explore resolved local-import dependency graphs and detected circular
  dependencies.
- Review deterministic health and code-quality estimates and the findings that
  affect them.
- Recover stale analysis jobs and retry project cleanup after a failure.

The analyzer does not execute uploaded code, install repository dependencies,
run tests, measure actual test coverage, or provide security certification.
Its findings and scores are static-analysis estimates.

## Technology

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4
- **Backend:** Node.js, Express 5
- **Database:** MongoDB and Mongoose
- **Authentication and API security:** JWT, bcryptjs, Helmet, CORS, and
  express-rate-limit
- **Uploads and analysis:** Multer, yauzl, Babel parser and traverse
- **Tests:** Node.js built-in test runner

## Architecture

The React single-page application calls the Express API with bearer-token
authentication. The API stores users, projects, immutable analysis snapshots,
dependency graphs, and review findings in MongoDB. Uploaded archives are
stored privately on the backend filesystem. The analyzer safely extracts
supported inputs, scans JavaScript/JSX sources, resolves local imports, builds
the graph, and persists the resulting analysis.

## Demo

[Watch or download the DevSense screen recording](docs/demo/DevSense-demo.mp4).
The video is stored with Git LFS because it exceeds GitHub's regular file-size
limit. Install Git LFS and pull LFS files after cloning to fetch the recording.

## Requirements

- Node.js 22 (see `frontend/.mise.toml`)
- npm
- A reachable MongoDB instance, local or hosted

## Setup

Clone the repository and fetch the demo recording with Git LFS:

```powershell
git lfs install
git clone https://github.com/Shrushtikorde14/DevSense.git
Set-Location DevSense
git lfs pull
```

Create local environment files:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Edit `backend\.env` and set `MONGO_URI` to your MongoDB connection string.
Replace `JWT_SECRET` with a strong random secret; production requires at least
32 characters. Keep `.env` files private and never commit credentials.

The frontend API URL defaults to `http://localhost:5000`. The backend's local
CORS origin defaults to `http://localhost:8443`, the configured Vite development
port. If either address changes, update `VITE_API_URL` in `frontend\.env` and
`FRONTEND_ORIGINS` in `backend\.env` to match.

## Run locally

Start the backend in one PowerShell terminal:

```powershell
Set-Location backend
npm install
npm run dev
```

Start the frontend in a second terminal:

```powershell
Set-Location frontend
npm install
npm run dev
```

Open the URL Vite prints (default `http://localhost:8443`), register an
account, and upload a ZIP archive.

## Validation

Run the backend tests from `backend`:

```powershell
npm test
```

Run the frontend checks from `frontend`:

```powershell
npm test
.\node_modules\.bin\tsc.cmd --noEmit
npm run build
```

The MongoDB integration test requires a dedicated test database configured
through `MONGODB_TEST_URI`. Do not point destructive tests at a personal or
production database.

## Analysis scope and limitations

- Repository analysis currently supports JavaScript and JSX source files, not
  TypeScript or TSX.
- Import and graph findings describe statically resolved imports; the analyzer
  does not run the application.
- A detected test filename is only a signal. Tests are not run and coverage
  is not measured.
- Scores are deterministic heuristics, not runtime quality measurements or
  security ratings.
- Authentication tokens are stored in browser local storage. This preserves
  sessions across refreshes, but a successful cross-site scripting attack
  against the frontend origin could access the token.

## AI development experience

Code0 was used as a coding assistant to inspect the existing implementation,
help with focused fixes, and add regression tests. Changes were reviewed and
validated rather than treated as correct without verification. Examples of
Code0-assisted work include:

1. Diagnosing and fixing frontend/backend local CORS configuration.
2. Investigating authentication session restoration and bearer-token API calls.
3. Improving owner-checked project deletion and retryable cleanup.
4. Hardening ZIP upload handling and stale analysis-job recovery.
5. Fixing dependency graph false self-cycles caused by CSS/JSON import
   resolution and adding regression tests.

## Repository

[Shrushtikorde14/DevSense on GitHub](https://github.com/Shrushtikorde14/DevSense)
