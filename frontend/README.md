# DevSense frontend

The React app connects to the DevSense API for authentication, project storage,
repository analysis, dependency graphs, and findings.

## Run locally

1. Start the backend first. Follow [the backend setup](../backend/README.md) and
   make sure MongoDB is available.
2. From this directory, create `.env` from `.env.example` and set
   `VITE_API_URL` to the backend origin (default `http://localhost:5000`).
3. Install dependencies and start Vite:

   ```powershell
   Copy-Item .env.example .env
   npm install
   npm run dev
   ```

4. Open the URL printed by Vite, create an account, and upload a ZIP archive.

Uploads are limited to 10 MB and the backend currently analyzes JavaScript and
JSX sources. Authentication tokens are stored in browser local storage so a
session survives page refreshes. Password recovery and profile updates are not
implemented by the API yet.

## Validation

```powershell
npm run build
.\node_modules\.bin\tsc.cmd --noEmit
```
