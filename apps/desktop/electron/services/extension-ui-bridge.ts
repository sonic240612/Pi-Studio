import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { matchesKey, type KeyId } from "@earendil-works/pi-tui";
import type { ExtUiRequest } from "@pi-studio/shared";
import { EXT_KEY_ACTION_MAP, EXT_KEY_HINT_MAP, EXT_TUI_DEFAULTS } from "../constants/extension-key-map.js";

interface CustomOverlayComponent {
  render(width: number): string[];
  handleInput(data: string): void;
  dispose?(): void;
}

type NoticeListener = (sessionId: string, message: string, type: string) => void;
type CustomListener = (sessionId: string, lines: string[] | null) => void;
type UiRequestListener = (sessionId: string, payload: ExtUiRequest) => void;

/**
 * Bridges pi extension UI calls (notify, select, confirm, input, editor, custom TUI overlays)
 * to the Electron renderer and routes user answers/keystrokes back to pending promises.
 */
export class ExtensionUiBridge {
  private noticeListeners = new Set<NoticeListener>();
  private customListeners = new Set<CustomListener>();
  private uiListeners = new Set<UiRequestListener>();
  private pendingUi = new Map<string, { sessionId: string; resolve: (value: unknown) => void }>();
  private uiCounter = 0;
  private activeCustom: { sessionId: string; comp: CustomOverlayComponent } | null = null;

  onNotice(listener: NoticeListener): () => void {
    this.noticeListeners.add(listener);
    return () => {
      this.noticeListeners.delete(listener);
    };
  }

  onExtCustom(listener: CustomListener): () => void {
    this.customListeners.add(listener);
    return () => {
      this.customListeners.delete(listener);
    };
  }

  onUiRequest(listener: UiRequestListener): () => void {
    this.uiListeners.add(listener);
    return () => {
      this.uiListeners.delete(listener);
    };
  }

  answerUi(sessionId: string, id: string, value: unknown): void {
    const entry = this.pendingUi.get(id);
    if (!entry || entry.sessionId !== sessionId) return;
    this.pendingUi.delete(id);
    entry.resolve(value);
  }

  async sendCustomKey(sessionId: string, key: string): Promise<void> {
    const active = this.activeCustom;
    if (!active || active.sessionId !== sessionId) return;
    try {
      active.comp.handleInput(key);
      if (this.activeCustom?.sessionId === sessionId && this.activeCustom?.comp === active.comp) {
        this.pushCustom(sessionId, this.renderCustomLines(active.comp));
      }
    } catch {
      this.activeCustom = null;
      this.pushCustom(sessionId, null);
    }
  }

  createContextForSession(sessionId: string): ExtensionUIContext {
    return {
      select: (title: string, options: string[]): Promise<string | undefined> =>
        this.requestUi<string | undefined>(sessionId, { kind: "select", title, options }),
      confirm: (title: string, message: string): Promise<boolean> =>
        this.requestUi<boolean>(sessionId, { kind: "confirm", title, message }),
      input: (title: string, placeholder?: string): Promise<string | undefined> =>
        this.requestUi<string | undefined>(sessionId, { kind: "input", title, placeholder }),
      editor: (title: string, prefill?: string): Promise<string | undefined> =>
        this.requestUi<string | undefined>(sessionId, { kind: "editor", title, placeholder: prefill }),
      notify: (message: string, type?: "info" | "warning" | "error"): void => {
        for (const listener of this.noticeListeners) listener(sessionId, message, type ?? "info");
      },
      onTerminalInput: () => () => {},
      setStatus: () => {},
      setWorkingMessage: () => {},
      setWorkingVisible: () => {},
      setWorkingIndicator: () => {},
      setHiddenThinkingLabel: () => {},
      setWidget: () => {},
      setFooter: () => {},
      setHeader: () => {},
      setTitle: () => {},
      custom: <T>(
        factory: (
          tui: unknown,
          theme: unknown,
          keybindings: unknown,
          done: (result: T) => void,
        ) => Promise<CustomOverlayComponent> | CustomOverlayComponent,
      ): Promise<T> => this.runCustomOverlay(sessionId, factory),
      pasteToEditor: () => {},
      setEditorText: () => {},
      getEditorText: () => "",
      addAutocompleteProvider: () => {},
      setEditorComponent: () => {},
      getEditorComponent: () => undefined,
      getAllThemes: () => ({ names: [], themes: [] }),
      getTheme: () => undefined,
      setTheme: () => ({ success: false }),
      getToolsExpanded: () => false,
      setToolsExpanded: () => {},
    } as unknown as ExtensionUIContext;
  }

  private requestUi<T>(sessionId: string, request: Omit<ExtUiRequest, "id" | "sessionId">): Promise<T> {
    const id = `ext-ui-${++this.uiCounter}`;
    return new Promise<T>((resolve) => {
      this.pendingUi.set(id, { sessionId, resolve: resolve as (value: unknown) => void });
      for (const listener of this.uiListeners) listener(sessionId, { id, sessionId, ...request });
    });
  }

  private renderCustomLines(comp: Pick<CustomOverlayComponent, "render">): string[] {
    try {
      return comp
        .render(EXT_TUI_DEFAULTS.RENDER_WIDTH)
        .map((line) => line.replace(EXT_TUI_DEFAULTS.ANSI_ESCAPE_REGEX, ""));
    } catch {
      return [];
    }
  }

  private pushCustom(sessionId: string, lines: string[] | null): void {
    for (const listener of this.customListeners) listener(sessionId, lines);
  }

  private runCustomOverlay<T>(
    sessionId: string,
    factory: (
      tui: unknown,
      theme: unknown,
      keybindings: unknown,
      done: (result: T) => void,
    ) => Promise<CustomOverlayComponent> | CustomOverlayComponent,
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      void (async () => {
        const tui = {
          getShowHardwareCursor: () => true,
          setShowHardwareCursor: () => {},
          requestRender: () => {},
          terminal: {
            columns: EXT_TUI_DEFAULTS.TERMINAL_COLUMNS,
            rows: EXT_TUI_DEFAULTS.TERMINAL_ROWS,
          },
        };
        const theme = {
          fg: (_color: string, text: string) => text,
          bg: (_color: string, text: string) => text,
        };
        const keybindings = {
          matches: (data: string, action: string): boolean => {
            const keyId = (EXT_KEY_ACTION_MAP[action] ?? action) as KeyId;
            try {
              return matchesKey(data, keyId);
            } catch {
              return data === action || data.toLowerCase() === action.toLowerCase();
            }
          },
          hint: (action: string): string => EXT_KEY_HINT_MAP[action] ?? action,
          navigationHint: () => "↑/↓",
          getKeys: () => [],
        };

        let settled = false;
        const done = (result: T): void => {
          if (settled) return;
          settled = true;
          this.activeCustom = null;
          this.pushCustom(sessionId, null);
          resolve(result);
        };

        try {
          const comp = await factory(tui, theme, keybindings, done);
          this.activeCustom = { sessionId, comp };
          this.pushCustom(sessionId, this.renderCustomLines(comp));
        } catch {
          done(undefined as T);
        }
      })();
    });
  }
}
