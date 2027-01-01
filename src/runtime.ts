import type { ExecuteResult, PwshEngine } from "./core.js";
import { prepareFeatures, selectFeatures } from "./features.js";
import { createFileSystem, type FileExports } from "./filesystem.js";

interface DotnetExports {
  PwshEngine: FileExports & {
    IsStarted(): boolean;
    GetFeatures(): string;
    Initialize(enabled: string[]): string;
    Execute(code: string): string;
    Reset(): void;
  };
}

async function loadRuntime(frameworkUrl: URL): Promise<DotnetExports["PwshEngine"]> {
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
  return exports.PwshEngine;
}

export async function createRuntime(
  frameworkUrl: URL,
  requested = selectFeatures(),
): Promise<PwshEngine> {
  const engine = await loadRuntime(frameworkUrl);

  // Resolve services in this realm before the first execution opens a runspace.
  const enabled = prepareFeatures(JSON.parse(engine.GetFeatures()), requested);
  const version = engine.Initialize(enabled);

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
    fs: createFileSystem(engine),
    execute(code: string): ExecuteResult {
      if (crashMessage !== undefined) {
        return crashedResult();
      }
      try {
        return JSON.parse(engine.Execute(code)) as ExecuteResult;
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
        engine.Reset();
      } catch (error) {
        crashMessage =
          error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      }
    },
  };
}
