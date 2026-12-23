export interface ExtractTextOptions {
  joiner?: string;
  trim?: boolean;
}

interface TextContentBlock {
  type?: string;
  text?: string;
}

/**
 * Extracts plain text from an agent message content (plain string or array of content blocks).
 * Unifies text extraction across main process, renderer, and sync utilities.
 */
export function extractMessageText(content: unknown, options: ExtractTextOptions = {}): string {
  const { joiner = "", trim = false } = options;
  let result = "";
  if (typeof content === "string") {
    result = content;
  } else if (Array.isArray(content)) {
    result = content
      .filter((block): block is TextContentBlock => typeof block === "object" && block !== null)
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text as string)
      .join(joiner);
  }
  return trim ? result.trim() : result;
}
