import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { createPwshEngine } from "../dist/index.js";
import { buildOptions } from "../scripts/build-options.mjs";

const { includeWeb, includeArchive } = buildOptions();
const bundled = {};
if (includeArchive) bundled.Archive = null;
if (includeWeb) bundled.Web = "httpSync";

async function loadEngine(t, overrides) {
  // Use a non-default location relative to dist/index.js, independent of cwd.
  const dir = mkdtempSync(new URL("./runtime-", import.meta.url));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "_framework"));
  const loader = join(dir, "_framework", "dotnet.js");
  writeFileSync(loader, "export const dotnet = {};");
  const { dotnet } = await import(pathToFileURL(loader));
  const calls = [];
  let ready = false;
  const PwshEngine = {
    IsStarted() {
      calls.push("IsStarted");
      if (ready) return true;
      ready = true;
      return false;
    },
    GetFeatures: () => JSON.stringify(bundled),
    Initialize(enabled) {
      assert.deepEqual(enabled, Object.keys(bundled));
      calls.push("Initialize");
      return "test-version";
    },
    ...overrides,
  };
  dotnet.create = async () => ({
    getConfig: () => ({ mainAssemblyName: "test.dll" }),
    async getAssemblyExports(name) {
      calls.push(name);
      return { PwshEngine };
    },
    runMain() {
      calls.push("runMain");
      return new Promise(() => {}); // Main stays alive throughout the session.
    },
  });

  const engine = await createPwshEngine({ frameworkUrl: `../test/${basename(dir)}/` });
  assert.deepEqual(calls, ["test.dll", "runMain", "IsStarted", "IsStarted", "Initialize"]);
  assert.equal(engine.version, "test-version");
  return engine;
}

test("direct engine waits for startup and latches execution failures", async (t) => {
  const calls = [];
  const result = { output: "42", errors: "", warnings: "", hadErrors: false, errorDetails: [] };
  const engine = await loadEngine(t, {
    Execute(code) {
      calls.push(code);
      if (code === "trap") throw new WebAssembly.RuntimeError("trap");
      return JSON.stringify(result);
    },
    Reset() {
      calls.push("reset");
    },
  });

  assert.deepEqual(engine.execute("42"), result);
  engine.reset();
  const crash = engine.execute("trap");
  assert.equal(crash.crashed, true);
  assert.equal(crash.hadErrors, true);
  assert.deepEqual(crash.errorDetails, [
    { category: "EngineCrash", message: "pwsh-engine crashed: RuntimeError: trap" },
  ]);
  engine.reset();
  assert.deepEqual(engine.execute("after"), crash);
  assert.deepEqual(calls, ["42", "reset", "trap"]);
});

test("direct engine reports a reset failure on the next execution", async (t) => {
  const engine = await loadEngine(t, {
    Reset() {
      throw new Error("reset failed");
    },
  });
  engine.reset();
  const crash = engine.execute("after");
  assert.equal(crash.crashed, true);
  assert.match(crash.errors, /pwsh-engine crashed: Error: reset failed/);
});

test("unbundled selection fails before initialization", async (t) => {
  const { startup } = await import("../dist/features.js");
  startup.enabled = ["Missing"];
  t.after(() => { startup.enabled = null; });
  await assert.rejects(loadEngine(t, {}), /Missing: feature is not bundled/);
});

test("startup only accesses the HTTP bridge when Web is bundled", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "__pwshHttpSync");
  Object.defineProperty(globalThis, "__pwshHttpSync", {
    configurable: true,
    get() {
      assert.ok(includeWeb, "unexpected HTTP bridge read");
      return undefined;
    },
    set() {
      assert.ok(includeWeb, "unexpected HTTP bridge write");
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "__pwshHttpSync", previous);
    else delete globalThis.__pwshHttpSync;
  });
  if (includeWeb) {
    await assert.rejects(loadEngine(t, {}), /Web: .*httpSync.*HTTP implementation is missing/);
  } else {
    await loadEngine(t, {});
  }
});

test("invalid inputs never enter Wasm or poison the next execution", async t => {
  const engine = await loadEngine(t, {
    ExecuteWithParameters(code, json) {
      return JSON.stringify({ output: JSON.parse(json).value });
    },
  });
  for (const parameters of [null, [], { value: NaN }, { value: undefined },
    { value: [1, "2"] }, { value: [Infinity] }, { value: {} }, { A: 1, a: 2 }]) {
    assert.throws(() => engine.execute("42", { parameters }), TypeError);
  }
  assert.equal(engine.execute("param($value) $value", { parameters: { value: 42 } }).output, 42);
});
