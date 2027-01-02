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
  postMessage(message: PwshWorkerResponse, transfer?: Transferable[]): void;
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
    if (request.type === "init") {
      initializing ??= createRuntime(new URL(request.frameworkUrl), request.features);
      engine = await initializing;
      scope.postMessage({
        id: request.id,
        type: "ready",
        version: engine.version,
      });
      return;
    }
    if (!engine) {
      throw new Error("pwsh-engine worker is not initialized");
    }
    const { type } = request;
    switch (type) {
      case "analyze": {
        const result = engine.analyze(request.code);
        scope.postMessage({ id: request.id, type: "analysis", result });
        return;
      }
      case "execute": {
        const result = engine.execute(request.code, { parameters: request.parameters });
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
        engine.reset();
        scope.postMessage({
          id: request.id,
          type: "reset-complete",
        });
        return;
      }
      case "fs.readFile": {
        const result = await engine.fs.readFile(request.path);
        scope.postMessage({ id: request.id, type: "fs.readFile-complete", result }, [result.buffer]);
        return;
      }
      case "fs.writeFile":
        await engine.fs.writeFile(request.path, request.data);
        scope.postMessage({ id: request.id, type: "fs.writeFile-complete" });
        return;
      case "fs.mkdir":
        await engine.fs.mkdir(request.path);
        scope.postMessage({ id: request.id, type: "fs.mkdir-complete" });
        return;
      case "fs.remove":
        await engine.fs.remove(request.path);
        scope.postMessage({ id: request.id, type: "fs.remove-complete" });
        return;
      case "fs.list":
        scope.postMessage({
          id: request.id,
          type: "fs.list-complete",
          result: await engine.fs.list(request.path),
        });
        return;
      case "fs.stat":
        scope.postMessage({
          id: request.id,
          type: "fs.stat-complete",
          result: await engine.fs.stat(request.path),
        });
        return;
      default:
        throw new Error(`Unsupported worker operation: ${type}`);
    }
  } catch (error) {
    scope.postMessage({
      id: request.id,
      type: "error",
      error: request.type === "analyze" && engine
        ? { ...serializeError(error), name: "PwshEngineCrashError", fatal: true }
        : serializeError(error),
    });
  }
}

scope.addEventListener("message", (event) => {
  void handle(event.data);
});
