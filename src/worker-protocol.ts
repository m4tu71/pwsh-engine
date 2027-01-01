import type { ExecuteResult } from "./core.js";

// Internal wire contracts. Analysis, parameter binding and file operations
// stay private until their runtime implementations are available.
type Parameters = Record<string, string | number | boolean | null | string[] | number[]>;

interface ScriptAnalysis {
  parameters: {
    name: string;
    typeName?: string;
    mandatory?: boolean;
    defaultValue?: unknown;
    defaultExpression?: string;
    validation?: { min?: number; max?: number; values?: string[] };
  }[];
  diagnostics: {
    severity: "error" | "warning";
    message: string;
    line: number;
    column: number;
  }[];
}

interface FileEntry {
  name: string;
  path: string;
  size: number;
  type: "file" | "directory";
}

export type WorkerOperation =
  | { type: "execute"; code: string; parameters?: Parameters }
  | { type: "reset" }
  | { type: "analyze"; code: string }
  | { type: "fs.writeFile"; path: string; data: Uint8Array }
  | { type: "fs.readFile" | "fs.mkdir" | "fs.list" | "fs.remove" | "fs.stat"; path: string };

export type PwshWorkerRequest = { id: number } & (
  | { type: "init"; frameworkUrl: string; features: string[] | null }
  | WorkerOperation
);

export interface PwshWorkerErrorData {
  name: string;
  message: string;
  stack?: string;
  /** True when the engine crashed and the worker must be replaced. */
  fatal?: boolean;
}

// Preserve the original execute and reset replies for custom workers.
export interface OperationReplies {
  execute: { type: "result"; result: ExecuteResult };
  reset: { type: "reset-complete" };
  analyze: { type: "analysis"; result: ScriptAnalysis };
  "fs.writeFile": { type: "fs.writeFile-complete" };
  "fs.readFile": { type: "fs.readFile-complete"; result: Uint8Array };
  "fs.mkdir": { type: "fs.mkdir-complete" };
  "fs.list": { type: "fs.list-complete"; result: FileEntry[] };
  "fs.remove": { type: "fs.remove-complete" };
  "fs.stat": { type: "fs.stat-complete"; result: FileEntry };
}

export type WorkerReply = OperationReplies[WorkerOperation["type"]];

export type PwshWorkerResponse = { id: number } & (
  | { type: "ready"; version: string }
  | WorkerReply
  | { type: "error"; error: PwshWorkerErrorData }
);
