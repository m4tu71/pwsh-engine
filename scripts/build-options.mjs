function flag(name, env, fallback) {
  const value = env[name] ?? String(fallback);
  if (!["true", "false"].includes(value)) throw new Error(`Expected ${name}=true or false`);
  return value === "true";
}

export function buildOptions(env = process.env, requested = env.PwshBuildProfile) {
  // Inbox selects individual flags and keeps the package profile null.
  const inbox = requested === "inbox";
  if (inbox && env.PwshBuildProfile !== undefined) {
    throw new Error("Unset PwshBuildProfile before running build:inbox");
  }
  if (!inbox && requested !== undefined && requested !== "minimal") {
    throw new Error(`Unknown build profile: ${requested}`);
  }
  if (env.PwshBuildProfile !== undefined && env.PwshBuildProfile !== requested) {
    throw new Error(`Conflicting PwshBuildProfile=${env.PwshBuildProfile} and ${requested}`);
  }

  const minimal = requested === "minimal";
  const includeWeb = flag("IncludeWeb", env, !minimal && !inbox);
  const includeArchive = flag("IncludeArchive", env, !minimal);
  const publishTrimmed = flag("PublishTrimmed", env, false);
  if (publishTrimmed) throw new Error("PublishTrimmed must be false");
  if (inbox && (includeWeb || !includeArchive)) {
    throw new Error("Inbox requires IncludeWeb=false and IncludeArchive=true");
  }
  if (minimal && (includeWeb || includeArchive)) {
    throw new Error("Minimal requires IncludeWeb=false and IncludeArchive=false");
  }

  // Explicit feature switches alone do not select a named profile.
  const profile = minimal ? "minimal" : includeWeb && includeArchive ? "default" : null;
  const variant = `${includeWeb ? "with" : "without"}-web-${includeArchive ? "with" : "without"}-archive`;
  return { profile, includeWeb, includeArchive, publishTrimmed, variant };
}
