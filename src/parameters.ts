import type { Parameters } from "./core.js";

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// Snapshot before queuing and reject values JSON would silently drop or turn into null.
export function copyParameters(input: Parameters): Parameters {
  if (!input || typeof input !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    throw new TypeError("Expected a parameter record");
  }
  const result: Parameters = Object.create(null);
  const names = new Set<string>();
  for (const [name, value] of Object.entries(input)) {
    if (!name.trim() || names.has(name.toLowerCase())) {
      throw new TypeError(`Empty or duplicate parameter name: ${name}`);
    }
    names.add(name.toLowerCase());
    if (value === null || typeof value === "string" || typeof value === "boolean" || finite(value)) {
      result[name] = value;
    } else if (Array.isArray(value)) {
      const items = [...value];
      if (items.every(v => typeof v === "string") || items.every(finite)) {
        result[name] = items;
        continue;
      }
      throw new TypeError(`Expected a string or number array for ${name}`);
    } else {
      throw new TypeError(`Invalid value for ${name}`);
    }
  }
  return result;
}
