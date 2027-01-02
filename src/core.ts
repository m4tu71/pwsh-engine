import type { VirtualFileSystem } from "./filesystem.js";
import { createRuntime } from "./runtime.js";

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

export type ParameterValue = string | number | boolean | null | string[] | number[];
export type Parameters = Record<string, ParameterValue>;

export interface ExecuteOptions {
  parameters?: Parameters;
}

export interface ParameterMetadata {
  name: string;
  typeName?: string;
  mandatory?: boolean;
  defaultValue?: unknown;
  defaultExpression?: string;
  validation?: { min?: number; max?: number; values?: string[] };
}

export interface ScriptAnalysis {
  parameters: ParameterMetadata[];
  diagnostics: {
    severity: "error" | "warning";
    message: string;
    line: number;
    column: number;
  }[];
}

export interface PwshEngine {
  readonly fs: VirtualFileSystem;
  /** Reads top-level parameters and 1-based diagnostics without running code. */
  analyze(code: string): ScriptAnalysis;
  /** Engine package version, e.g. "0.1.0". */
  readonly version: string;
  /**
   * Runs PowerShell code in the persistent runspace.
   * Variables and location survive between calls until reset().
   * Synchronous: long-running code blocks the calling thread. Use
   * createPwshWorkerEngine() when the UI must stay responsive or when
   * execution may need to be terminated.
   */
  execute(code: string, options?: ExecuteOptions): ExecuteResult;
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

export async function createPwshEngine(
  options: CreatePwshEngineOptions = {},
): Promise<PwshEngine> {
  const frameworkUrl = new URL(
    options.frameworkUrl ?? "./framework/",
    import.meta.url,
  );
  return createRuntime(frameworkUrl);
}
