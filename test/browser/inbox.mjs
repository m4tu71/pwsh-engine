import { createPwshWorkerEngine } from "../../dist/index.js";
import { buildInfo } from "../../dist/build-info.js";
import { check, rejects } from "./filesystem.mjs";

const next = document.querySelector("#next");
const save = document.querySelector("#save");
const log = document.querySelector("#log");
const input = "/work/input.csv";
const output = "/work/output.csv";
const source = new TextEncoder().encode("Name,Score\r\n東京,20\r\n京都,10\r\n大阪,30\r\n");
const script = `
  param([ValidateSet('Name','Score')][string]$Column, [switch]$Descending)
  Import-Csv /work/input.csv |
    Sort-Object -Property $Column -Descending:$Descending |
    Export-Csv /work/output.csv -NoTypeInformation -Encoding utf8
`;

async function expectOutput(engine, code, expected) {
  const result = await engine.execute(code);
  check(!result.hadErrors && !result.crashed && result.output.trim() === expected,
    JSON.stringify(result));
}

async function checkFresh(engine) {
  await expectOutput(engine, "$ExecutionContext.SessionState.LanguageMode.ToString()", "FullLanguage");
  await expectOutput(engine, "$null -eq $global:inboxMarker", "True");
  for (const path of [input, output, "/work/payload"]) await rejects(engine.fs.stat(path), "ENOENT");
}

async function checkCapacity(fs) {
  const bytes = new Uint8Array(16 * 1024 * 1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  await fs.writeFile("/work/payload", bytes);
  const copy = await fs.readFile("/work/payload");
  check(copy.length === bytes.length && copy.every((v, i) => v === bytes[i]), "Payload mismatch");
  await rejects(fs.writeFile("/work/payload", new Uint8Array(bytes.length + 1)), "EFBIG");
  log.textContent += `Round trip: ${bytes.length} bytes, +1 rejected\n`;
}

async function run(step) {
  const start = performance.now();
  const engine = await createPwshWorkerEngine(step === "Crash" ?
    { workerUrl: new URL("./crash-worker.mjs", import.meta.url) } : {});
  try {
    log.textContent += `${step}: v${engine.version} ready in ${Math.round(performance.now() - start)} ms\n`;
    await checkFresh(engine);
    await expectOutput(engine, "$global:inboxMarker = 42; $global:inboxMarker", "42");
    if (step === "Capacity") {
      await checkCapacity(engine.fs);
      return;
    }
    const analysis = await engine.analyze(script);
    const [column, descending] = analysis.parameters;
    check(!analysis.diagnostics.length && column.name === "Column" &&
      column.validation.values.join() === "Name,Score" && descending.name === "Descending" &&
      descending.typeName === "switch", JSON.stringify(analysis));
    await engine.fs.writeFile(input, source);

    if (step === "Timeout" || step === "Crash") {
      // A valid but incomplete file exists when the operation fails.
      await engine.fs.writeFile(output, new TextEncoder().encode("partial"));
      if (step === "Timeout") {
        await rejects(engine.execute("Start-Sleep -Seconds 5", { timeoutMs: 100 }),
          "PwshWorkerTimeoutError");
        check(engine.terminated, "Timeout left Worker running");
      } else {
        await rejects(engine.execute("# simulate engine crash"), "PwshEngineCrashError");
        await checkFresh(engine); // automatic recovery
      }
      return;
    }

    const desc = step === "Descending";
    const result = await engine.execute(script + (step === "Error" ? "\nthrow 'after export'" : ""),
      { parameters: { Column: "Score", Descending: desc } });
    if (step === "Error") {
      check(result.hadErrors && !result.crashed && result.errors.includes("after export") &&
        (await engine.fs.stat(output)).size > 0, JSON.stringify(result));
      return;
    }
    check(!result.hadErrors && !result.crashed, JSON.stringify(result));
    const bytes = await engine.fs.readFile(output);
    const rows = ['"京都","10"', '"東京","20"', '"大阪","30"'];
    if (desc) rows.reverse();
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replaceAll("\r\n", "\n");
    check(csv === '"Name","Score"\n' + rows.join("\n") + "\n", csv);
    log.textContent += `CSV: ${source.length} → ${bytes.length} bytes\n`;
    return new Blob([bytes], { type: "text/csv;charset=utf-8" });
  } finally {
    engine.terminate();
  }
}

const steps = ["Descending", "Error", "Timeout", "Crash", "Ascending", "Capacity", "Descending"];
log.textContent = JSON.stringify(buildInfo) + "\n";
if (buildInfo.includeWeb || !buildInfo.includeArchive || buildInfo.publishTrimmed || buildInfo.profile !== null) {
  log.textContent += "Run npm run build:inbox first.";
} else {
  next.disabled = false;
  next.textContent = steps[0];
}

next.onclick = async () => {
  next.disabled = true;
  const step = steps.shift();
  if (save.hasAttribute("href")) URL.revokeObjectURL(save.href);
  save.removeAttribute("href");
  save.hidden = true;
  try {
    const blob = await run(step);
    if (blob) {
      save.href = URL.createObjectURL(blob);
      save.download = step + ".csv";
      save.hidden = false;
    }
    check(save.hidden === !["Ascending", "Descending"].includes(step), "Unexpected save state");
    log.textContent += "PASS\n";
    next.textContent = steps[0] ?? "Done";
    next.disabled = !steps.length;
  } catch (error) {
    log.textContent += "FAIL " + error.stack;
  }
};
