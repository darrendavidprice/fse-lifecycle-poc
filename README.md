# FSE Engagement Lifecycle — PoC test site

A **Stage 1 prototype** of a Faculty-level system for managing the full
lifecycle of public and civic engagement activity (Faculty of Science
and Engineering, University of Manchester).

**This is a fictional-data proof of concept.** All names, activities and
figures are illustrative; nothing here is a real record. All state lives
in the browser (LocalStorage) — the site holds no server-side or real
personal data. A single real address (the project owner's) is used as
the demo submitter; every other identity is fictional (`@example.ac.uk`).

## Run locally

```bash
npm ci
npm run build      # type-check + build to dist/
npm run preview    # serve the built app
# or: npm run dev  # hot-reload dev server
```

## Deploy

Published to GitHub Pages by `.github/workflows/deploy.yml` on every push
to `main`. Full instructions — including first-time SSH setup and the
one Pages setting to flip — are in [`DEPLOY.md`](./DEPLOY.md).

Live at: https://darrendavidprice.github.io/fse-lifecycle-poc/

## Notes

- Built with Vite + React + TypeScript. `base: './'` + HashRouter, so it
  runs correctly under the `/fse-lifecycle-poc/` project subpath.
- The full working project (design docs, decision log, test suite) is
  maintained separately; this repo is the minimal set needed to build
  and serve the PoC.
