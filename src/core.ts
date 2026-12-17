/**
 * pwsh-engine: PowerShell 7.6 running in the browser via .NET WebAssembly.
 *
 * The engine (C# + Microsoft.PowerShell.SDK) is published to
 * `dist/framework/`; this module is the JS/TS control layer on top of it.
 */

export interface ExecuteResult {
  /** Formatted pipeline output (Out-String, width 120) plus information stream. */
  output: string;
  /** Error stream contents, empty when there were no errors. */
  errors: string;
  /** Warning stream contents. */
  warnings: string;
  hadErrors: boolean;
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

  return {
    version,
    execute(code: string): ExecuteResult {
      return JSON.parse(exports.PwshEngine.Execute(code)) as ExecuteResult;
    },
    reset(): void {
      exports.PwshEngine.Reset();
    },
  };
}
