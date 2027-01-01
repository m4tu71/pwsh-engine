function check(ok, message) {
  if (!ok) throw new Error(message);
}

async function rejects(operation, name) {
  try {
    await operation;
  } catch (error) {
    if (error.name !== name) throw error;
    return;
  }
  throw new Error("Expected " + name);
}

export async function checkFiles(engine, archive) {
  const { fs } = engine;
  const root = "/work/files";
  const csv = root + "/日本語.csv";
  const bytes = new TextEncoder().encode("Name\r\n東京\r\n京都\r\n");
  async function roundTrip(path, data) {
    const expected = data.slice();
    await fs.writeFile(path, data);
    const copy = await fs.readFile(path);
    for (const view of [data, copy]) {
      check(view instanceof Uint8Array && view.length === expected.length &&
        view.every((byte, i) => byte === expected[i]), path + " byte mismatch");
    }
  }
  async function run(script) {
    const result = await engine.execute(script);
    check(!result.hadErrors && !result.crashed, result.errors);
    return result.output.trim();
  }

  await fs.mkdir(root + "/nested/sub");
  await fs.mkdir(root + "/nested");
  await roundTrip(root + "/empty", new Uint8Array());
  await roundTrip(csv, bytes);
  const entries = await fs.list(root + "//./");
  check(entries.length === 3 && entries[1].type === "directory" && entries[1].size === 0 &&
    entries[2].path === csv && entries[2].name === "日本語.csv" &&
    entries[2].type === "file" && entries[2].size === bytes.length, JSON.stringify(entries));

  for (const path of ["", "relative", "/work2/file", "/work/../tmp", "/work\\file",
    "/work/a\0b", "/work/\ud800", "/work/" + "あ".repeat(86)]) {
    await rejects(fs.stat(path), "EINVAL");
  }
  await rejects(fs.remove("/work/."), "EINVAL");
  await rejects(fs.readFile(root), "EISDIR");
  await rejects(fs.list(csv), "ENOTDIR");
  await rejects(fs.readFile(root + "/missing"), "ENOENT");
  await rejects(fs.remove(root + "/missing"), "ENOENT");
  await rejects(fs.remove(root), "EIO");
  await rejects(fs.writeFile(csv, new Uint8Array(16 * 1024 * 1024 + 1)), "EFBIG");
  check((await fs.readFile(csv)).join() === bytes.join(), "Failed write changed CSV");

  await run("$stream = [IO.File]::Create('/work/files/large'); " +
    "try { $stream.SetLength(16777217) } finally { $stream.Dispose() }");
  await rejects(fs.readFile(root + "/large"), "EFBIG");
  await fs.remove(root + "/large");

  await run("[IO.Directory]::CreateSymbolicLink('/work/files/link','/tmp') | Out-Null");
  await rejects(fs.writeFile(root + "/link/file", bytes), "EINVAL");
  await run("[IO.Directory]::Delete('/work/files/link')");
  check(await run("(Import-Csv " + csv + ").Name -join ','") === "東京,京都", "CSV import");
  if (archive) {
    await run("Compress-Archive " + csv + " /work/files/data.zip");
    const zip = await fs.readFile(root + "/data.zip");
    await roundTrip(root + "/copy.zip", zip);
    await run("Expand-Archive /work/files/copy.zip /work/files/out");
    check((await fs.readFile(root + "/out/日本語.csv")).join() === bytes.join(), "ZIP contents");
  }
  await roundTrip(csv, new Uint8Array([0, 255]));
  await fs.remove(root + "/nested/sub");
  await fs.remove(root + "/nested");
  await fs.remove(root + "/empty");
  await rejects(fs.stat(root + "/empty"), "ENOENT");
  await engine.reset();
  check((await fs.stat(csv)).size === 2, "reset lost files");
}
