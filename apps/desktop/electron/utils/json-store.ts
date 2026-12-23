import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { JsonKeyValueStore } from "../ports/config-store.js";

/** Safely reads and parses a JSON file, returning `fallback` when missing or invalid. */
export async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return fallback;
  }
}

/** Ensures parent directory exists and writes pretty-printed JSON. */
export async function writeJsonFile(filePath: string, data: unknown, trailingNewline = false): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const serialized = JSON.stringify(data, null, 2);
  await writeFile(filePath, trailingNewline ? `${serialized}\n` : serialized, "utf8");
}

/** Reads an object JSON file, shallow-merges `partial`, writes it back, and returns the result. */
export async function patchJsonFile<T extends Record<string, unknown>>(
  filePath: string,
  partial: Record<string, unknown>,
  trailingNewline = false,
): Promise<T> {
  const current = await readJsonFile<Record<string, unknown>>(filePath, {});
  const next = { ...current, ...partial } as T;
  await writeJsonFile(filePath, next, trailingNewline);
  return next;
}

export class FileJsonStore implements JsonKeyValueStore {
  constructor(
    private readonly filePath: string,
    private readonly trailingNewline = false,
  ) {}

  async read<T extends Record<string, unknown> = Record<string, unknown>>(): Promise<T> {
    return readJsonFile<T>(this.filePath, {} as T);
  }

  async patch<T extends Record<string, unknown> = Record<string, unknown>>(
    partial: Record<string, unknown>,
  ): Promise<T> {
    return patchJsonFile<T>(this.filePath, partial, this.trailingNewline);
  }
}
