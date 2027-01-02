export interface FileEntry {
  name: string;
  path: string;
  size: number;
  type: "file" | "directory";
}

export interface VirtualFileSystem {
  writeFile(path: string, data: Uint8Array): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  mkdir(path: string): Promise<void>;
  list(path: string): Promise<FileEntry[]>;
  remove(path: string): Promise<void>;
  stat(path: string): Promise<FileEntry>;
}

export interface FileExports {
  WriteFile(path: string, data: Uint8Array): void;
  ReadFile(path: string): Uint8Array;
  FileMetadata(operation: string, path: string): string;
}

function failure(name: string, message: string): Error {
  return Object.assign(new Error(message), { name });
}

// Reject before allocating the queue snapshot or marshalling to Wasm.
// Keep this in sync with VirtualFileSystem.MaxBytes.
export function checkData(data: Uint8Array): void {
  if (!(data instanceof Uint8Array)) throw new TypeError("Expected Uint8Array");
  if (data.byteLength > 16 * 1024 * 1024) {
    throw failure("EFBIG", "File exceeds 16 MiB");
  }
}

async function invoke<T>(path: string, operation: () => T): Promise<T> {
  if (typeof path !== "string" || /[\uD800-\uDFFF]/u.test(path)) {
    throw failure("EINVAL", "Expected a valid Unicode path");
  }
  try {
    return operation();
  } catch (error) {
    const code = /pwsh-fs:([A-Z]+):/.exec(String(error))?.[1];
    if (!code) throw error;
    throw failure(code, code + ": " + path);
  }
}

export function createFileSystem(host: FileExports): VirtualFileSystem {
  return {
    writeFile: (path, data) => invoke(path, () => {
      checkData(data);
      host.WriteFile(path, data);
    }),
    readFile: path => invoke(path, () => host.ReadFile(path)),
    mkdir: path => invoke(path, () => { host.FileMetadata("mkdir", path); }),
    remove: path => invoke(path, () => { host.FileMetadata("remove", path); }),
    list: path => invoke(path, () => JSON.parse(host.FileMetadata("list", path))),
    stat: path => invoke(path, () => JSON.parse(host.FileMetadata("stat", path))),
  };
}
