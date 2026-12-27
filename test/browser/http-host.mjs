import "../../dist/worker.js";

// The worker initializes the runtime only after receiving the init message.
globalThis.__pwshHttpSync = (json) => {
  const request = JSON.parse(json);
  if (request.uri === "https://fixture.invalid/error") {
    return JSON.stringify({ error: "fixture offline" });
  }
  if (request.method !== "POST" || request.uri !== "https://fixture.invalid/bytes" ||
      request.headers["Content-Type"] !== "text/plain" ||
      request.bodyBase64 !== "YWJj" || request.timeoutMs !== 2000) {
    throw new Error(`Unexpected request: ${json}`);
  }
  return JSON.stringify({
    status: 200,
    statusText: "OK",
    headers: { "content-type": "application/octet-stream" },
    bodyBase64: "AP+A",
  });
};
