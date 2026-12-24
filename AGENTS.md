# Working on pwsh-engine

pwsh-engine runs the Microsoft PowerShell SDK on .NET browser-wasm.
C# hosts PowerShell. JavaScript exposes the engine to callers. The project
does not use Blazor. See `docs/architecture.md` for implementation details.

## Before editing

- Check the current branch, working tree and relevant issue. Preserve unrelated changes.
- Use `engine/` for the C# host, `src/` for the JavaScript API and Worker,
  `scripts/` for builds and probes, `test/` for tests, `examples/` for
  browser examples and `docs/` for documented behavior.
- Keep proposals, open questions and design discussions in GitHub Issues.
  Record settled behavior in `docs/`. Keep this file focused on workflow.

## Build and verify

Run commands from the repository root with Node.js, npm and the .NET 10
SDK selected by `global.json`. Install the WebAssembly workload if missing
with `dotnet workload install wasm-tools`.

- Run `npm run build` after changing the host, packaging or runtime assets.
- Run `npm test` for code changes. Add a regression test for a bug fix.
- Run `npm run dev` to serve the built examples. Verify browser changes in
  the basic example. Report the browser, build and steps used.
- For Worker changes, verify a successful command after cancellation,
  timeout or recovery, as applicable. Check whether session state survived.
  A restarted Worker can accept commands even when the old session is lost.
- Report checks run, failures and any checks skipped with the reason.
  Node results alone do not establish browser behavior, especially for CORS.

## Runtime and build pitfalls

- Check the support tables before testing risky calls such as `Add-Type`
  or reflection enumeration. Use isolated probes for known Wasm traps.
  Distinguish PowerShell errors from runtime crashes.
- Review the workarounds in `Program.cs` and the `libpsl-native` stubs
  before changing initialization. Verify the affected commands on Wasm.
- Preserve snap-in identity when registering providers. Manual registration
  can leave the module name empty and break import/export commands.
- Keep trimming disabled. It can remove members discovered at runtime.
- Preserve the Windows build workarounds. Node 22.23.4 crashed in
  `fs.cpSync`. Keep the explicit copy routine and use `process.execPath`
  for Node subprocesses to avoid Windows executable lookup failures.

## Support tables and documentation

Check `package.json` for the probe scripts available on the current branch.

- With the full probe suite, run `npm run probe:support -- --write` after
  changing command registration, supported behavior or probe definitions.
  Review changes to `docs/cmdlets.md`, `docs/support-matrix.md` and
  `docs/probe-results.json` together. Edit the generator or probe definitions
  instead of hand-editing generated results.
- On branches with only `npm run probe:cmdlets`, report the narrower coverage.
- Maintain English as the canonical documentation. Update corresponding
  Japanese pages when behavior changes. Translate only the introductory
  text for generated tables. Keep measured results shared.

## Pull requests and previews

- Work on a topic branch and submit changes through a pull request.
  Write the PR title in English and the body in Japanese or English. Include
  the change, its rationale, verification and remaining limitations.
- Only m4tu71 merges pull requests, using squash merge. Never merge as an agent.
- The GitHub Pages preview is shared. Before an authorized preview deployment,
  check the active ref and commit to avoid interrupting another test.
  Show the version in test builds, verify the deployed commit and restore
  the preview to `main` after testing.

## Releases

For a requested release, synchronize `package.json` version and the C#
`EngineVersion` constant. Update both changelogs and verify the build and
tests. Merging the version PR into `main` triggers tag creation and a GitHub
Release with the tarball. Verify the tag, version and archive contents.
Do not publish to npm. Use `m4tu71` as the copyright holder in license notices.
