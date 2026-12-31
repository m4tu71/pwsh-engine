// Install before runspace initialization in each realm. Keep a host override or
// an earlier installation for the lifetime of that realm, including reset().
export function installHttpSync(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.__pwshHttpSync !== "function") g.__pwshHttpSync = httpSync;
  if (typeof g.__pwshHttpSync !== "function") throw new Error("HTTP implementation is missing");
}

function responseCharset(contentType: string): string | undefined {
  // Only unquoted semicolons separate MIME parameters.
  let quoted = false;
  let start = 0;
  for (let i = 0; i <= contentType.length; i++) {
    const ch = contentType[i];
    if (quoted && ch === "\\") {
      i++; // Skip a quoted-pair, including an escaped double quote.
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (!quoted && (ch === ";" || i === contentType.length)) {
      const param = contentType.slice(start, i);
      const match = /^\s*charset\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;\s"]+))\s*$/i.exec(param);
      if (match) return match[1]?.replace(/\\(.)/g, "$1") ?? match[2];
      start = i + 1;
    }
  }
}

// Keep bodyBase64 byte-exact. Only send a second representation when
// decoding the bytes as UTF-8 in the host would change the text.
function decodeResponseText(bytes: Uint8Array, contentType = ""): string | undefined {
  // XHR gives a BOM precedence over the HTTP charset. TextDecoder
  // consumes the BOM when given the matching encoding.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder().decode(bytes);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes);
  }

  let encoding = responseCharset(contentType);
  if (!encoding && /(?:\/|\+)xml\s*(?:;|$)/i.test(contentType)) {
    // XML without an HTTP charset can declare its own encoding.
    if (bytes[0] === 0 && bytes[1] === 0x3c) encoding = "utf-16be";
    else if (bytes[0] === 0x3c && bytes[1] === 0) encoding = "utf-16le";
    else {
      const prefix = new TextDecoder().decode(bytes.subarray(0, 1024));
      encoding = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']+)["']/i.exec(prefix)?.[1];
    }
  }
  if (!encoding) return undefined;
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding);
  } catch {
    // An unknown charset falls back to UTF-8.
    return undefined;
  }
  return decoder.encoding === "utf-8" ? undefined : decoder.decode(bytes);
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
    // Window forbids setting responseType on synchronous XHR.
    const textOnly = typeof window !== "undefined";
    if (!textOnly) xhr.responseType = "arraybuffer";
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
    const bytes = textOnly
      ? new TextEncoder().encode(xhr.responseText)
      : new Uint8Array(xhr.response);
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return JSON.stringify({
      status: xhr.status,
      statusText: xhr.statusText,
      headers,
      bodyBase64: btoa(binary),
      decodedText: textOnly ? undefined : decodeResponseText(bytes, headers["content-type"]),
      textOnly: textOnly || undefined,
    });
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
}
