/**
 * Convert a JSON value into a TypeScript type literal
 * used to type the response of a request from its committed fixture
 */
export function jsonToTsType(value: unknown, indent = 0): string {
  const pad = "  ".repeat(indent);
  const inner = "  ".repeat(indent + 1);

  if (value === null) return "null";
  if (value === undefined) return "unknown";

  const t = typeof value;
  if (t === "string") return "string";
  if (t === "number") return "number";
  if (t === "boolean") return "boolean";
  if (t === "bigint") return "bigint";

  if (Array.isArray(value)) {
    if (value.length === 0) return "unknown[]";
    const types = new Set(value.map((v) => jsonToTsType(v, indent)));
    if (types.size === 1) return `${[...types][0]}[]`;
    return `(${[...types].join(" | ")})[]`;
  }

  if (t === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    const body = entries
      .map(([k, v]) => {
        const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k)
          ? k
          : JSON.stringify(k);
        return `${inner}${key}: ${jsonToTsType(v, indent + 1)};`;
      })
      .join("\n");
    return `{\n${body}\n${pad}}`;
  }

  return "unknown";
}