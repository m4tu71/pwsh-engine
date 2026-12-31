function flag(name, env) {
  const value = env[name] ?? "true";
  if (!["true", "false"].includes(value)) throw new Error(`Expected ${name}=true or false`);
  return value === "true";
}

export function buildOptions(env = process.env) {
  const includeWeb = flag("IncludeWeb", env);
  const includeArchive = flag("IncludeArchive", env);
  const variant = `${includeWeb ? "with" : "without"}-web-${includeArchive ? "with" : "without"}-archive`;
  return { includeWeb, includeArchive, variant };
}
