/** The JSON Schema keywords the answers' schemas use. */
export interface Schema {
  readonly type?: 'object' | 'array' | 'string' | 'integer';
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: false;
  readonly items?: Schema;
  readonly pattern?: string;
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly anyOf?: readonly Schema[];
}

/** Whether `value` fits `schema`, for a model whose command line doesn't hold it to one. */
export function fits(schema: Schema, value: unknown): boolean {
  if (schema.anyOf && !schema.anyOf.some((option) => fits(option, value))) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if ('const' in schema && schema.const !== value) return false;
  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
      const { properties = {}, required = [], additionalProperties } = schema;
      return (
        required.every((key) => key in value) &&
        Object.entries(value).every(([key, field]) =>
          Object.hasOwn(properties, key)
            ? fits(properties[key], field)
            : additionalProperties !== false,
        )
      );
    }
    case 'array':
      return (
        Array.isArray(value) && value.every((item) => !schema.items || fits(schema.items, item))
      );
    case 'string':
      return (
        typeof value === 'string' && (!schema.pattern || new RegExp(schema.pattern).test(value))
      );
    case 'integer':
      return Number.isInteger(value);
    default:
      return true;
  }
}
