import { createPwshWorkerEngine } from "../../dist/index.js";

const seed = "$global:workerMarker = 42; $global:workerMarker";
const read = 'if ($null -eq $global:workerMarker) { "absent" } else { $global:workerMarker }';

async function output(operation, expected) {
  const result = await operation;
  if (result.hadErrors || result.output.trim() !== expected) {
    throw new Error(`Expected ${expected}, got ${JSON.stringify(result)}`);
  }
  return result.output.trim();
}

async function rejection(operation, expected) {
  try {
    await operation;
  } catch (error) {
    if (error.name !== expected) throw error;
    return error.name;
  }
  throw new Error(`Expected ${expected}, operation succeeded`);
}

async function checkHttp(engine) {
  const uri = new URL("./http.json", import.meta.url);
  await output(engine.execute(`(Invoke-RestMethod '${uri}').message`), "hello");
}

async function checkHostHttp() {
  const engine = await createPwshWorkerEngine({
    workerUrl: new URL("./http-host.mjs", import.meta.url),
  });
  try {
    await output(engine.execute(`
      Invoke-WebRequest https://fixture.invalid/bytes -Method Post -Body abc -ContentType text/plain -TimeoutSec 2 -OutFile /work/http.bin
      (Get-Content /work/http.bin -AsByteStream -Raw) -join ','
    `), "0,255,128");
    const result = await engine.execute("Invoke-RestMethod https://fixture.invalid/error");
    if (!result.hadErrors || result.crashed || !result.errors.includes("Network request failed: fixture offline")) {
      throw new Error(`Expected a network error, got ${JSON.stringify(result)}`);
    }
  } finally {
    engine.terminate();
  }
}

async function checkQueuedAbort(engine) {
  const controller = new AbortController();
  // Both calls run in the same task, before the first reply can be delivered.
  const active = output(engine.execute(seed), "42");
  const queued = engine.execute("$global:workerMarker = -1", { signal: controller.signal });
  controller.abort();
  const [before, error] = await Promise.all([active, rejection(queued, "AbortError")]);
  if (engine.terminated) throw new Error("Queued abort terminated the worker");
  const after = await output(engine.execute(read), "42");
  return { before, error, after };
}

async function checkTermination(engine, timeout) {
  const before = await output(engine.execute(seed), "42");
  const controller = new AbortController();
  const options = timeout ? { timeoutMs: 100 } : { signal: controller.signal };
  const active = engine.execute("Start-Sleep -Seconds 5", options);
  const queued = engine.execute(read);
  if (!timeout) setTimeout(() => controller.abort(), 100);
  const [error, queuedError] = await Promise.all([
    rejection(active, timeout ? "PwshWorkerTimeoutError" : "AbortError"),
    rejection(queued, "PwshWorkerTerminatedError"),
  ]);
  if (!engine.terminated) throw new Error(`${error} did not terminate the worker`);
  await engine.restart();
  const afterRestart = await output(engine.execute(read), "absent");
  await checkHttp(engine);
  return { before, error, queuedError, afterRestart };
}

// Run the known PSObject.Properties trap in a disposable worker only.
async function checkCrash() {
  const engine = await createPwshWorkerEngine();
  try {
    const before = await output(engine.execute(seed), "42");
    const [error, queuedAfterRecovery] = await Promise.all([
      rejection(engine.execute("$x = [pscustomobject]@{ Name = 'a' }; $x.PSObject.Properties.Name",
        { timeoutMs: 30000 }), "PwshEngineCrashError"),
      output(engine.execute(read), "absent"),
    ]);
    return { before, error, queuedAfterRecovery };
  } finally {
    engine.terminate();
  }
}

export async function checkWorker(engine) {
  await checkHttp(engine);
  await checkHostHttp();
  return {
    queuedAbort: await checkQueuedAbort(engine),
    activeAbort: await checkTermination(engine, false),
    timeout: await checkTermination(engine, true),
    crash: await checkCrash(),
  };
}
