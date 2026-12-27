// Install before dotnet.create() in each realm. Keep a host override or
// an earlier installation for the lifetime of that realm, including reset().
export function installHttpSync(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.__pwshHttpSync !== "function") g.__pwshHttpSync = httpSync;
}

// Synchronous JSON string contract with HttpBridge.HttpSync (JSImport).
export function httpSync(requestJson: string): string {
  try {
    const req = JSON.parse(requestJson) as {
      method: string;
      uri: string;
      headers: Record<string, string>;
      bodyBase64: string | null;
      timeoutMs: number;
    };
    if (typeof XMLHttpRequest === "undefined") {
      return JSON.stringify({
        error: "XMLHttpRequest is not available in this host",
      });
    }
    const xhr = new XMLHttpRequest();
    xhr.open(req.method, req.uri, false);
    if (req.timeoutMs > 0) xhr.timeout = req.timeoutMs;
    for (const [name, value] of Object.entries(req.headers)) {
      try {
        xhr.setRequestHeader(name, value);
      } catch {
        // Forbidden headers (User-Agent, Host, ...) are skipped.
      }
    }
    let body: Uint8Array<ArrayBuffer> | null = null;
    if (req.bodyBase64) {
      const binary = atob(req.bodyBase64);
      body = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) body[i] = binary.charCodeAt(i);
    }
    xhr.send(body);
    const headers: Record<string, string> = {};
    for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
      const idx = line.indexOf(":");
      if (idx > 0) {
        headers[line.slice(0, idx).trim().toLowerCase()] = line
          .slice(idx + 1)
          .trim();
      }
    }
    // responseText is the only body access synchronous XHR allows
    // on the main thread; re-encode as UTF-8 bytes.
    const bytes = new TextEncoder().encode(xhr.responseText);
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return JSON.stringify({
      status: xhr.status,
      statusText: xhr.statusText,
      headers,
      bodyBase64: btoa(binary),
    });
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
}
