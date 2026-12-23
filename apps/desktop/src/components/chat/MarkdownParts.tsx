import type { JSX, ReactNode } from "react";
import { piClient } from "../../api/piStudioClient";

/** Markdown link: always hand the URL to the OS browser, never navigate the app. */
export function ExternalLink({ href, children }: { href?: string; children?: ReactNode }): JSX.Element {
  return (
    <a
      href={href}
      onClick={(event) => {
        if (!href) return;
        event.preventDefault();
        void piClient.openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

export function CodeBlock({ children, className }: { children?: ReactNode; className?: string }): JSX.Element {
  const raw = String(children ?? "").replace(/\n$/, "");
  const isBlock = Boolean(className?.includes("language-")) || raw.includes("\n");
  if (!isBlock) return <code className={className}>{children}</code>;
  return (
    <span className="code-block">
      <button
        type="button"
        className="copy-btn"
        onClick={() => void navigator.clipboard.writeText(raw)}
        title="복사"
      >
        복사
      </button>
      <code className={className}>{children}</code>
    </span>
  );
}

export const ThinkingBlock = ({ text, open }: { text: string; open: boolean }): JSX.Element => (
  <details className="thinking-line" open={open}>
    <summary>Thinking...</summary>
    <pre>{text}</pre>
  </details>
);
