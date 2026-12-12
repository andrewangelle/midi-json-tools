const show = (value: unknown) =>
  typeof value === 'string' ? JSON.stringify(value) : String(value);

/**
 * @name invalidValue
 * @description Throws the error for a value that the field at `path` cannot hold
 */
export function invalidValue(path: string, value: unknown): never {
  throw new Error(`Invalid value ${show(value)} for "${path}".`);
}

/**
 * @name integer
 * @description Returns the value when it is an integer from `min` to `max`, the values the field's bits hold
 */
export function integer(
  value: unknown,
  path: string,
  min: number,
  max: number,
): number {
  if (!Number.isInteger(value) || <number>value < min || <number>value > max) {
    invalidValue(path, value);
  }

  return <number>value;
}

/**
 * @name hexBytes
 * @description Returns the bytes of a hexadecimal String with two digits per byte
 */
export function hexBytes(value: unknown, path: string): Uint8Array {
  if (typeof value !== 'string' || !/^(?:[0-9A-Fa-f]{2})*$/.test(value)) {
    invalidValue(path, value);
  }

  return Uint8Array.from(value.match(/../g) ?? [], (pair) =>
    Number.parseInt(pair, 16),
  );
}

/**
 * @name text
 * @description Returns the value when it is a String
 */
export function text(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    invalidValue(path, value);
  }

  return value;
}
