/**
 * pwsh-engine: PowerShell 7.6 running in the browser via .NET WebAssembly.
 *
 * The engine (C# + Microsoft.PowerShell.SDK) is published to
 * `dist/framework/`; this module is the JS/TS control layer on top of it.
 */

/** Structured detail for one PowerShell error record. */
export interface PwshErrorDetail {
  message: string;
  /** ErrorCategory name, e.g. "ObjectNotFound", "ParserError". */
  category?: string;
  fullyQualifiedErrorId?: string;
  exceptionType?: string;
  activity?: string;
  reason?: string;
  targetName?: string;
  targetType?: string;
  commandName?: string;
  /** 1-based line in the submitted code, when known. */
  line?: number;
  /** 1-based column in the submitted code, when known. */
  column?: number;
  /** pwsh-style position text ("At line:1 char:1\n+ ..."). */
  positionMessage?: string;
  scriptStackTrace?: string;
  recommendedAction?: string;
}

export interface ExecuteResult {
  /** Formatted pipeline output (Out-String, width 120) plus information stream. */
  output: string;
  /** Error stream contents, empty when there were no errors. */
  errors: string;
  /** Warning stream contents. */
  warnings: string;
  hadErrors: boolean;
  /** Structured errors, in the order they occurred. Empty when none. */
  errorDetails: PwshErrorDetail[];
  /**
   * True when the engine itself crashed (e.g. a wasm trap) instead of
   * returning a PowerShell error. The session is unusable afterwards;
   * with the worker API the worker is replaced automatically, with the
   * direct API create a new engine. `errors` carries the message.
   */
  crashed?: boolean;
}

export interface PwshEngine {
  /** Engine package version, e.g. "0.1.0". */
  readonly version: string;
  /**
   * Runs PowerShell code in the persistent runspace.
   * Variables and location survive between calls until reset().
   * Synchronous: long-running code blocks the calling thread. Use
   * createPwshWorkerEngine() when the UI must stay responsive or when
   * execution may need to be terminated.
   */
  execute(code: string): ExecuteResult;
  /** Disposes the runspace; the next execute() creates a fresh one. */
  reset(): void;
}

export interface CreatePwshEngineOptions {
  /**
   * URL of the directory containing `_framework/dotnet.js`,
   * i.e. where the package's `dist/framework/` contents are served from.
   * Defaults to `./framework/` relative to this module.
   */
  frameworkUrl?: string | URL;
}

interface DotnetExports {
  PwshEngine: {
    IsStarted(): boolean;
    Initialize(): string;
    Execute(code: string): string;
    Reset(): void;
  };
}

/**
 * Synchronous HTTP bridge used by the Invoke-RestMethod /
 * Invoke-WebRequest replacements in the engine. Synchronous XHR is
 * allowed in Web Workers (the recommended hosting) and still works
 * on the main thread; requests are subject to CORS. Hosts without
 * XMLHttpRequest (e.g. Node.js) can install their own
 * `globalThis.__pwshHttpSync` before creating the engine.
 */
function installHttpSync(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.__pwshHttpSync === "function") return;
  g.__pwshHttpSync = (requestJson: string): string => {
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
  };
}

export async function createPwshEngine(
  options: CreatePwshEngineOptions = {},
): Promise<PwshEngine> {
  const frameworkUrl = new URL(
    options.frameworkUrl ?? "./framework/",
    import.meta.url,
  );
  const dotnetModuleUrl = new URL("_framework/dotnet.js", frameworkUrl);
  // The dotnet.js loader is generated at publish time and has no types.
  const { dotnet } = (await import(/* @vite-ignore */ dotnetModuleUrl.href)) as {
    dotnet: {
      create(): Promise<{
        getAssemblyExports(name: string): Promise<DotnetExports>;
        getConfig(): { mainAssemblyName: string };
        runMain(): Promise<void>;
      }>;
    };
  };

  installHttpSync();
  const { getAssemblyExports, getConfig, runMain } = await dotnet.create();
  const exports = await getAssemblyExports(getConfig().mainAssemblyName);
  // Main() keeps the runtime alive with an idle loop; do not await it.
  void runMain();

  // Wait until Main() has finished its setup; calling into the engine
  // while the runtime is still starting can deadlock the page.
  while (!exports.PwshEngine.IsStarted()) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  // Create the runspace and warm up formatting so the first user
  // execution does not pay the multi-second initialization cost.
  const version = exports.PwshEngine.Initialize();

  // A wasm trap (e.g. "null function or function signature mismatch")
  // escapes the C# try/catch and leaves the runspace with a pipeline
  // that never finishes; further calls would hang or fail obscurely.
  // Latch the crash and report it as an error result instead, so the
  // host app always gets a message back.
  let crashMessage: string | undefined;
  const crashedResult = (): ExecuteResult => ({
    output: "",
    errors:
      `pwsh-engine crashed: ${crashMessage}\n` +
      "The session was lost. Create a new engine (the worker API " +
      "restarts automatically).\n",
    warnings: "",
    hadErrors: true,
    errorDetails: [
      {
        message: `pwsh-engine crashed: ${crashMessage}`,
        category: "EngineCrash",
      },
    ],
    crashed: true,
  });

  return {
    version,
    execute(code: string): ExecuteResult {
      if (crashMessage !== undefined) {
        return crashedResult();
      }
      try {
        return JSON.parse(exports.PwshEngine.Execute(code)) as ExecuteResult;
      } catch (error) {
        crashMessage =
          error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        return crashedResult();
      }
    },
    reset(): void {
      if (crashMessage !== undefined) {
        return;
      }
      try {
        exports.PwshEngine.Reset();
      } catch (error) {
        crashMessage =
          error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      }
    },
  };
}
