import { checkData, type VirtualFileSystem } from "./filesystem.js";
import { copyParameters } from "./parameters.js";
import { selectFeatures } from "./features.js";
import type {
  CreatePwshEngineOptions,
  ExecuteOptions,
  ExecuteResult,
  ScriptAnalysis,
} from "./core.js";
import type {
  OperationReplies,
  WorkerOperation,
  WorkerReply,
  PwshWorkerErrorData,
  PwshWorkerRequest,
  PwshWorkerResponse,
} from "./worker-protocol.js";

export interface CreatePwshWorkerEngineOptions
  extends CreatePwshEngineOptions {
  /**
   * URL of the worker entry module. Defaults to `./worker.js` relative to
   * this module. Set this when a bundler or static host serves the worker
   * entry from a different location.
   */
  workerUrl?: string | URL;
  /** Worker name shown in browser developer tools. */
  name?: string;
}

export interface PwshWorkerExecuteOptions extends ExecuteOptions, PwshWorkerOperationOptions {}

export interface PwshWorkerOperationOptions {
  /**
   * Aborts this operation. Aborting a queued operation removes it from the
   * queue. Aborting the active operation terminates the worker, because
   * synchronous PowerShell execution cannot be interrupted cooperatively;
   * the session is lost and restart() is required before further use.
   */
  signal?: AbortSignal;
  /**
   * Maximum time for the active operation, excluding time spent queued.
   * On timeout the worker is terminated and the session is lost.
   */
  timeoutMs?: number;
}

export interface PwshWorkerEngine {
  readonly fs: VirtualFileSystem;
  /** Engine package version, e.g. "0.1.2". */
  readonly version: string;
  /** Whether the worker has been terminated or has failed. */
  readonly terminated: boolean;
  /**
   * Runs PowerShell code in the worker's persistent runspace. Calls are
   * queued and executed one at a time; variables and location persist
   * until reset(), terminate(), abort, or timeout.
   */
  execute(
    code: string,
    options?: PwshWorkerExecuteOptions,
  ): Promise<ExecuteResult>;
  /** Queues static analysis with the same cancellation and timeout rules as execute. */
  analyze(code: string, options?: PwshWorkerOperationOptions): Promise<ScriptAnalysis>;
  /** Disposes the runspace; the next execute() creates a fresh one. */
  reset(options?: PwshWorkerOperationOptions): Promise<void>;
  /**
   * Terminates the current worker and starts a fresh one. Pending
   * operations are rejected and session state is lost.
   */
  restart(): Promise<void>;
  /**
   * Immediately terminates the worker. Pending operations are rejected.
   * Call restart() before using the engine again.
   */
  terminate(): void;
}

export class PwshWorkerTerminatedError extends Error {
  constructor(message = "pwsh-engine worker was terminated") {
    super(message);
    this.name = "PwshWorkerTerminatedError";
  }
}

/**
 * The engine crashed inside the worker (e.g. a wasm trap that PowerShell
 * error handling cannot catch). The crashing operation rejects with this
 * error, the session is lost, and a fresh worker is started automatically
 * so subsequent operations work again.
 */
export class PwshEngineCrashError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PwshEngineCrashError";
  }
}

export class PwshWorkerTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`pwsh-engine worker operation timed out after ${timeoutMs} ms`);
    this.name = "PwshWorkerTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

interface Operation {
  request: WorkerOperation & { id: number };
  resolve: (reply: WorkerReply) => void;
  reject: (reason: unknown) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  timer?: ReturnType<typeof setTimeout>;
  abortHandler?: () => void;
}

interface InitOperation {
  id: number;
  resolve: (version: string) => void;
  reject: (reason: unknown) => void;
}

type ClientState = "starting" | "ready" | "terminated" | "failed";

function deserializeError(data: PwshWorkerErrorData): Error {
  const error = new Error(data.message);
  error.name = data.name;
  if (data.stack) {
    error.stack = data.stack;
  }
  return error;
}

function abortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) {
    return signal.reason;
  }
  return new DOMException("The operation was aborted", "AbortError");
}

class PwshWorkerEngineClient implements PwshWorkerEngine {
  readonly #frameworkUrl: string;
  readonly #workerUrl: string;
  readonly #name: string;

  #worker: Worker | undefined;
  #state: ClientState = "starting";
  #version = "";
  #nextId = 1;
  #queue: Operation[] = [];
  #active: Operation | undefined;
  readonly #features = selectFeatures();
  #init: InitOperation | undefined;
  #restarting: Promise<void> | undefined;
  #failure: Error | undefined;

  private constructor(options: CreatePwshWorkerEngineOptions) {
    this.#frameworkUrl = new URL(
      options.frameworkUrl ?? "./framework/",
      import.meta.url,
    ).href;
    this.#workerUrl = new URL(
      options.workerUrl ?? "./worker.js",
      import.meta.url,
    ).href;
    this.#name = options.name ?? "pwsh-engine";
  }

  static async create(
    options: CreatePwshWorkerEngineOptions,
  ): Promise<PwshWorkerEngineClient> {
    const client = new PwshWorkerEngineClient(options);
    await client.#startWorker();
    return client;
  }

  readonly fs: VirtualFileSystem = {
    writeFile: async (path, data) => {
      checkData(data);
      // Snapshot the view now, even if a previous command is still active.
      await this.#enqueue({ type: "fs.writeFile", path, data: new Uint8Array(data) },
        "fs.writeFile-complete", {});
    },
    readFile: async path =>
      (await this.#enqueue({ type: "fs.readFile", path }, "fs.readFile-complete", {})).result,
    mkdir: async path => {
      await this.#enqueue({ type: "fs.mkdir", path }, "fs.mkdir-complete", {});
    },
    list: async path =>
      (await this.#enqueue({ type: "fs.list", path }, "fs.list-complete", {})).result,
    remove: async path => {
      await this.#enqueue({ type: "fs.remove", path }, "fs.remove-complete", {});
    },
    stat: async path =>
      (await this.#enqueue({ type: "fs.stat", path }, "fs.stat-complete", {})).result,
  };

  get version(): string {
    return this.#version;
  }

  get terminated(): boolean {
    return this.#state === "terminated" || this.#state === "failed";
  }

  analyze(code: string, options: PwshWorkerOperationOptions = {}): Promise<ScriptAnalysis> {
    return this.#enqueue({ type: "analyze", code }, "analysis", options)
      .then(reply => reply.result);
  }

  async execute(
    code: string,
    options: PwshWorkerExecuteOptions = {},
  ): Promise<ExecuteResult> {
    const operation: WorkerOperation = { type: "execute", code };
    if (options.parameters !== undefined) operation.parameters = copyParameters(options.parameters);
    const reply = await this.#enqueue(operation, "result", options);
    return reply.result;
  }

  async reset(options: PwshWorkerOperationOptions = {}): Promise<void> {
    await this.#enqueue({ type: "reset" }, "reset-complete", options);
  }

  restart(): Promise<void> {
    if (this.#restarting) {
      return this.#restarting;
    }

    this.#stopWorker(
      new PwshWorkerTerminatedError(
        "pwsh-engine worker was restarted; session state was lost",
      ),
    );
    this.#failure = undefined;
    this.#state = "starting";

    const restarting = this.#startWorker().finally(() => {
      if (this.#restarting === restarting) {
        this.#restarting = undefined;
      }
    });
    this.#restarting = restarting;
    return restarting;
  }

  terminate(): void {
    if (this.#state === "terminated" && !this.#worker) {
      return;
    }
    this.#state = "terminated";
    this.#stopWorker(new PwshWorkerTerminatedError());
  }

  async #startWorker(): Promise<void> {
    this.#state = "starting";

    let worker: Worker;
    try {
      worker = new Worker(this.#workerUrl, {
        type: "module",
        name: this.#name,
      });
    } catch (error) {
      this.#state = "failed";
      this.#failure =
        error instanceof Error ? error : new Error(String(error));
      throw this.#failure;
    }

    this.#worker = worker;
    worker.addEventListener("message", (event) => {
      if (this.#worker === worker) {
        this.#handleMessage(event.data as PwshWorkerResponse);
      }
    });
    worker.addEventListener("messageerror", () => {
      if (this.#worker === worker) {
        this.#failWorker(
          new Error("pwsh-engine worker sent an unreadable message"),
        );
      }
    });
    worker.addEventListener("error", (event) => {
      if (this.#worker === worker) {
        const detail = event.message ? `: ${event.message}` : "";
        const error = new PwshEngineCrashError(
          `pwsh-engine worker crashed${detail}; session state was lost`,
        );
        if (this.#state === "ready") {
          // Reject the active operation with the crash, keep queued
          // operations, and bring up a fresh worker for them.
          const active = this.#active;
          this.#active = undefined;
          if (active) {
            this.#clearOperationHooks(active);
            active.reject(error);
          }
          this.#recoverFromCrash();
        } else {
          this.#failWorker(error);
        }
      }
    });

    const id = this.#nextId++;
    const ready = new Promise<string>((resolve, reject) => {
      this.#init = { id, resolve, reject };
    });
    this.#post({ id, type: "init", frameworkUrl: this.#frameworkUrl, features: this.#features });

    try {
      this.#version = await ready;
    } catch (error) {
      if (this.#worker === worker) {
        this.#state = "failed";
        this.#failure =
          error instanceof Error ? error : new Error(String(error));
        this.#stopWorker(this.#failure);
      }
      throw error;
    }

    if (this.#worker !== worker) {
      throw new PwshWorkerTerminatedError(
        "pwsh-engine worker was terminated during startup",
      );
    }
    this.#state = "ready";
    this.#processQueue();
  }

  #enqueue<T extends WorkerOperation>(
    request: T,
    expected: OperationReplies[T["type"]]["type"],
    options: PwshWorkerOperationOptions,
  ): Promise<OperationReplies[T["type"]]> {
    if (
      options.timeoutMs !== undefined &&
      (!Number.isFinite(options.timeoutMs) || options.timeoutMs < 0)
    ) {
      return Promise.reject(
        new RangeError("timeoutMs must be a finite number greater than or equal to 0"),
      );
    }
    if (options.signal?.aborted) {
      return Promise.reject(abortReason(options.signal));
    }
    if (this.#state === "terminated") {
      return Promise.reject(new PwshWorkerTerminatedError());
    }
    if (this.#state === "failed") {
      return Promise.reject(
        this.#failure ?? new PwshWorkerTerminatedError(),
      );
    }

    return new Promise<OperationReplies[T["type"]]>((resolve, reject) => {
      const operation: Operation = {
        request: { ...request, id: this.#nextId++ },
        resolve(reply) {
          if (reply.type !== expected) {
            reject(new Error(`unexpected pwsh-engine worker response: ${reply.type}`));
            return;
          }
          // The unique reply tag restores the request type erased by the queue.
          resolve(reply as OperationReplies[T["type"]]);
        },
        reject,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
      };

      if (options.signal) {
        operation.abortHandler = () => this.#abortOperation(operation);
        options.signal.addEventListener("abort", operation.abortHandler, {
          once: true,
        });
      }

      this.#queue.push(operation);
      this.#processQueue();
    });
  }

  #processQueue(): void {
    if (
      this.#state !== "ready" ||
      !this.#worker ||
      this.#active ||
      this.#queue.length === 0
    ) {
      return;
    }

    const operation = this.#queue.shift()!;
    this.#active = operation;

    if (operation.timeoutMs !== undefined) {
      operation.timer = setTimeout(() => {
        if (this.#active === operation) {
          const error = new PwshWorkerTimeoutError(operation.timeoutMs!);
          this.#state = "terminated";
          this.#stopWorker(
            new PwshWorkerTerminatedError(
              "pwsh-engine worker was terminated after a timeout; session state was lost",
            ),
            error,
          );
        }
      }, operation.timeoutMs);
    }

    try {
      this.#post(operation.request);
    } catch (error) {
      this.#active = undefined;
      this.#clearOperationHooks(operation);
      operation.reject(error);
      queueMicrotask(() => this.#processQueue());
    }
  }

  #handleMessage(message: PwshWorkerResponse): void {
    if (this.#init && message.id === this.#init.id) {
      const init = this.#init;
      this.#init = undefined;
      if (message.type === "ready") {
        init.resolve(message.version);
      } else if (message.type === "error") {
        init.reject(deserializeError(message.error));
      } else {
        init.reject(
          new Error(`unexpected pwsh-engine worker response: ${message.type}`),
        );
      }
      return;
    }

    const operation = this.#active;
    if (!operation || message.id !== operation.request.id) {
      return;
    }

    this.#active = undefined;
    this.#clearOperationHooks(operation);

    if (message.type === "error" && message.error.fatal) {
      operation.reject(new PwshEngineCrashError(message.error.message));
      this.#recoverFromCrash();
      return;
    } else if (message.type === "error") {
      operation.reject(deserializeError(message.error));
    } else if (message.type === "ready") {
      operation.reject(new Error("unexpected pwsh-engine worker response: ready"));
    } else {
      operation.resolve(message);
    }

    this.#processQueue();
  }

  #abortOperation(operation: Operation): void {
    const queuedIndex = this.#queue.indexOf(operation);
    if (queuedIndex >= 0) {
      this.#queue.splice(queuedIndex, 1);
      this.#clearOperationHooks(operation);
      operation.reject(abortReason(operation.signal!));
      return;
    }

    if (this.#active === operation) {
      this.#state = "terminated";
      this.#stopWorker(
        new PwshWorkerTerminatedError(
          "pwsh-engine worker was terminated by abort; session state was lost",
        ),
        abortReason(operation.signal!),
      );
    }
  }

  /**
   * Replaces a crashed worker with a fresh one. Queued operations are
   * kept and run on the new worker (session state is lost). If the new
   * worker fails to start, the client ends in the failed state and
   * queued operations reject with that failure.
   */
  #recoverFromCrash(): void {
    const worker = this.#worker;
    this.#worker = undefined;
    worker?.terminate();
    this.#state = "starting";
    this.#failure = undefined;
    void this.#startWorker().catch((error: unknown) => {
      if (this.#state !== "terminated") {
        this.#failWorker(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    });
  }

  #failWorker(error: Error): void {
    this.#state = "failed";
    this.#failure = error;
    this.#stopWorker(error);
  }

  #stopWorker(pendingReason: unknown, activeReason = pendingReason): void {
    const worker = this.#worker;
    this.#worker = undefined;
    worker?.terminate();

    if (this.#init) {
      const init = this.#init;
      this.#init = undefined;
      init.reject(pendingReason);
    }

    if (this.#active) {
      const operation = this.#active;
      this.#active = undefined;
      this.#clearOperationHooks(operation);
      operation.reject(activeReason);
    }

    const queued = this.#queue;
    this.#queue = [];
    for (const operation of queued) {
      this.#clearOperationHooks(operation);
      operation.reject(pendingReason);
    }
  }

  #clearOperationHooks(operation: Operation): void {
    if (operation.timer !== undefined) {
      clearTimeout(operation.timer);
      operation.timer = undefined;
    }
    if (operation.signal && operation.abortHandler) {
      operation.signal.removeEventListener("abort", operation.abortHandler);
      operation.abortHandler = undefined;
    }
  }

  #post(message: PwshWorkerRequest): void {
    if (message.type === "fs.writeFile") {
      this.#worker?.postMessage(message, [message.data.buffer]);
    } else {
      this.#worker?.postMessage(message);
    }
  }
}

/**
 * Creates a PowerShell engine running in a dedicated Web Worker.
 *
 * Execution is asynchronous and queued one operation at a time, so the
 * calling thread stays responsive. Aborting or timing out the active
 * operation terminates the worker and loses session state; call restart()
 * to create a fresh worker.
 */
export async function createPwshWorkerEngine(
  options: CreatePwshWorkerEngineOptions = {},
): Promise<PwshWorkerEngine> {
  return PwshWorkerEngineClient.create(options);
}
