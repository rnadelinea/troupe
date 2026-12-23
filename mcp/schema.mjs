// Just enough JSON Schema to hold tool calls to what the tools declare, with errors an agent can act on.
const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);

/** The first thing wrong with a value, or null. */
export function mismatch(schema, value, path = "") {
  const at = path || "arguments";
  const types = schema.type && [schema.type].flat();
  const type = kind(value);
  if (types && !types.includes(type) && !(type === "integer" && types.includes("number"))) return `${at} must be ${types.join(" or ")}, not ${type}.`;
  if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of ${schema.enum.join(", ")}.`;
  if (type === "string") {
    if (value.trim().length < (schema.minLength ?? 0)) return `${at} is too short.`;
    if (value.length > (schema.maxLength ?? 2000)) return `${at} is ${value.length} characters. Keep it to ${schema.maxLength ?? 2000}.`;
  }
  if (type === "integer" || type === "number") {
    if (value < schema.minimum || value > schema.maximum) return `${at} must be between ${schema.minimum} and ${schema.maximum}.`;
  }
  if (type === "array") {
    if (value.length < (schema.minItems ?? 0)) return `${at} needs at least ${schema.minItems}.`;
    if (value.length > (schema.maxItems ?? 100)) return `${at} has ${value.length}. Send ${schema.maxItems ?? 100} at most.`;
    for (const [i, item] of value.entries()) {
      const wrong = schema.items && mismatch(schema.items, item, `${at}[${i}]`);
      if (wrong) return wrong;
    }
  }
  if (type === "object" && schema.properties) {
    const inside = (key) => (path ? `${path}.${key}` : key);
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) return `${inside(key)} is required.`;
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, key)) return `${inside(key)} isn't known. Use ${Object.keys(schema.properties).join(", ") || "no arguments"}.`;
      const wrong = mismatch(schema.properties[key], item, inside(key));
      if (wrong) return wrong;
    }
  }
  return null;
}
