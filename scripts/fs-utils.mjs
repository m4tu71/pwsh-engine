// Manual recursive copy/remove helpers.
//
// fs.cpSync crashed the Node process with STATUS_ACCESS_VIOLATION
// (3221225477) on Windows (Node v22.23.4), both into a OneDrive checkout
// and into the system temp dir, while fs.rmSync and manual per-file
// operations worked. The build therefore avoids cpSync/rmSync and uses
// explicit per-file operations with retries for transient Windows
// locking (OneDrive sync, antivirus).
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";

const RETRYABLE_CODES = new Set(["EBUSY", "EPERM", "ENOTEMPTY", "EACCES"]);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withRetries(label, operation, retries = 10) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return operation();
    } catch (error) {
      lastError = error;
      if (!RETRYABLE_CODES.has(error?.code) || attempt === retries) {
        throw error;
      }
      sleepSync(100 * (attempt + 1));
    }
  }
  throw lastError;
}

/** Recursively copies a directory tree. Returns the number of files. */
export function copyTree(source, destination) {
  let files = 0;
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(destination, entry.name);
    if (entry.isDirectory()) {
      files += copyTree(from, to);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      withRetries(`copy ${from}`, () => copyFileSync(from, to));
      files++;
    }
  }
  return files;
}

/** Recursively removes a file or directory tree if it exists. */
export function removeTree(target) {
  if (!existsSync(target)) {
    return;
  }
  const stat = lstatSync(target);
  if (!stat.isDirectory()) {
    withRetries(`unlink ${target}`, () => {
      try {
        unlinkSync(target);
      } catch (error) {
        // Windows refuses to delete read-only files; clear and retry once.
        if (error?.code === "EPERM" || error?.code === "EACCES") {
          chmodSync(target, 0o666);
        }
        throw error;
      }
    });
    return;
  }
  for (const entry of readdirSync(target)) {
    removeTree(join(target, entry));
  }
  withRetries(`rmdir ${target}`, () => rmdirSync(target));
}
