# Inbox browser validation

[日本語](inbox.ja.md) · [Issue #3](https://github.com/m4tu71/pwsh-engine/issues/3)

Use one Worker per run. Keep the source and input bytes outside it, submit
operations in order, and collect only the expected file after success. Clear
the previous download before starting and terminate in `finally`. The queue
serializes individual calls. Sharing it between runs can interleave their
files. `reset()` leaves files intact.

## Desktop observations

On 2027-01-02, macOS 26.6.2 arm64, headless Google Chrome 159.0.8154.113,
fresh browser profile, loopback `npm run dev` with no-store responses.
The timer spans the call to `createPwshWorkerEngine` through resolution,
excluding the page import, first command and user interaction. One sequence,
in order, with no reload. These are samples, not limits.

| Step | Ready (ms) | Result |
|---|---:|---|
| Descending | 542 | First start, downloaded scores 30, 20, 10 |
| Error | 370 | PowerShell threw after export, file existed, no link |
| Timeout | 317 | Partial file seeded, 100 ms timeout during sleep terminated Worker, no link |
| Crash | 297 | Injected fatal reply with partial file present, automatic replacement was clean, no link |
| Ascending | 272 | Downloaded 10, 20, 30 |
| Capacity | 287 | Binary round trip matched all 16,777,216 bytes, write of one more byte rejected with EFBIG |
| Descending | 315 | Downloaded 30, 20, 10 again |

The six subsequent creations took 272–370 ms. The crash row measures the
test wrapper's initial creation, excluding internal recovery. This simulates
a fatal response without trapping Wasm. Each fresh session reported
FullLanguage, an absent global marker and ENOENT for input, output and
payload. Each CSV run analyzed the column choices and switch, wrote 45
UTF-8 bytes and sorted by Score. Successful exports matched all rows and
headers before download. Chrome downloads contained the expected Japanese
names and order (57 bytes each). Previously saved local files remain.

The binary check measures the public FS boundary. PowerShell memory,
aggregate files, large CSV sorting, logs and a suitable production timeout
remain unmeasured. The timeout exercises failure handling only.

## Communication experiment and scope

A separate local check used two HTTP servers on 127.0.0.1 at different
ports in an empty Chrome profile. To repeat, serve the page, dist and a
module Worker importing `/dist/worker.js` on A. Set only
`i3=synthetic; HttpOnly; SameSite=Strict; Path=/check` on the page response.
On both servers count GET requests to /check and presence of the marker.
Return 200 without CORS headers. In the wrapper, alongside a FullLanguage
command, run JS `fetch` for each row, catching failures independently.
Repeat with a fresh Worker, adding `Content-Security-Policy: connect-src 'self'`
to its entry response. Count arrivals even when JS cannot read the response.

| Target and fetch credentials | No CSP | Worker CSP |
|---|---|---|
| A, same-origin | Cookie | Cookie |
| A, omit | No cookie | No cookie |
| B, same-origin | No cookie | No request |
| B, include | Cookie | No request |

These ports are cross-origin but same-site. Both Workers started and
reported FullLanguage. The dev server does not apply this policy. This
experiment covers wrapper JS only. It establishes neither arbitrary
PowerShell/.NET network denial nor credential isolation. Excluding the Web
compatibility layer still leaves SDK commands. Worker replacement does
not clear origin credentials. Keep execution to reviewed official recipes
and share settings only. Do not automatically run third-party scripts.
Before expanding scope, test a dedicated execution origin without app
credentials, actual deployment headers, allowed asset paths, redirects,
SDK requests, storage, tokens and resource limits with the app.

## Repeat on devices

- [x] Desktop Chrome
- [ ] Android Chrome on hardware
- [ ] iPhone Chrome on hardware

1. For desktop run `npm run dev` and open
   [the test](http://127.0.0.1:8080/test/browser/inbox.html).
   For phones serve the pinned dist and test/browser directories with the
   same relative paths on a private HTTPS test host supporting JS modules
   and application/wasm. The dev server listens on loopback.
2. Record device, OS, Chrome version, build digest, network and cache
   state. Clear site data on the test host, open the page and tap each
   named step in table order. Record every ready time and byte count.
3. After each successful sort tap Save CSV before continuing. Open the
   saved copy in Downloads or Files and compare the header Name,Score
   and pairs 大阪/30, 東京/20, 京都/10 in the expected order. Check that
   failed steps remove the link. Require seven PASS lines and Done.
4. Repeat warm. Record tab reloads, memory failures, missing saves and the
   largest verified payload separately per device. If Capacity fails,
   retry with smaller fixtures in a test copy and record exact sizes.
   A narrow desktop viewport does not count as a device run.

## Pin a distribution

Tested engine source `6605c8513a234eac27ffa50f86082640292a359e`,
v0.1.4, Node 26.15.0, .NET SDK 10.0.300 with wasm-tools. Use a clean
checkout, `npm ci`, then `npm run build:inbox`. Verify build-info.js
(profile null, Web false, Archive true, trimming false). If running tests
use `IncludeWeb=false IncludeArchive=true npm test` because it rebuilds JS.

From the repository root on macOS, record the exact tree after the last
build. Paths in this bundle contain no whitespace.

```sh
git rev-parse HEAD
find dist -type f | LC_ALL=C sort | xargs shasum -a 256 > inbox.sha256
shasum -a 256 inbox.sha256
shasum -a 256 -c inbox.sha256
```

| Measured item | SHA-256 |
|---|---|
| inbox.sha256 (1,013 files, 107,181,018 bytes uncompressed in dist) | `895cb74061d0af5b5ec30280c2d93b44500a767f0d149527ddf455ce400d8b93` |
| dist/index.js | `3e104618fbd913241c2dbb7bd38a14ba06d13f89294eceb9033c69ea265f6574` |
| dist/worker.js | `40056048be0503763160ef29ae4dbd371214716f0f92f03b8de4b2e5b513521a` |

Archive the entire dist including framework (993 files, 107,144,541 bytes)
with the manifest, commit and flags. Keep the manifest digest separately
in the release record. Regenerate the list on staging and compare the digest
to detect extra files too. Serve one immutable directory per digest and
switch JS, Worker and framework together. A rebuild may differ. Recheck
and record each new candidate. No release was published by this test.
