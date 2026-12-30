export function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Set) return new Set([...value].map((entry) => deepClone(entry))) as T;
  if (value instanceof Map) {
    return new Map([...value.entries()].map(([key, entry]) => [deepClone(key), deepClone(entry)])) as T;
  }
  if (Array.isArray(value)) return value.map((entry) => deepClone(entry)) as T;
  const clone: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    clone[key] = deepClone(entry);
  }
  return clone as T;
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value as Record<string, unknown>)) deepFreeze(entry);
  }
  return value;
}