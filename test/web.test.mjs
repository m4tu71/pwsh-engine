import assert from "node:assert/strict";
import test from "node:test";
import { httpSync, installHttpSync } from "../dist/web.js";

const request = JSON.stringify({
  method: "POST",
  uri: "https://fixture.invalid/",
  headers: { Host: "ignored", "X-Test": "value" },
  bodyBase64: "AP+A",
  timeoutMs: 1500,
});

test("installation preserves the default and host overrides across initialization", (t) => {
  t.after(() => delete globalThis.__pwshHttpSync);
  installHttpSync();
  assert.equal(globalThis.__pwshHttpSync, httpSync);
  installHttpSync();
  assert.equal(globalThis.__pwshHttpSync, httpSync);

  const host = () => '{"status":200,"bodyBase64":"AP+A"}';
  globalThis.__pwshHttpSync = host;
  installHttpSync();
  assert.equal(globalThis.__pwshHttpSync, host);
  delete globalThis.__pwshHttpSync;
  installHttpSync();
  assert.equal(globalThis.__pwshHttpSync, httpSync);
});

test("synchronous XHR sends bytes and returns headers and UTF-8 responseText", (t) => {
  t.after(() => delete globalThis.XMLHttpRequest);
  const calls = [];
  globalThis.XMLHttpRequest = class {
    open(...args) {
      calls.push(args);
    }
    setRequestHeader(name, value) {
      if (name === "Host") throw new Error("forbidden");
      calls.push([name, value]);
    }
    send(body) {
      calls.push([this.timeout, body]);
    }
    getAllResponseHeaders() {
      return "Content-Type: text/plain\r\nX-Test: a:b\r\n";
    }
    status = 201;
    statusText = "Created";
    responseText = "猫\0\uFFFD";
  };

  const result = httpSync(request);
  assert.deepEqual(calls, [
    ["POST", "https://fixture.invalid/", false],
    ["X-Test", "value"],
    [1500, new Uint8Array([0, 255, 128])],
  ]);
  assert.deepEqual(JSON.parse(result), {
    status: 201,
    statusText: "Created",
    headers: { "content-type": "text/plain", "x-test": "a:b" },
    bodyBase64: Buffer.from("猫\0\uFFFD").toString("base64"),
  });
});

test("missing XHR and transport failures return synchronous JSON errors", (t) => {
  assert.deepEqual(JSON.parse(httpSync(request)), {
    error: "XMLHttpRequest is not available in this host",
  });
  t.after(() => delete globalThis.XMLHttpRequest);
  globalThis.XMLHttpRequest = class {
    open() {}
    send() { throw new Error("offline"); }
  };
  assert.deepEqual(JSON.parse(httpSync(request)), { error: "Error: offline" });
});
