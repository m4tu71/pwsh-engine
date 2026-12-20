// Renders the generated support tables in English and Japanese from
// probe results. Both languages share the same table rows (probe code,
// status, and the English notes / observed results); only the title,
// introduction, status legend, summary, and headings are localized.
// Do not hand-edit the generated files: change this renderer or
// scripts/probe-definitions.mjs and regenerate with
// `npm run probe:support -- --write` (re-probe) or
// `npm run probe:support -- --render-only` (re-render from
// docs/probe-results.json without re-probing).

function esc(s) {
  return String(s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");
}

function row(r) {
  const detail =
    r.status === "verified"
      ? r.note
      : [r.note, (r.output || r.errors).split("\n")[0]]
          .filter(Boolean)
          .join(" — ");
  return `| ${esc(r.name)} | ${r.status} | \`${esc(r.code ?? "—")}\` | ${esc(detail)} |`;
}

const TITLES = {
  en: {
    language: "PowerShell language",
    dotnet: ".NET types and APIs",
    environment: "Providers, drives, environment",
    boundary: "Error and boundary conditions",
  },
  ja: {
    language: "PowerShell言語",
    dotnet: ".NET型とAPI",
    environment: "プロバイダー、ドライブ、環境",
    boundary: "エラーと境界条件",
  },
};

function renderMatrix(lang, { summary, results, unsupported }) {
  const byCategory = (cat) =>
    results
      .filter((r) => r.category === cat)
      .sort((a, b) => a.name.localeCompare(b.name));
  const head =
    lang === "ja"
      ? [
          "# 対応表",
          "",
          "[English](support-matrix.md)",
          "",
          `pwsh-engine ${summary.engineVersion} / PowerShell ${summary.psVersion}、${summary.date}実測。`,
          "下の各プローブをビルド済みエンジンで実行した結果",
          "（Node、クラッシュやハングを隔離するため1プローブ1プロセス）。",
          "再生成は `npm run probe:support -- --write`。プローブ定義は",
          "`scripts/probe-definitions.mjs`、生結果は `probe-results.json`。",
          "このファイルは生成物で、手書き編集は再生成で消える。",
          "表の行（プローブコード、状態、備考／実測結果）は英語版と共通で、",
          "備考と実測結果は英語のまま。",
          "",
          "状態の意味: **verified** = プローブが期待出力で成功、",
          "**error** = PowerShellエラーで失敗したがエンジンは生存、",
          "**crash** = wasmエンジンがトラップ（セッション消失、",
          "Worker APIが自動復旧）、**not-supported** = 意図的に利用不可",
          "または対話系で未実行、**untested** = 登録済みだがプローブなし。",
          "",
          "Web系プローブはNodeではcurl経由のHTTPブリッジで実行する。",
          "ブラウザでは同じコマンドレットが同期XMLHttpRequestを使い",
          "CORS制約を受けるため、ネットワーク系は結果が変わりうる。",
          "対話動作（プロンプト、GUI）はこの方法では測れないため、",
          "推測せずnot-supportedとしている。",
          "",
          "## 集計",
          "",
          `- 登録コマンド: ${summary.registeredCommands}（エイリアス: ${summary.aliases}）`,
          `- コマンドレット／組み込み関数プローブ: ${summary.cmdlet.total}件 — verified ${summary.cmdlet.verified}、error ${summary.cmdlet.error}、crash ${summary.cmdlet.crash}、not-supported ${summary.cmdlet.notSupported}、untested ${summary.cmdlet.untested}`,
          `- 言語／.NET／環境／境界プローブ: ${summary.extra.total}件 — verified ${summary.extra.verified}、error ${summary.extra.error}、crash ${summary.extra.crash}、not-supported ${summary.extra.notSupported}`,
          "",
          "## コマンドレットと組み込み関数",
          "",
          "全コマンドの表は [cmdlets.ja.md](cmdlets.ja.md) を参照。",
          "",
        ]
      : [
          "# Support matrix",
          "",
          "[日本語版](support-matrix.ja.md)",
          "",
          `pwsh-engine ${summary.engineVersion} / PowerShell ${summary.psVersion}, measured ${summary.date}`,
          "by running every probe below in the built engine (Node, one process",
          "per probe so crashes and hangs are isolated). Regenerate with",
          "`npm run probe:support -- --write`. Probe definitions live in",
          "`scripts/probe-definitions.mjs`; raw results in `probe-results.json`.",
          "This file is generated; hand edits are overwritten on regeneration.",
          "",
          "Statuses: **verified** = probe succeeded with the expected output;",
          "**error** = probe failed with a PowerShell error and the engine",
          "survived; **crash** = probe trapped the wasm engine (session lost,",
          "the Worker API recovers automatically); **not-supported** =",
          "intentionally unavailable or interactive, not executed;",
          "**untested** = registered but no probe.",
          "",
          "Web probes run through a curl-backed HTTP bridge under Node; in the",
          "browser the same cmdlets use synchronous XMLHttpRequest and are",
          "subject to CORS, so browser results can differ for network items.",
          "Interactive behavior (prompts, GUI) cannot be measured this way and",
          "is marked not-supported rather than guessed.",
          "",
          "## Summary",
          "",
          `- Registered commands: ${summary.registeredCommands} (aliases: ${summary.aliases})`,
          `- Cmdlets/functions probed: ${summary.cmdlet.total} — verified ${summary.cmdlet.verified}, error ${summary.cmdlet.error}, crash ${summary.cmdlet.crash}, not-supported ${summary.cmdlet.notSupported}, untested ${summary.cmdlet.untested}`,
          `- Language/.NET/environment/boundary probes: ${summary.extra.total} — verified ${summary.extra.verified}, error ${summary.extra.error}, crash ${summary.extra.crash}, not-supported ${summary.extra.notSupported}`,
          "",
          "## Cmdlets and built-in functions",
          "",
          "See [cmdlets.md](cmdlets.md) for the full per-command table.",
          "",
        ];
  const tableHead =
    lang === "ja"
      ? "| 項目 | 状態 | プローブ | 備考／実測結果（英語） |"
      : "| Item | Status | Probe | Notes / observed result |";
  return [
    ...head,
    ...Object.entries(TITLES[lang]).flatMap(([cat, title]) => [
      `## ${title}`,
      "",
      tableHead,
      "|---|---|---|---|",
      ...byCategory(cat).map(row),
      "",
    ]),
    lang === "ja" ? "## 未登録" : "## Not registered",
    "",
    lang === "ja"
      ? "`Get-Command` で確認したところ、以下は存在しない:"
      : "Checked with `Get-Command`; these are absent:",
    "",
    ...unsupported.map(
      (r) =>
        `- ${r.name}${r.registered ? (lang === "ja" ? " — 想定外に登録されている" : " — unexpectedly registered") : ""}`,
    ),
    "",
  ].join("\n");
}

function renderCmdlets(lang, { summary, results, unsupported, commands }) {
  const cmdletResults = results.filter((r) => r.category === "cmdlet");
  const probedNames = new Set(cmdletResults.map((r) => r.name));
  const untested = commands.filter((c) => !probedNames.has(c.name));
  const moduleOf = new Map(commands.map((c) => [c.name, c.module]));
  const cmdletRows = [...cmdletResults].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const head =
    lang === "ja"
      ? [
          "# 対応コマンドレット",
          "",
          "[English](cmdlets.md)",
          "",
          `pwsh-engine ${summary.engineVersion} / PowerShell ${summary.psVersion}、${summary.date}実測。`,
          "`npm run probe:support -- --write` で生成され、下の各プローブを",
          "ビルド済みエンジンで1プローブ1プロセスで実行する。状態の定義と",
          "言語／.NET／環境の表は [support-matrix.ja.md](support-matrix.ja.md) を参照。",
          "このファイルは生成物で、手書き編集は再生成で消える。",
          "表の行（プローブコード、状態、備考／実測結果）は英語版と共通で、",
          "備考と実測結果は英語のまま。",
          "",
          `登録コマンド${summary.registeredCommands}件中、verified ${summary.cmdlet.verified}件、error ${summary.cmdlet.error}件（エンジンは生存）、crash ${summary.cmdlet.crash}件（セッション消失、Worker APIが復旧）、not-supported ${summary.cmdlet.notSupported}件、untested ${summary.cmdlet.untested}件。`,
          "",
          "| コマンドレット | 状態 | プローブ | 備考／実測結果（英語） |",
        ]
      : [
          "# Supported cmdlets",
          "",
          "[日本語版](cmdlets.ja.md)",
          "",
          `pwsh-engine ${summary.engineVersion} / PowerShell ${summary.psVersion}, measured ${summary.date}.`,
          "Generated by `npm run probe:support -- --write`, which runs every",
          "probe below in the built engine, one process per probe. See",
          "[support-matrix.md](support-matrix.md) for status definitions and",
          "the language/.NET/environment tables.",
          "This file is generated; hand edits are overwritten on regeneration.",
          "",
          `${summary.cmdlet.verified} verified, ${summary.cmdlet.error} error (engine survives), ${summary.cmdlet.crash} crash (session lost, Worker API recovers), ${summary.cmdlet.notSupported} not-supported, ${summary.cmdlet.untested} untested, out of ${summary.registeredCommands} registered commands.`,
          "",
          "| Cmdlet | Status | Probe | Notes / observed result |",
        ];
  const foot =
    lang === "ja"
      ? [
          "",
          "## 未登録",
          "",
          "以下のコマンドレットは利用できない（`Get-Command` で確認）:",
          "",
          ...unsupported.map(
            (r) =>
              `- ${r.name}${r.registered ? " — 想定外に登録されている" : ""}`,
          ),
          "",
          "PowerShell SDKアセンブリに含まれないモジュール",
          "（CimCmdlets、NetAdapter、ScheduledTasks、PackageManagement等）の",
          "コマンドレットは含まれない。外部プロセス、スレッド／ジョブ、",
          "リモーティング、OS依存操作は、コマンドレットが登録されていても",
          "ブラウザでは利用できない。各コマンドレットを実行すると実際に",
          "何が起きるかは上の表の通り。",
          "",
        ]
      : [
          "",
          "## Not registered",
          "",
          "These cmdlets are not available (checked with `Get-Command`):",
          "",
          ...unsupported.map(
            (r) => `- ${r.name}${r.registered ? " — unexpectedly registered" : ""}`,
          ),
          "",
          "Cmdlets from modules that are not part of the PowerShell SDK",
          "assemblies (CimCmdlets, NetAdapter, ScheduledTasks, PackageManagement,",
          "...) are not included. External processes, threading/jobs, remoting,",
          "and OS-specific operations remain unavailable in the browser even",
          "when the cmdlet is registered; the table above shows what actually",
          "happens when each one is invoked.",
          "",
        ];
  return [
    ...head,
    "|---|---|---|---|",
    ...cmdletRows.map((r) =>
      row({
        ...r,
        note: [moduleOf.get(r.name), r.note].filter(Boolean).join("; "),
      }),
    ),
    ...untested.map(
      (c) => `| ${esc(c.name)} | untested | \`—\` | ${esc(c.module)} |`,
    ),
    ...foot,
  ].join("\n");
}

// Returns a Map of docs/ file name to content.
export function renderSupportDocs(data) {
  return new Map([
    ["support-matrix.md", renderMatrix("en", data)],
    ["support-matrix.ja.md", renderMatrix("ja", data)],
    ["cmdlets.md", renderCmdlets("en", data)],
    ["cmdlets.ja.md", renderCmdlets("ja", data)],
  ]);
}
