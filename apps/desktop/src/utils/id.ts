let counter = 0;

export function nextId(prefix: string): string {
  return `${prefix}-${++counter}`;
}
