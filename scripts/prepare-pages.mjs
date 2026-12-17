// Assembles the GitHub Pages preview site into _site/.
//
// The preview intentionally mirrors the package layout used by
// examples/basic: the example lives at examples/basic/ and imports the
// built package from ../../dist/. Only the example, dist/, and a small
// build-info.json are published; the rest of the repository is not.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(root, process.env.PAGES_OUTPUT_DIR ?? "_site");

function copyDirectory(source, destination) {
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const sourcePath = join(source, entry.name);
    const destinationPath = join(destination, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, destinationPath);
    } else if (entry.isFile()) {
      copyFileSync(sourcePath, destinationPath);
    } else {
      throw new Error(`unsupported file type in preview input: ${sourcePath}`);
    }
  }
}

function requireFile(path, hint) {
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new Error(`missing ${path}. ${hint}`);
  }
}

const distDir = join(root, "dist");
const exampleDir = join(root, "examples", "basic");
requireFile(join(distDir, "index.js"), "Run `npm run build` first.");
requireFile(
  join(distDir, "framework", "_framework", "dotnet.js"),
  "Run `npm run build` first.",
);
requireFile(join(exampleDir, "index.html"), "The basic example is missing.");

const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const buildInfo = {
  version: packageJson.version,
  commit: process.env.GITHUB_SHA ?? process.env.PWSH_ENGINE_COMMIT ?? "local",
  ref: process.env.GITHUB_REF_NAME ?? process.env.PWSH_ENGINE_REF ?? "local",
  builtAt: new Date().toISOString(),
};

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

copyDirectory(distDir, join(outputDir, "dist"));
copyDirectory(exampleDir, join(outputDir, "examples", "basic"));

writeFileSync(join(outputDir, "build-info.json"), `${JSON.stringify(buildInfo, null, 2)}\n`);
writeFileSync(join(outputDir, ".nojekyll"), "");
writeFileSync(
  join(outputDir, "index.html"),
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>pwsh-engine preview</title>
<meta http-equiv="refresh" content="0; url=examples/basic/">
</head>
<body>
<p><a href="examples/basic/">Open the pwsh-engine basic example</a></p>
</body>
</html>
`,
);

console.log(
  `Pages preview prepared in ${outputDir} ` +
    `(version ${buildInfo.version}, commit ${buildInfo.commit}, ref ${buildInfo.ref})`,
);
