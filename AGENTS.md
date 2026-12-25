# ATLAS – Urban Autonomous Grid · Deployment & Workflow Rules

Repository: `ANANDMOHOD17/ATLAS-Urban-Autonomous-Grid` (default branch: `main`)  
Live Frontend (GitHub Pages): `https://anandmohod17.github.io/ATLAS-Urban-Autonomous-Grid/`  
Live Backend (Render Free Docker): `https://atlas-smart-city-backend.onrender.com` (`/health`)

## Mandatory Post-Change Deployment Workflow

Whenever finishing a code change in this project (unless the user explicitly asks to keep changes local):

1. **Build & Verify Errors**: Run `npx tsc --noEmit` and `npm run build` and confirm exit code `0` with zero errors.
2. **Secret Safety Check**: Run `git status -s` and `git diff --cached --name-only` to ensure NO `.env`, `.env.*` (except `.env.example`), `*.key`, `bootstrap_access.local`, database files, or secrets are staged or committed.
3. **Commit & Push Safely**: Stage only intended files, commit with a clear message, and push to `origin main`. **Never force push (`--force` / `--force-with-lease`).**
4. **Confirm Deployment**: Wait for GitHub Actions workflow **`Deploy to GitHub Pages`** (`.github/workflows/deploy-pages.yml`) to complete with `success` (and check Render `/health` if `backend/` or `render.yaml` changed). Note that `deploy` depends on `build`, so a failed build leaves the live site untouched.
5. **Verify Live Site**: Fetch/open `https://anandmohod17.github.io/ATLAS-Urban-Autonomous-Grid/` (and `https://atlas-smart-city-backend.onrender.com/health` when applicable) and confirm the change is live with no broken base paths (`VITE_BASE_PATH=/ATLAS-Urban-Autonomous-Grid/`).

## Boundaries

- Keep `deploy/` untouched unless explicitly asked to modify Oracle Cloud configs.
- Keep `render.yaml` aligned to `branch: main` with `autoDeploy: true` and `healthCheckPath: /health`.
- Never disable or bypass authentication, RBAC, Privacy Shield redaction, or secret protections.
