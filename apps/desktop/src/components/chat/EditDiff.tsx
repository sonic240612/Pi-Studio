import { useEffect, useMemo, useState, type JSX } from "react";
import { piClient } from "../../api/piStudioClient";
import { editDiffRows } from "../../utils/diff";

/** Unified-diff view for edit tool calls: which file, and -/+ changed lines. */
export function EditDiff({ args }: { args: string }): JSX.Element {
  const parsed = useMemo(() => {
    try {
      return JSON.parse(args) as { path?: string; edits?: Array<{ oldText?: string; newText?: string }> };
    } catch {
      return null;
    }
  }, [args]);

  const path = parsed?.path;
  const edits = parsed?.edits;
  const [fileLines, setFileLines] = useState<string[] | null>(null);

  useEffect(() => {
    let alive = true;
    if (!path) {
      setFileLines(null);
      return;
    }
    void piClient
      .readFileAsBase64(path)
      .then((result) => {
        if (!alive) return;
        const text = new TextDecoder().decode(Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0)));
        setFileLines(text.split("\n"));
      })
      .catch(() => {
        if (alive) setFileLines(null);
      });
    return () => {
      alive = false;
    };
  }, [path]);

  if (!parsed || !edits?.length) return <pre>{args}</pre>;

  return (
    <div className="tool-diff">
      {edits.map((edit, editIndex) => {
        const rows = editDiffRows(edit.oldText ?? "", edit.newText ?? "");
        let fileNo: number | null = null;
        let delNo: number | null = null;
        if (fileLines && edit.newText) {
          const first = edit.newText.split("\n")[0];
          const idx = fileLines.indexOf(first);
          if (idx >= 0) {
            fileNo = idx + 1;
            delNo = idx + 1;
          }
        }
        return (
          <div key={editIndex} className="diff-hunk">
            <div className="diff-dots">…</div>
            {rows.map((row, rowIndex) => {
              let shownNo: number | undefined;
              let prefix = " ";
              if (row.type === "ctx") {
                shownNo = fileNo ?? undefined;
                fileNo = (fileNo ?? 0) + 1;
              } else if (row.type === "del") {
                shownNo = delNo ?? undefined;
                delNo = (delNo ?? 0) + 1;
                prefix = "-";
              } else {
                shownNo = fileNo ?? undefined;
                fileNo = (fileNo ?? 0) + 1;
                prefix = "+";
              }
              return (
                <div key={rowIndex} className={`diff-row diff-${row.type}`}>
                  <span className="diff-no">{shownNo ?? ""}</span>
                  <span>
                    {prefix}
                    {row.text}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
