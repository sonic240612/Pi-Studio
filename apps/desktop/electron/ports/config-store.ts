/**
 * Abstraction for reading and patching JSON key-value configuration files (DIP).
 */
export interface JsonKeyValueStore {
  read<T extends Record<string, unknown> = Record<string, unknown>>(): Promise<T>;
  patch<T extends Record<string, unknown> = Record<string, unknown>>(partial: Record<string, unknown>): Promise<T>;
}
