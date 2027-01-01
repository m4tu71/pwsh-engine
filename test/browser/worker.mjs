import { createPwshWorkerEngine } from "../../dist/index.js";

const seed = "$global:workerMarker = 42; $global:workerMarker";
const read = 'if ($null -eq $global:workerMarker) { "absent" } else { $global:workerMarker }';

async function output(operation, expected) {
  const result = await operation;
  if (result.crashed || result.hadErrors || result.output.trim() !== expected) {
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

async function checkEncodedResponses(engine, direct) {
  for (const [file, text, property, parsed] of [
    ["hello.sjis", "日本語", "", "日本語"],
    ["utf16.xml", "<root><message>猫</message></root>", ".root.message", "猫"],
    ["bom.json", '{"message":"猫"}', ".message", "猫"],
  ]) {
    const uri = new URL(file, import.meta.url);
    await output(engine.execute(`(Invoke-RestMethod '${uri}')${property}`), parsed);
    if (direct) {
      await output(engine.execute(`(Invoke-WebRequest '${uri}').Content`), text);
      continue;
    }

    // PassThru must expose decoded text and save the original bytes
    // (including any BOM) from the same response.
    const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
    await output(engine.execute(`
      $response = Invoke-WebRequest '${uri}' -OutFile /work/${file} -PassThru
      $response.Content
      $response.RawContent
      $response.RawContentLength
      (Get-Content /work/${file} -AsByteStream -Raw) -join ','
    `), [text, text, bytes.length, bytes.join(",")].join("\n"));
  }
}

export async function checkHttp(engine, direct = false) {
  const uri = new URL("./http.json", import.meta.url);
  await output(engine.execute(`(Invoke-RestMethod '${uri}').message`), "hello");
  const xml = new URL("./http.xml", import.meta.url);
  await output(engine.execute(`(Invoke-RestMethod '${xml}').root.message`), "猫");
  await output(engine.execute(`(Invoke-WebRequest '${xml}').Content.Trim()`),
    "<root><message>猫</message></root>");

  await checkEncodedResponses(engine, direct);

  const binary = new URL("./fixture.bin", import.meta.url);
  const save = `Invoke-WebRequest '${binary}' -OutFile /work/fixture.bin`;
  if (direct) {
    const result = await engine.execute(save);
    if (!result.hadErrors || result.crashed || !result.errors.includes("Use a Worker for -OutFile")) {
      throw new Error(`Expected a main-thread download error, got ${JSON.stringify(result)}`);
    }
    await output(engine.execute("Test-Path /work/fixture.bin"), "False");
  } else {
    await output(engine.execute(`
      ${save}
      $bytes = Get-Content /work/fixture.bin -AsByteStream -Raw
      $bytes.Length
      $bytes -join ','
    `), "3\n0,255,128");
  }
}

export async function checkHostHttp() {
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

async function checkTermination(engine, timeout, web) {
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
  if (web) await checkHttp(engine);
  return { before, error, queuedError, afterRestart };
}

export async function checkSession(engine) {
  for (const [code, expected] of [
    ["$x = [pscustomobject]@{ Name = 'a' }; $x.PSObject.Properties.Name", "Name"],
    ["$ms = [System.IO.MemoryStream]::new(); $ms.WriteByte(65); $ms.Length", "1"],
  ]) {
    await output(engine.execute(seed), "42");
    await output(engine.execute(code), expected);
    await output(engine.execute(read), "42");
    await output(engine.execute("6 * 7"), "42");
  }
}

async function checkCrash() {
  const engine = await createPwshWorkerEngine({
    workerUrl: new URL("./crash-worker.mjs", import.meta.url),
  });
  try {
    const before = await output(engine.execute(seed), "42");
    const [error, queuedAfterRecovery] = await Promise.all([
      rejection(engine.execute("# simulate engine crash", { timeoutMs: 30000 }),
        "PwshEngineCrashError"),
      output(engine.execute(read), "absent"),
    ]);
    return { before, error, queuedAfterRecovery };
  } finally {
    engine.terminate();
  }
}

export async function checkWorker(engine, web = true) {
  if (web) {
    await checkHttp(engine);
    await checkHostHttp();
  }
  return {
    queuedAbort: await checkQueuedAbort(engine),
    activeAbort: await checkTermination(engine, false, web),
    timeout: await checkTermination(engine, true, web),
    crash: await checkCrash(),
  };
}
