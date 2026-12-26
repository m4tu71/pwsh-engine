// Runs a single probe in this process and prints one JSON line prefixed
// with PROBE_RESULT. Spawned by probe-support-matrix.mjs, one process per
// probe, so a wasm trap or hang cannot affect other probes.
import { spawnSync } from "node:child_process";
import { createPwshEngine } from "../dist/index.js";

// Node has no XMLHttpRequest; provide the engine's synchronous HTTP
// bridge via curl so the web cmdlet probes can run. In the browser
// the bridge is a synchronous XMLHttpRequest (see src/runtime.ts).
if (typeof globalThis.__pwshHttpSync !== "function") {
  globalThis.__pwshHttpSync = (requestJson) => {
    const req = JSON.parse(requestJson);
    const args = ["-sS", "-i", "-L", "-X", req.method, "--max-time", "20"];
    for (const [k, v] of Object.entries(req.headers)) {
      args.push("-H", `${k}: ${v}`);
    }
    if (req.bodyBase64) args.push("--data-binary", "@-");
    args.push(req.uri);
    const r = spawnSync("curl", args, {
      input: req.bodyBase64
        ? Buffer.from(req.bodyBase64, "base64")
        : undefined,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.error) return JSON.stringify({ error: String(r.error) });
    let out = r.stdout;
    let head = "";
    let body = out;
    for (;;) {
      const text = out.toString("latin1");
      const m = text.match(/\r?\n\r?\n/);
      if (!m || !text.startsWith("HTTP/")) break;
      head = text.slice(0, m.index);
      body = out.subarray(m.index + m[0].length);
      const code = parseInt(head.split(" ")[1], 10);
      if (head.includes("Connection Established") || (code >= 300 && code < 400)) {
        out = body;
        continue;
      }
      break;
    }
    const lines = head.split(/\r?\n/);
    const headers = {};
    for (const line of lines.slice(1)) {
      const i = line.indexOf(":");
      if (i > 0) {
        headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
    }
    return JSON.stringify({
      status: parseInt(lines[0].split(" ")[1], 10),
      statusText: lines[0].split(" ").slice(2).join(" "),
      headers,
      bodyBase64: body.toString("base64"),
    });
  };
}

const code = process.argv[2] ?? "";
const started = Date.now();
try {
  const engine = await createPwshEngine();
  const result = engine.execute(code);
  console.log(
    "PROBE_RESULT " +
      JSON.stringify({
        version: engine.version,
        ms: Date.now() - started,
        output: result.output.slice(0, 30000),
        errors: (result.errors + (result.warnings ? "\nwarnings: " + result.warnings : "")).slice(0, 2000),
        hadErrors: result.hadErrors,
        crashed: result.crashed === true,
      }),
  );
} catch (e) {
  console.log(
    "PROBE_RESULT " +
      JSON.stringify({
        ms: Date.now() - started,
        output: "",
        errors: String(e && e.stack ? e.stack : e).slice(0, 2000),
        hadErrors: true,
        crashed: true,
      }),
  );
}
// The browser-wasm runtime keeps the Node process alive; exit explicitly.
process.exit(0);
