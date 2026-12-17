# GitHub Pages preview

The preview is a public test build of `examples/basic` plus the built
`dist/` directory. It exists so engine changes can be checked in a real
browser before they are merged or released.

Expected URL after the one-time setup below:

<https://m4tu71.github.io/pwsh-engine/examples/basic/>

There is one preview site for the repository. Deploying a branch replaces
whatever build was previously published, so check the version, ref, and
commit shown at the top of the page before trusting a result. After testing
a branch, run the workflow again from `main` to restore the main preview.

## One-time GitHub setup

Repository settings are changed by the repository owner:

1. Open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open **Settings → Environments → github-pages**.
4. Under **Deployment branches and tags**, allow deployments from all
   branches. This is what lets a manually dispatched workflow publish a
   test branch before it is merged. Revisit this setting if collaborators
   are added later.

The workflow itself is `.github/workflows/pages.yml`. The Muse GitHub App
cannot create or update files under `.github/workflows/`, so if that file is
missing from a pull request branch, add the prepared workflow file to the
branch manually before merging.

## Deploying

- Pushes to `main` that touch the engine, example, scripts, or package
  metadata deploy automatically.
- To test a branch before merging, open **Actions → Deploy preview to
  GitHub Pages → Run workflow**, choose the branch, and run it.
- A manual run from `main` redeploys the current main build.

The workflow builds the engine, runs `npm run prepare:pages`, and uploads
only `_site/` as the Pages artifact. `_site/` contains:

- `examples/basic/` — the test page
- `dist/` — the built engine package
- `build-info.json` — package version, ref, commit, and build time
- `index.html` — a redirect to the basic example

The repository source, documentation, and release tarball are not published
to Pages.

## Browser verification

After deployment, open the preview and confirm:

1. The build line shows the expected version, ref, and commit.
2. The status line reaches `ready` and shows the engine version and startup
   time.
3. **Run smoke tests** reports `SMOKE TESTS PASSED`. It checks the
   PowerShell version, session persistence, a pipeline, the file system
   provider, error reporting, reset behavior, worker timeout
   termination, and restart with a cleared session.
4. A manual `$PSVersionTable` run produces output.
5. Running `while ($true) {}` leaves the page responsive, and **Stop**
   terminates and restarts the worker with a cleared session.
6. The browser console has no errors.

Record the ready time, first execution time, browser, and commit when a
change is expected to affect startup or execution performance.

## Local preview assembly

```sh
npm install
npm run build
npm run prepare:pages
python3 -m http.server 8080 --directory _site
```

Then open <http://localhost:8080/examples/basic/>. `_site/` is generated
output and is not committed.

## Troubleshooting

- **`Get Pages site failed`**: Pages is not enabled yet, or its source is
  not set to GitHub Actions.
- **Branch is not allowed to deploy to `github-pages`**: the
  `github-pages` environment deployment branch policy does not allow the
  branch being deployed.
- **The page shows an older commit**: another deployment replaced the
  preview, or the deployment has not finished. Compare the commit in the
  build line with the workflow run before debugging the engine.
