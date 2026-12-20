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
cannot be reached or `MONGO_URI` is missing.

## Collections and relationships

- `users`: normalized, unique email; passwords are bcrypt-hashed before save
  and excluded from normal queries and JSON responses.
- `projects`: owned by a user through `ownerId`; stores upload and analysis
  lifecycle states and upload metadata. The internal `uploadedFilePath` is
  excluded from normal queries and serialized responses.
- `analyses`: immutable analysis snapshots linked to a project. Metrics and
  scores are computed from uploaded JavaScript/JSX; coverage remains `null`
  until a real coverage source is available.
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
`cleanup_failed`; an authenticated retry resumes the idempotent cleanup. A
stale in-progress claim can also be retried after five minutes. This ordered
strategy avoids requiring MongoDB replica-set transactions, and keeps the
project available for recovery because filesystem operations cannot join a
MongoDB transaction.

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

The analysis is heuristic: import resolution, test-file detection, duplicate
line indicators and scores do not replace runtime tests, coverage measurement,
or a security audit. An analysis is saved as a new history record; the
dependency graph and findings are linked to that record.
Score components are weighted rule-based indicators derived from scanned
files, imports, tests detected, and parser findings. They are not security
ratings, and should be interpreted alongside the recorded metrics and findings.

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
