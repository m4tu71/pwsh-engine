import assert from "node:assert/strict";
import test from "node:test";
import { buildOptions } from "../scripts/build-options.mjs";

const { includeWeb } = buildOptions();
const webTest = includeWeb ? test : test.skip;
const { httpSync, installHttpSync } = includeWeb ? await import("../dist/web.js") : {};

const request = JSON.stringify({
  method: "POST",
  uri: "https://fixture.invalid/",
  headers: { Host: "ignored", "X-Test": "value" },
  bodyBase64: "AP+A",
  timeoutMs: 1500,
});

webTest("installation preserves the default and host overrides across initialization", (t) => {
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

webTest("synchronous XHR sends bytes and returns headers and raw response bytes", (t) => {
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
      calls.push([this.responseType, this.timeout, body]);
    }
    getAllResponseHeaders() {
      return "Content-Type: text/plain\r\nX-Test: a:b\r\n";
    }
    status = 201;
    statusText = "Created";
    response = new Uint8Array([0, 255, 128]).buffer;
  };

  const result = httpSync(request);
  assert.deepEqual(calls, [
    ["POST", "https://fixture.invalid/", false],
    ["X-Test", "value"],
    ["arraybuffer", 1500, new Uint8Array([0, 255, 128])],
  ]);
  assert.deepEqual(JSON.parse(result), {
    status: 201,
    statusText: "Created",
    headers: { "content-type": "text/plain", "x-test": "a:b" },
    bodyBase64: "AP+A",
  });
});

webTest("main-thread XHR marks re-encoded text so it cannot be saved as bytes", (t) => {
  globalThis.window = globalThis;
  t.after(() => {
    delete globalThis.window;
    delete globalThis.XMLHttpRequest;
  });
  globalThis.XMLHttpRequest = class {
    open() {}
    set responseType(value) { throw new Error("InvalidAccessError"); }
    send() {}
    getAllResponseHeaders() { return ""; }
    status = 200;
    statusText = "OK";
    responseText = "猫\0\uFFFD";
  };

  const result = JSON.parse(httpSync(JSON.stringify({
    ...JSON.parse(request), headers: {}, timeoutMs: 0,
  })));
  assert.equal(result.textOnly, true);
  assert.equal(result.bodyBase64, Buffer.from("猫\0\uFFFD").toString("base64"));
});

webTest("missing XHR and transport failures return synchronous JSON errors", (t) => {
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

webTest("Worker text decoding preserves bodyBase64 and gives BOM priority", (t) => {
  t.after(() => delete globalThis.XMLHttpRequest);
  const declaration = '<?xml version="1.0" encoding="Shift_JIS"?><x>';
  for (const [contentType, bytes, expected] of [
    ["application/xml", [...Buffer.from(declaration), 0x94, 0x4c, ...Buffer.from("</x>")],
      declaration + "猫</x>"],
    ["application/xml", [0, 60, 0, 120, 0, 47, 0, 62], "<x/>"],
    ["application/xml", [60, 0, 120, 0, 47, 0, 62, 0], "<x/>"],
    ['text/plain; note="a; charset=UTF-8; b"; charset=Shift_JIS', [0x94, 0x4c], "猫"],
    ['text/plain; note="a\\"; charset=UTF-8; b"; Charset="Shift_JIS"', [0x94, 0x4c], "猫"],
    ['text/plain; note="a; charset=Shift_JIS; b"', [65], undefined],
    ['text/plain; Charset="Shift_JIS"', [0x94, 0x4c], "猫"],
    ["application/xml", [0xff, 0xfe, 0x2b, 0x73], "猫"],
    ["application/xml", [0xfe, 0xff, 0x73, 0x2b], "猫"],
    ["application/json; charset=Shift_JIS", [0xef, 0xbb, 0xbf, 123, 125], "{}"],
    ["text/plain; charset=unknown", [65], undefined],
    ["text/plain; charset=UTF-8", [65], undefined],
  ]) {
    globalThis.XMLHttpRequest = class {
      open() {}
      send() {}
      getAllResponseHeaders() { return `Content-Type: ${contentType}\r\n`; }
      response = Uint8Array.from(bytes).buffer;
    };
    const result = JSON.parse(httpSync(request));
    assert.equal(result.decodedText, expected, contentType);
    assert.equal(result.bodyBase64, Buffer.from(bytes).toString("base64"));
  }
});
