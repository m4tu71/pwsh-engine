// Run from the repository root after building and regenerating the support tables.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const json = path => JSON.parse(read(path).replace(/^\uFEFF/, ""));
const out = "_diag/current";
mkdirSync(out, { recursive: true });
function save(name, text) {
  writeFileSync(out + "/" + name, text.trimEnd() + "\n");
}

const { exports, main, types } = json("package.json");
save("exports.json", JSON.stringify({ exports, main, types }, null, 2));
const [pack] = json("_diag/pack.json");
const paths = pack.files.map(file => file.path).sort();
save("files.txt", paths.join("\n"));
const declarations = paths.filter(path => path.endsWith(".d.ts"));
save("types.txt", declarations.map(path => "// " + path + "\n" + read(path)).join("\n"));

const { summary, results, commands, unsupported } = json("docs/probe-results.json");
delete summary.date;
save("summary.json", JSON.stringify(summary, null, 2));
// One line per item keeps diffs local even when a probe is added or removed.
function rows(name, items) {
  save(name, items.map(item => JSON.stringify(item)).sort().join("\n"));
}
rows("commands.jsonl", commands);
rows("unsupported.jsonl", unsupported);
rows("probes.jsonl", results.map(({ category, name, status, output, errors, ms, ...rest }) =>
  ({ category, name, status, output, errors, ...rest })));
