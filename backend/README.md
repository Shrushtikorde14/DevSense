# DevSense backend database

## Start locally

Use Node.js 20 or later. From this directory:

```powershell
Copy-Item .env.example .env
npm install
npm run dev
```

Set `MONGO_URI` to a local MongoDB or Atlas connection string and replace
`JWT_SECRET` with a long random secret in `.env`. Do not commit `.env`; keep
credentials out of logs and source control. The API does not start if MongoDB
cannot be reached or `MONGO_URI`/`JWT_SECRET` is missing. In production,
`JWT_SECRET` must be at least 32 characters and non-placeholder, and
`FRONTEND_ORIGINS` must list comma-separated trusted HTTP(S) origins (for
example, `https://app.example.com`). Local development defaults CORS to
`http://localhost:8443`, which is the frontend's configured Vite development
port.

Registration is limited to five attempts per IP per hour; login is limited to
ten attempts per IP per 15 minutes. Configure a trusted proxy explicitly when
deploying behind one; do not enable blanket proxy trust.

## Collections and relationships

- `users`: normalized, unique email; passwords are bcrypt-hashed before save
  and excluded from normal queries and JSON responses.
- `projects`: owned by a user through `ownerId`; stores upload and analysis
  lifecycle states and upload metadata. The internal `uploadedFilePath` is
  excluded from normal queries and serialized responses.
- `analyses`: immutable analysis snapshots linked to a project. Metrics and
  scores are computed from uploaded JavaScript/JSX; coverage remains `null`
  until a real coverage source is available. Internal upload job IDs are
  excluded from normal queries and API responses.
- `dependencies`: one graph per analysis, linked to both project and analysis.
  Node/edge totals are derived from the graph arrays.
- `reviews`: individual findings linked to the project and analysis.

MongoDB references are not foreign-key constraints. Project API queries must
continue to filter by both project ID and the authenticated `ownerId`; future
analysis, dependency and review endpoints verify ownership of the parent
project before returning project data.

## Project deletion and cleanup recovery

Project deletion is an owner-scoped, retryable cleanup workflow rather than a
MongoDB cascade. It first claims the project and blocks uploads while an
analysis is processing or deletion is underway. It then removes dependencies,
reviews, every historical analysis, the private ZIP archive, and finally the
project document. Missing archive files are treated as already removed.

The project remains as a private cleanup marker until every step succeeds. If
database or filesystem cleanup fails, the API returns an error and records
`cleanup_failed`; an authenticated retry re-runs the idempotent cleanup. A
deletion lease is renewed while work is active and fenced by a unique attempt
ID, so a stale request cannot finalize or mark a newer attempt as failed. A
stale in-progress claim can be retried after five minutes. This ordered strategy
avoids requiring MongoDB replica-set transactions; database and filesystem
operations are not atomic.

## Repository analysis

`POST /api/projects/:id/upload` accepts one ZIP archive in multipart form-data
under the field name `file` and runs the static analysis pipeline. The backend
does not execute repository code or install dependencies. It extracts only
JavaScript-family source files and `package.json` into a temporary directory,
then removes that directory after processing. Successfully validated archives
are stored privately under `backend/uploads` with a generated UUID filename;
the original filename, stored filename, byte size, upload status and timestamp
are recorded on the project. The storage path is never returned by the API.
Failed uploads are removed, and replacing a successful upload removes its old
archive. Compressed uploads are limited to 10 MB, archives to 5,000 entries
and 100 MB expanded, source files to 2 MB each, and repositories to 1,500
source files.

Interrupted processing jobs heartbeat while active. A job whose heartbeat is
stale for five minutes is marked failed; only data tagged with that upload job
ID and its private staged archive are cleaned. Cleanup remains pending and is
retried if any step fails. A new upload is blocked until that cleanup finishes.

The analysis is heuristic and never executes uploaded code. Simple valid-JSON
`jsconfig.json` and `tsconfig.json` `compilerOptions.paths` aliases are used;
TypeScript/TSX source files are not analyzed. Static string imports, literal
`require()` and literal `import()` are resolved. CSS/JSON and recognized asset
imports are not reported as missing JavaScript dependencies.

Graph edges represent resolved local imports. Cyclic components are strongly
connected components; the API includes one verified cycle path per component
and all edges that participate in cycles. It does not enumerate every simple
cycle.

Scores are deterministic static-analysis estimates, not runtime test results,
actual test coverage, security ratings, or certification. Scores are clamped
and rounded to 0–100:

- Complexity: 100 minus 8 per file over 300 lines and 8 per file over 20
  function declarations/expressions.
- Dependency health: 100 minus 20 per cyclic component, 6 per unresolved local
  import, 4 per file with fan-out over 10, and 2 per detected unused declared
  package.
- Maintainability: 100 minus 12 per file over 300 lines and 8 per repeated
  source-line indicator.
- Test signals: 100 when a likely test file is detected, otherwise 40. This is
  only a filename heuristic; tests are not run and coverage is not measured.
- Code hygiene: 100 minus 15 per source/config parse issue and 2 per TODO,
  FIXME or HACK marker.

Engineering health is the weighted mean of those dimensions using weights
25/25/20/20/10. Code quality is the unweighted mean of complexity,
maintainability and code hygiene. Missing unused-dependency data is `null` and
does not reduce a score. Parse errors are surfaced and mark complexity/import
signals incomplete. Dimension-level score drivers are returned with the
analysis. The weights and thresholds remain heuristics, not objective measures.

Keep `UPLOAD_DIRECTORY` stable for stored archives. During a storage migration,
temporarily set `UPLOAD_DIRECTORY_PREVIOUS` to the old directory (comma-separated
if there is more than one) so cleanup can safely remove UUID archives there.
Only direct UUID-named ZIP files under these configured directories are eligible
for deletion.

The React app stores its bearer token in `localStorage` to restore sessions.
Any successful XSS in the frontend origin could read that token; avoid unsafe
HTML rendering and keep dependencies updated. A cookie migration has not been
made.

## Indexes

- `users`: unique `email`.
- `projects`: `ownerId`.
- `analyses`: `{ projectId, createdAt }` (newest analysis first).
- `dependencies`: `projectId` and unique `analysisId` (prevents duplicate
  graph documents for one analysis).
- `reviews`: `{ projectId, severity, createdAt }`,
  `{ projectId, fileName, createdAt }`, and `analysisId`.

Mongoose creates indexes declared by each schema when its model is initialized.
Empty collections may not appear in Atlas or Compass until a document is first
inserted. Existing duplicate emails must be resolved before MongoDB can create
the unique email index.

## Tests

```powershell
npm test
```

The default suite checks schema validation, password hashing/serialization,
graph consistency and owner-scoped project lookups without connecting to a
database. The persistence integration test is skipped unless
`MONGODB_TEST_URI` is set. Use a test-only MongoDB connection; the test creates
and drops a uniquely named `devsense_test_*` database.

```powershell
$env:MONGODB_TEST_URI = "mongodb://127.0.0.1:27017"
npm test
Remove-Item Env:MONGODB_TEST_URI
```

## Verify in MongoDB Atlas or Compass

Connect using the same URI as `MONGO_URI`, then select its database. After
registering and creating a project, inspect `users` and `projects`; analysis
collections appear after analysis documents are written. Inspect the Indexes
tab to verify the indexes above. User documents should contain a bcrypt hash
in `password`, never the submitted password. API responses omit that field.

## Postman

Start the backend, then use `http://localhost:5000` as the base URL.

1. Register: `POST /api/auth/register`

   ```json
   {
     "name": "DevSense user",
     "email": "developer@example.com",
     "password": "replace-with-a-private-password"
   }
   ```

2. Log in: `POST /api/auth/login` with the same email/password. Copy `token`
   from the response.
3. For the project requests below, choose **Authorization → Bearer Token** and
   enter that token.
4. Create project: `POST /api/projects`

   ```json
   {
     "name": "Sample React repository",
     "description": "A project for a database smoke test"
   }
   ```

   Expect `201 Created`. Save `project._id` from the response.
5. List projects: `GET /api/projects`.
6. Get one project: `GET /api/projects/<projectId>`.
7. Upload and analyze a repository: `POST /api/projects/<projectId>/upload`
   with **Body → form-data**, key `file` (type **File**), and a `.zip` archive.
   Expect `201 Created`; save `analysisId` from the response.
8. Check upload and analysis status:
   `GET /api/projects/<projectId>/upload-status`.
9. List analysis history: `GET /api/projects/<projectId>/analysis`.
10. Get one analysis, including file metrics and a derived file tree:
   `GET /api/projects/<projectId>/analysis/<analysisId>`.
11. Get its dependency graph:
    `GET /api/projects/<projectId>/dependencies?analysisId=<analysisId>`.
12. Filter findings, for example:
    `GET /api/projects/<projectId>/reviews?analysisId=<analysisId>&severity=high`.
13. Estimate static change impact:
    `GET /api/analysis/<analysisId>/impact?file=src/App.jsx`.
14. Delete the project: `DELETE /api/projects/<projectId>`.

All analysis and project routes require the Bearer token and verify project
ownership. Uploads are rate-limited to 10 attempts per IP per 15 minutes.

## Seed demo user and project

The demo seed creates one account and one project in `pending` state. It does
not create analysis scores, dependency graphs, or review findings.

From the backend directory, explicitly opt in and provide a demo password:

```powershell
$env:SEED_DEMO_DATA = "true"
$env:DEMO_USER_PASSWORD = "choose-a-local-demo-password"
npm run seed:demo
Remove-Item Env:SEED_DEMO_DATA
Remove-Item Env:DEMO_USER_PASSWORD
```

The script uses `MONGO_URI` from `.env`, refuses to run when
`NODE_ENV=production`, and can be run again without creating a duplicate demo
user or project. It keeps an existing demo account's password synchronized
with `DEMO_USER_PASSWORD`. Use a development database; never use a real user's
email or password for demo data.
