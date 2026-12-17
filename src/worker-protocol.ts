import type { ExecuteResult } from "./core.js";

export type PwshWorkerRequest =
  | {
      id: number;
      type: "init";
      frameworkUrl: string;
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
