import { FitAddon } from "@xterm/addon-fit";
import { useEffect, useRef, type JSX } from "react";
import { Terminal as XTerm } from "xterm";
import "xterm/css/xterm.css";
import { piClient } from "../../api/piStudioClient";
import { TERMINAL_UI_DEFAULTS } from "../../constants/ui";
import type { TermTabState } from "../../types/chat";

/** Embedded pi CLI TUI pane (pty helper process relays over IPC). */
export function TermPane({ tab }: { tab: TermTabState }): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const term = new XTerm({
      fontSize: TERMINAL_UI_DEFAULTS.FONT_SIZE,
      fontFamily: TERMINAL_UI_DEFAULTS.FONT_FAMILY,
      scrollback: TERMINAL_UI_DEFAULTS.SCROLLBACK,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    fit.fit();

    const applyRows = (): void => {
      if (term.rows > TERMINAL_UI_DEFAULTS.MIN_ROWS_FOR_SLACK) term.resize(term.cols, term.rows - 1);
      void piClient.termResize(tab.id, term.cols, term.rows);
    };
    applyRows();

    const args = tab.command ?? (tab.sessionPath ? ["--session", tab.sessionPath] : []);
    void piClient.termOpen(tab.id, tab.cwd, args);
    void piClient.termResize(tab.id, term.cols, term.rows);

    const offTerm = piClient.onTermEvent((tabId, event, payload) => {
      if (tabId !== tab.id) return;
      if (event === "data") term.write(String(payload));
      if (event === "exit") term.write(`\r\n[pi 종료 (코드 ${String(payload)})]\r\n`);
    });
    const inputDisp = term.onData((data) => void piClient.termWrite(tab.id, data));
    const observer = new ResizeObserver(() => {
      fit.fit();
      applyRows();
    });
    observer.observe(host);

    return () => {
      observer.disconnect();
      offTerm();
      inputDisp.dispose();
      term.dispose();
      void piClient.termKill(tab.id);
    };
  }, [tab.id]);

  return (
    <div className="term-pane">
      <div className="term-host" ref={hostRef} />
    </div>
  );
}
