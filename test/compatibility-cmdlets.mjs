// Run after npm run build: node test/compatibility-cmdlets.mjs
import assert from "node:assert/strict";
import { createPwshEngine } from "../dist/index.js";

const uri = "https://example.invalid/items";
const content = '{"item":"café"}';
const requests = [];
globalThis.__pwshHttpSync = (request) => {
  requests.push(JSON.parse(request));
  return JSON.stringify({
    status: 201,
    statusText: "Created",
    headers: { "content-type": "application/json" },
    bodyBase64: Buffer.from(content).toString("base64"),
  });
};

const engine = await createPwshEngine();
function check(code, expected) {
  const result = engine.execute(code);
  assert.equal(result.hadErrors, false, result.errors);
  assert.equal(result.output, expected);
}

check(`
  $item = Invoke-RestMethod -Uri '${uri}' -Method Post -Body 'sample' -ContentType 'text/plain' -TimeoutSec 3
  $item.item
  $response = Invoke-WebRequest '${uri}'
  $response.StatusCode
  $response.StatusDescription
  $response.Headers['content-type']
  $response.Content
`, `café\n201\nCreated\napplication/json\n${content}\n`);
assert.deepEqual(requests, [
  {
    method: "POST", uri, headers: { "Content-Type": "text/plain" },
    bodyBase64: Buffer.from("sample").toString("base64"), timeoutMs: 3000,
  },
  { method: "GET", uri, headers: {}, bodyBase64: null, timeoutMs: 0 },
]);

check(`
  Set-Content -Path payload.txt -Value 'café' -NoNewline
  (Compress-Archive -LiteralPath payload.txt -DestinationPath bundle -CompressionLevel Fastest -PassThru).Name
  (Expand-Archive bundle.zip restored -PassThru).Name
  Get-Content -Raw restored/payload.txt
`, "bundle.zip\nrestored\ncafé\n");

console.log("Web and Archive compatibility checks passed");
// The browser-wasm runtime keeps the Node process alive.
process.exit(0);
