import { services } from "./services.js";

// Internal verification only. null enables all bundled features, [] enables none.
export const startup: { enabled: readonly string[] | null } = { enabled: null };

export function selectFeatures(): string[] | null {
  return startup.enabled?.slice() ?? null;
}

export function prepareFeatures(
  bundled: Record<string, string | null>,
  requested: readonly string[] | null,
): string[] {
  const enabled = [...new Set(requested ?? Object.keys(bundled))];
  for (const id of enabled) {
    if (!Object.hasOwn(bundled, id)) throw new Error(`${id}: feature is not bundled`);
    const service = bundled[id];
    if (service === null) continue;
    try {
      const install = services.get(service);
      if (!install) throw new Error("unknown JS service");
      install();
    } catch (cause) {
      throw new Error(`${id}: cannot initialize ${service}: ${cause}`, { cause });
    }
  }
  return enabled;
}
