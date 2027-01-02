import assert from "node:assert/strict";
import test from "node:test";

class FakeWorker extends EventTarget {
  static instances = [];
  static failNextInit = false;

  constructor(url, options) {
    super();
    this.url = url;
    this.options = options;
    this.messages = [];
    this.terminated = false;
    FakeWorker.instances.push(this);
  }

  postMessage(message, transfer) {
    if (message.type === "fs.writeFile") assert.deepEqual(transfer, [message.data.buffer]);
    message = structuredClone(message, { transfer });
    this.messages.push(message);
    queueMicrotask(() => {
      if (this.terminated) {
        return;
      }

      if (message.type === "init") {
        if (FakeWorker.failNextInit) {
          FakeWorker.failNextInit = false;
          this.#respond({
            id: message.id,
            type: "error",
            error: { name: "Error", message: "init failed" },
          });
        } else {
          this.#respond({
            id: message.id,
            type: "ready",
            version: "0.1.2",
          });
        }
        return;
      }

      if (message.type === "fs.writeFile") {
        this.#respond({ id: message.id, type: "fs.writeFile-complete" });
        return;
      }

      if (message.type === "analyze") {
        this.#respond({ id: message.id, type: "analysis", result: { parameters: [], diagnostics: [] } });
        return;
      }
      if (message.type === "reset") {
        this.#respond({ id: message.id, type: "reset-complete" });
        return;
      }

      if (message.code === "wrong-reply") {
        this.#respond({ id: message.id, type: "reset-complete" });
        return;
      }
      if (message.code === "hang") {
        return;
      }
      if (message.code === "crash") {
        this.#respond({
          id: message.id,
          type: "error",
          error: {
            name: "PwshEngineCrashError",
            message: "pwsh-engine crashed: RuntimeError: null function",
            fatal: true,
          },
        });
        return;
      }
      if (message.code === "error") {
        this.#respond({
          id: message.id,
          type: "error",
          error: { name: "RangeError", message: "worker operation failed" },
        });
        return;
      }

      this.#respond({
        id: message.id,
        type: "result",
        result: {
          output: `ran:${message.code}`,
          errors: "",
          warnings: "",
          hadErrors: false,
        },
      });
    });
  }

  terminate() {
    this.terminated = true;
  }

  #respond(message) {
    this.dispatchEvent(new MessageEvent("message", { data: message }));
  }
}

globalThis.Worker = FakeWorker;

const {
  createPwshWorkerEngine,
  PwshWorkerTerminatedError,
  PwshWorkerTimeoutError,
} = await import("../dist/index.js");

function resetFakeWorker() {
  FakeWorker.instances = [];
  FakeWorker.failNextInit = false;
}

test("executes queued operations one at a time", async () => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();

  const first = engine.execute("one");
  const second = engine.execute("two");

  assert.equal(engine.version, "0.1.2");
  assert.equal((await first).output, "ran:one");
  assert.equal((await second).output, "ran:two");
  assert.deepEqual(
    FakeWorker.instances[0].messages.map((message) => message.type),
    ["init", "execute", "execute"],
  );

  engine.terminate();
});

test("aborting a queued operation does not terminate the worker", async () => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();
  const controller = new AbortController();

  const active = engine.execute("hang");
  const queued = engine.execute("two", { signal: controller.signal });
  controller.abort();

  await assert.rejects(queued, { name: "AbortError" });
  assert.equal(engine.terminated, false);
  assert.equal(FakeWorker.instances[0].terminated, false);

  engine.terminate();
  await assert.rejects(active, PwshWorkerTerminatedError);
  assert.equal(engine.terminated, true);
});

test("aborting the active operation terminates and can restart", async () => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();
  const controller = new AbortController();

  const active = engine.execute("hang", { signal: controller.signal });
  controller.abort();

  await assert.rejects(active, { name: "AbortError" });
  assert.equal(engine.terminated, true);
  assert.equal(FakeWorker.instances[0].terminated, true);

  await engine.restart();
  assert.equal(engine.terminated, false);
  assert.equal(FakeWorker.instances.length, 2);
  assert.equal((await engine.execute("after-restart")).output, "ran:after-restart");

  engine.terminate();
});

test("timeout terminates the worker and can restart", async () => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();

  await assert.rejects(
    engine.execute("hang", { timeoutMs: 10 }),
    PwshWorkerTimeoutError,
  );
  assert.equal(engine.terminated, true);

  await engine.restart();
  assert.equal((await engine.execute("after-timeout")).output, "ran:after-timeout");

  engine.terminate();
});

test("reset and worker errors are propagated", async () => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();

  await engine.reset();
  await assert.rejects(engine.execute("error"), {
    name: "RangeError",
    message: "worker operation failed",
  });
  await assert.rejects(engine.execute("invalid", { timeoutMs: -1 }), RangeError);

  engine.terminate();
});

test("initialization failure terminates the worker", async () => {
  resetFakeWorker();
  FakeWorker.failNextInit = true;

  await assert.rejects(createPwshWorkerEngine(), {
    message: "init failed",
  });
  assert.equal(FakeWorker.instances[0].terminated, true);
});

test("engine crash rejects with PwshEngineCrashError and auto-restarts", async () => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();

  await assert.rejects(engine.execute("crash"), {
    name: "PwshEngineCrashError",
  });
  assert.equal(FakeWorker.instances[0].terminated, true);
  // A fresh worker is started automatically; the next operation works.
  assert.equal((await engine.execute("after-crash")).output, "ran:after-crash");
  assert.equal(engine.terminated, false);
  assert.equal(FakeWorker.instances.length, 2);

  engine.terminate();
});

test("restart reuses the original serializable feature selection", async (t) => {
  resetFakeWorker();
  const { startup } = await import("../dist/features.js");
  const selection = ["Archive"];
  startup.enabled = selection;
  t.after(() => { startup.enabled = null; });
  const engine = await createPwshWorkerEngine();
  t.after(() => engine.terminate());
  selection.push("Web");
  startup.enabled = null;
  await engine.restart();
  assert.deepEqual(FakeWorker.instances.map(worker =>
    structuredClone(worker.messages[0]).features
  ), [["Archive"], ["Archive"]]);
});

test("mixed operations match both the active id and reply type", async (t) => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();
  t.after(() => engine.terminate());
  const worker = FakeWorker.instances[0];
  const first = engine.execute("one");
  const reset = engine.reset();
  const failed = assert.rejects(engine.execute("error"), { name: "RangeError" });
  const wrong = assert.rejects(engine.execute("wrong-reply"), /unexpected.*reset-complete/);
  const last = engine.execute("last");

  assert.equal(worker.messages.length, 2);
  worker.dispatchEvent(new MessageEvent("message", {
    data: { id: worker.messages[1].id - 1, type: "result", result: { output: "stale" } },
  }));
  const results = await Promise.all([first, reset, failed, wrong, last]);
  assert.equal(results[0].output, "ran:one");
  assert.equal(results[1], undefined);
  assert.equal(results[4].output, "ran:last");
  assert.deepEqual(worker.messages.map(m => m.type),
    ["init", "execute", "reset", "execute", "execute", "execute"]);
});

test("a structured clone failure rejects only the unsent operation", async (t) => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();
  t.after(() => engine.terminate());
  const [, , result] = await Promise.all([
    engine.reset(),
    assert.rejects(engine.execute(() => {}), { name: "DataCloneError" }),
    engine.execute("next"),
  ]);
  assert.equal(result.output, "ran:next");
  assert.equal(FakeWorker.instances.length, 1);
});

test("queued writes snapshot only the input view and preserve caller ownership", async () => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();
  const input = new Uint8Array([1, 0, 255, 2]);
  const first = engine.execute("one");
  const write = engine.fs.writeFile("/work/data", input.subarray(1, 3));
  input.fill(7);
  await Promise.all([first, write, engine.reset()]);
  const messages = FakeWorker.instances[0].messages;
  assert.deepEqual(messages.map(m => m.type), ["init", "execute", "fs.writeFile", "reset"]);
  assert.deepEqual(messages[2].data, new Uint8Array([0, 255]));
  assert.equal(messages[2].data.buffer.byteLength, 2);
  assert.equal(input.byteLength, 4);
  await assert.rejects(engine.fs.writeFile("/work/data", [1]), TypeError);
  await assert.rejects(engine.fs.writeFile("/work/data", new Uint8Array(16777217)), { name: "EFBIG" });
  assert.equal(messages.length, 4);
  engine.terminate();
  await assert.rejects(engine.fs.readFile("/work/data"), PwshWorkerTerminatedError);
});

test("analysis shares the queue and typed arguments are captured when queued", async (t) => {
  resetFakeWorker();
  const engine = await createPwshWorkerEngine();
  t.after(() => engine.terminate());
  const parameters = { Items: [1, 2], Flag: false, Value: null };
  const analysis = engine.analyze("42");
  const execution = engine.execute("param($Items) $Items", { parameters });
  parameters.Items.push(3);
  assert.deepEqual(await analysis, { parameters: [], diagnostics: [] });
  await execution;
  const messages = FakeWorker.instances[0].messages;
  assert.deepEqual(messages.map(m => m.type), ["init", "analyze", "execute"]);
  assert.deepEqual(messages[2].parameters, { Items: [1, 2], Flag: false, Value: null });
});
