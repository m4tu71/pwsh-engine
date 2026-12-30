import { installHttpSync } from "./web.js";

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
      if (service !== "httpSync") throw new Error("unknown JS service");
      installHttpSync();
      if (typeof Reflect.get(globalThis, "__pwshHttpSync") !== "function") {
        throw new Error("HTTP implementation is missing");
      }
    } catch (cause) {
      throw new Error(`${id}: cannot initialize ${service}: ${cause}`, { cause });
    }
  }
  return enabled;
}
