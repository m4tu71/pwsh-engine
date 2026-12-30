import type { ExecuteResult } from "./core.js";

export type PwshWorkerRequest =
  | {
      id: number;
      type: "init";
      frameworkUrl: string;
      features: string[] | null;
    }
  | {
      id: number;
      type: "execute";
      code: string;
    }
  | {
      id: number;
      type: "reset";
    };

export interface PwshWorkerErrorData {
  name: string;
  message: string;
  stack?: string;
  /** True when the engine crashed and the worker must be replaced. */
  fatal?: boolean;
}

export type PwshWorkerResponse =
  | {
      id: number;
      type: "ready";
      version: string;
    }
  | {
      id: number;
      type: "result";
      result: ExecuteResult;
    }
  | {
      id: number;
      type: "reset-complete";
    }
  | {
      id: number;
      type: "error";
      error: PwshWorkerErrorData;
    };
