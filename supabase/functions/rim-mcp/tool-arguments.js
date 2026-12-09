const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function invalidArguments() {
  throw new Error("invalid_arguments");
}

/**
 * Validate JSON-RPC tool arguments against the exact JSON Schema advertised
 * by tools/list. Keep this deliberately limited to the schema keywords used
 * by RIM's read-only tool contract; unsupported schemas fail closed.
 */
export function validateMcpToolArguments(spec, value) {
  const schema = spec?.inputSchema;
  if (!schema || schema.type !== "object" || value === null ||
      typeof value !== "object" || Array.isArray(value)) {
    invalidArguments();
  }

  const properties = schema.properties && typeof schema.properties === "object"
    ? schema.properties
    : {};
  const keys = Object.keys(value);

  if (schema.additionalProperties === false &&
      keys.some(key => !Object.hasOwn(properties, key))) {
    invalidArguments();
  }

  for (const required of schema.required || []) {
    if (!Object.hasOwn(value, required)) invalidArguments();
  }

  for (const [key, argument] of Object.entries(value)) {
    const rule = properties[key];
    if (!rule) continue;

    if (rule.type === "integer") {
      if (typeof argument !== "number" || !Number.isSafeInteger(argument)) {
        invalidArguments();
      }
      if (rule.minimum !== undefined && argument < rule.minimum) invalidArguments();
      if (rule.maximum !== undefined && argument > rule.maximum) invalidArguments();
      continue;
    }

    if (rule.type === "string") {
      if (typeof argument !== "string") invalidArguments();
      if (rule.minLength !== undefined && argument.length < rule.minLength) invalidArguments();
      if (rule.maxLength !== undefined && argument.length > rule.maxLength) invalidArguments();
      if (rule.format === "uuid" && !UUID_PATTERN.test(argument)) invalidArguments();
      continue;
    }

    invalidArguments();
  }

  return value;
}
