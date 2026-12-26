# DEPLOY — publishing the PoC to GitHub Pages via SSH

Target: a proof-of-concept repo at **`github.com/darrendavidprice/fse-lifecycle-poc`**,
served at **`https://darrendavidprice.github.io/fse-lifecycle-poc/`**.

The app is a static Vite build using `base: './'` and **HashRouter**, so
it runs correctly under the `/fse-lifecycle-poc/` project subpath with no
server rewrites. A GitHub Actions workflow (`.github/workflows/deploy.yml`,
already in the repo) builds and publishes `dist/` on every push to `main`.

---

## 0. One-time prerequisites

- **Node 20+** and **git** installed locally.
- **An SSH key registered with GitHub.** Check with:
  ```bash
  ssh -T git@github.com
  ```
  You should see `Hi darrendavidprice! You've successfully authenticated…`.
  If not, create and add a key:
  ```bash
  ssh-keygen -t ed25519 -C "you@example.com"      # accept defaults
  cat ~/.ssh/id_ed25519.pub                         # copy this
  # → GitHub → Settings → SSH and GPG keys → New SSH key → paste
  ```

## 1. Create the empty repo on GitHub

Either via the web UI (New repository → owner `darrendavidprice`, name
`fse-lifecycle-poc`, **Public**, do NOT add a README/licence/.gitignore —
the local repo already has them), or with the GitHub CLI:

```bash
gh repo create darrendavidprice/fse-lifecycle-poc --public --disable-wiki
```

## 2. Turn the unzipped project into a local git repo

From the unzipped project root (the folder containing `package.json`):

```bash
cd path/to/fse-lifecycle-poc          # the unzipped folder
git init -b main
git add .
git commit -m "Engage v0.7.0 — Stage 1 prototype (PoC)"
```

`node_modules/`, `dist/`, `.smoke/`, `tsconfig.tsbuildinfo` and
`tests/report/` are already excluded by `.gitignore`.

## 3. Add the SSH remote and push

```bash
git remote add origin git@github.com:darrendavidprice/fse-lifecycle-poc.git
git push -u origin main
```

## 4. Switch GitHub Pages to "GitHub Actions"

In the repo on GitHub: **Settings → Pages → Build and deployment →
Source → GitHub Actions**. (The workflow needs this once; it can't set
it for you.)

The push in step 3 already triggered the workflow. Watch it under the
repo's **Actions** tab. When the `deploy` job goes green (≈1–2 min), the
site is live at:

**https://darrendavidprice.github.io/fse-lifecycle-poc/**

## 5. Everyday updates

```bash
# make changes, then:
git add -A
git commit -m "…what changed…"
git push
```

Every push to `main` rebuilds and redeploys automatically. Use
`git diff` before committing to review exactly what changed inside any
regenerated file (see `docs/WORKFLOW.md`).

---

## Verifying before you push (optional but recommended)

```bash
npm ci
npm run build                 # must be clean
npm run smoke                 # all assertions pass
npx playwright install chromium
npm run build && npm run test:journeys   # every journey passes
npm run preview               # serves the built app locally to eyeball it
```

## Notes & gotchas

- **Blank page / 404 on assets after deploy?** Confirm `base: './'` in
  `vite.config.ts` (it is) and that Pages source is "GitHub Actions",
  not "Deploy from a branch".
- **Routing:** deep links work because of HashRouter — URLs look like
  `…/fse-lifecycle-poc/#/stats`. That's expected for a Pages PoC; Stage 3
  can switch to BrowserRouter on a custom domain.
- **This is a fictional-data prototype.** It holds no real personal data
  (all state is in the browser's LocalStorage). Do **not** point it at
  real staff data — that waits for Stage 2 (Supabase + Vercel) and the
  DPIA/privacy clearance (see `docs/MIGRATION.md` and `docs/TOUCHSTONES.md`
  §7).
- **Alternative (no Actions):** if you'd rather publish manually, add the
  `gh-pages` dev-dependency and a `"deploy": "gh-pages -d dist"` script,
  run `npm run build && npm run deploy`, and set Pages source to the
  `gh-pages` branch. The Actions route above is simpler and is what the
  repo is set up for.
```
