import { createRuntime } from "./runtime.js";
import type { PwshEngine } from "./core.js";
import type {
  PwshWorkerErrorData,
  PwshWorkerRequest,
  PwshWorkerResponse,
} from "./worker-protocol.js";

interface WorkerScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<PwshWorkerRequest>) => void,
  ): void;
  postMessage(message: PwshWorkerResponse): void;
}

const scope = globalThis as unknown as WorkerScope;
let engine: PwshEngine | undefined;
let initializing: Promise<PwshEngine> | undefined;

function serializeError(error: unknown): PwshWorkerErrorData {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }
  return {
    name: "Error",
    message: String(error),
  };
}

async function handle(request: PwshWorkerRequest): Promise<void> {
  try {
    switch (request.type) {
      case "init": {
        initializing ??= createRuntime(new URL(request.frameworkUrl), request.features);
        engine = await initializing;
        scope.postMessage({
          id: request.id,
          type: "ready",
          version: engine.version,
        });
        return;
      }
      case "execute": {
        if (!engine) {
          throw new Error("pwsh-engine worker is not initialized");
        }
        const result = engine.execute(request.code);
        if (result.crashed) {
          scope.postMessage({
            id: request.id,
            type: "error",
            error: {
              name: "PwshEngineCrashError",
              message: result.errors.trim(),
              fatal: true,
            },
          });
          return;
        }
        scope.postMessage({
          id: request.id,
          type: "result",
          result,
        });
        return;
      }
      case "reset": {
        if (!engine) {
          throw new Error("pwsh-engine worker is not initialized");
        }
        engine.reset();
        scope.postMessage({
          id: request.id,
          type: "reset-complete",
        });
        return;
      }
    }
  } catch (error) {
    scope.postMessage({
      id: request.id,
      type: "error",
      error: serializeError(error),
    });
  }
}

scope.addEventListener("message", (event) => {
  void handle(event.data);
});
