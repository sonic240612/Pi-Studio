import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { JSX } from "react";
import {
  extractMessageText,
  THINKING_LEVELS,
  type ExtUiRequest,
  type McpServerRow,
  type ModelOption,
  type PiEventEnvelope,
  type ProjectPrefs,
  type ProviderAuthRow,
  type SavedSessionInfo,
  type SessionMeta,
  type SessionStatsInfo,
  type SkillRow,
  type SlashCommandEntry,
  type ThinkingLevelOption,
  type UpdateStatus,
} from "@pi-studio/shared";
import { piClient } from "./api/piStudioClient";
import { ChatGroupList } from "./components/chat/ChatGroupList";
import {
  IconArrowRight,
  IconChevron,
  IconClock,
  IconClose,
  IconCopy,
  IconDown,
  IconFile,
  IconFolder,
  IconGear,
  IconLink,
  IconMcp,
  IconMenu,
  IconMoon,
  IconPencil,
  IconSkill,
  IconSort,
  IconSparkle,
  IconSun,
  IconTermPanel,
  IconTrash,
  IconUpdate,
} from "./components/icons/Icons";
import { McpModal } from "./components/modals/McpModal";
import { SettingsModal } from "./components/modals/SettingsModal";
import { SkillsModal } from "./components/modals/SkillsModal";
import { UpdatesModal } from "./components/modals/UpdatesModal";
import { ModelPicker, ThinkingPicker } from "./components/pickers";
import { TermPane } from "./components/terminal/TermPane";
import { SLASH_COMMANDS } from "./constants/slashCommands";
import { STORAGE_KEYS } from "./constants/storageKeys";
import { SESSION_MIME } from "./constants/ui";
import type { AttachmentChip, Msg, SavedSortMode, TermTabState } from "./types/chat";
import { historyToMsgs } from "./utils/history";
import { nextId } from "./utils/id";
import { keyDataFromEvent } from "./utils/keyEncoding";
import { isImageFile, readAsDataUrl } from "./utils/text";
import { relTime } from "./utils/time";

export default function App() {
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [saved, setSaved] = useState<SavedSessionInfo[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Optimistic selection set synchronously on row click, so the highlight
  // lands before the (slow) session open completes.
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  // True while a session switch is in flight: show the skeleton instead of
  // the Pi Studio empty state during the blank-chat window.
  const [switching, setSwitching] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [slashIdx, setSlashIdx] = useState(0);
  const [dynamicCommands, setDynamicCommands] = useState<SlashCommandEntry[]>([]);
  const [argMatches, setArgMatches] = useState<Array<{ name: string; description: string }>>([]);
  const [extCustomLines, setExtCustomLines] = useState<string[] | null>(null);
  const extCustomRef = useRef<string[] | null>(null);
  extCustomRef.current = extCustomLines;
  // In-GUI extension dialogs (select/confirm/input/editor) replacing native Windows dialogs.
  const [extUi, setExtUi] = useState<ExtUiRequest | null>(null);
  const [extUiValue, setExtUiValue] = useState("");
  const extUiRef = useRef<ExtUiRequest | null>(null);
  extUiRef.current = extUi;
  const answerExtUi = (value: string | boolean | null): void => {
    const request = extUiRef.current;
    if (!request) return;
    setExtUi(null);
    void piClient.extUiAnswer(request.sessionId, request.id, value);
  };
  // The saved list is the only session list now, so it starts expanded.
  const [showSaved, setShowSaved] = useState(true);
  const [savedSort, setSavedSort] = useState<"recent" | "oldest" | "name">(() => {
    const v = localStorage.getItem(STORAGE_KEYS.SAVED_SORT);
    return v === "oldest" || v === "name" ? v : "recent";
  });
  const [savedGrouped, setSavedGrouped] = useState<boolean>(() => localStorage.getItem(STORAGE_KEYS.SAVED_GROUPED) !== "0");
  const [savedMenuOpen, setSavedMenuOpen] = useState(false);
  const changeSavedSort = (value: "recent" | "oldest" | "name"): void => {
    setSavedSort(value);
    localStorage.setItem(STORAGE_KEYS.SAVED_SORT, value);
  };
  const [showPinned, setShowPinned] = useState(true);
  const [pinnedSort, setPinnedSort] = useState<"recent" | "oldest" | "name">(() => {
    const v = localStorage.getItem(STORAGE_KEYS.PINNED_SORT);
    return v === "oldest" || v === "name" ? v : "recent";
  });
  const [pinnedMenuOpen, setPinnedMenuOpen] = useState(false);
  const changePinnedSort = (value: "recent" | "oldest" | "name"): void => {
    setPinnedSort(value);
    localStorage.setItem(STORAGE_KEYS.PINNED_SORT, value);
  };
  const changeSavedGrouped = (value: boolean): void => {
    setSavedGrouped(value);
    localStorage.setItem(STORAGE_KEYS.SAVED_GROUPED, value ? "1" : "0");
  };
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  // Per-project (cwd-keyed) display name / pin, persisted in ~/.pi-studio/config.json.
  const [projectPrefs, setProjectPrefs] = useState<Record<string, ProjectPrefs>>({});
  const [projectMenuCwd, setProjectMenuCwd] = useState<string | null>(null);
  // Fixed anchor for the project menu: opens above the ⋮ button when there
  // is not enough room below (bottom projects), so it never clips against
  // the session-list scrollport or hides behind a modal.
  const [projectMenuPos, setProjectMenuPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const [renamingCwd, setRenamingCwd] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renamingSessionPath, setRenamingSessionPath] = useState<string | null>(null);
  const [sessionRenameDraft, setSessionRenameDraft] = useState("");
  const updateProjectPref = (cwd: string, patch: Partial<ProjectPrefs>): void => {
    const next: Record<string, ProjectPrefs> = { ...projectPrefs, [cwd]: { ...projectPrefs[cwd], ...patch } };
    setProjectPrefs(next);
    void piClient.setConfig({ projectPrefs: next }).catch(() => undefined);
  };
  const removeProjectPref = (cwd: string): void => {
    if (!(cwd in projectPrefs)) return;
    const next = { ...projectPrefs };
    delete next[cwd];
    setProjectPrefs(next);
    void piClient.setConfig({ projectPrefs: next }).catch(() => undefined);
  };
  const [hoverInfo, setHoverInfo] = useState<{
    title: string;
    folder: string;
    meta?: string;
    x: number;
    y: number;
  } | null>(null);
  const tooltipTimer = useRef<number | null>(null);
  const scheduleTooltip = (payload: { title: string; folder: string; meta?: string; x: number; y: number }): void => {
    if (tooltipTimer.current !== null) window.clearTimeout(tooltipTimer.current);
    tooltipTimer.current = window.setTimeout(() => setHoverInfo(payload), 700);
  };
  const cancelTooltip = (): void => {
    if (tooltipTimer.current !== null) window.clearTimeout(tooltipTimer.current);
    tooltipTimer.current = null;
    setHoverInfo(null);
  };
  const [stats, setStats] = useState<SessionStatsInfo | null>(null);
  const [compacting, setCompacting] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentChip[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [showUpdates, setShowUpdates] = useState(false);
  const [updateOutput, setUpdateOutput] = useState<string>("");
  const [updating, setUpdating] = useState(false);
  const [selfUpdated, setSelfUpdated] = useState(false);
  const [showSkills, setShowSkills] = useState(false);
  const [skillRows, setSkillRows] = useState<SkillRow[]>([]);
  const [skillProfile, setSkillProfile] = useState<string[] | null>(null);
  const [skillSpec, setSkillSpec] = useState("");
  const [skillError, setSkillError] = useState<string | null>(null);
  const [showMcp, setShowMcp] = useState(false);
  const [mcpRows, setMcpRows] = useState<McpServerRow[]>([]);
  const [mcpOutput, setMcpOutput] = useState("");
  const [mcpForm, setMcpForm] = useState({ name: "", command: "npx", args: "-y @modelcontextprotocol/server-filesystem .", url: "", exposure: "direct" });
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [trust, setTrust] = useState<{ required: boolean; trusted: boolean } | null>(null);
  const [showTerm, setShowTerm] = useState(false);
  const [termWidth, setTermWidth] = useState(480);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  // Grow with content but never shrink below one line and never past the cap,
  // so the wrapped placeholder cannot make the box bounce vertically.
  const autoGrowComposer = (): void => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "34px";
    el.style.height = `${Math.min(120, Math.max(34, el.scrollHeight))}px`;
  };
  // re-measure after renders so clearing the input shrinks the box back
  useEffect(() => {
    autoGrowComposer();
  }, [input]);
  const termDragRef = useRef(false);
  useEffect(() => {
    const move = (e: MouseEvent): void => {
      if (!termDragRef.current) return;
      // clamp: never wider than half the window (640px cap), never narrower than 320px
      setTermWidth(Math.min(640, Math.max(320, window.innerWidth - e.clientX)));
    };
    const up = (): void => {
      termDragRef.current = false;
      document.body.classList.remove("term-resizing");
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, []);
  const [termTabs, setTermTabs] = useState<TermTabState[]>([]);
  const [activeTermId, setActiveTermId] = useState<string | null>(null);
  const [providerRows, setProviderRows] = useState<ProviderAuthRow[]>([]);
  const [apiKeyProvider, setApiKeyProvider] = useState<string | null>(null);
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [theme, setTheme] = useState<string>("light");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  // Follow the stream only while the user stays near the bottom; free scrolling otherwise.
  const stickBottomRef = useRef(true);
  // While the scroll-to-bottom button's smooth scroll is running, ignore
  // intermediate onScroll events so they don't cancel the follow.
  const scrollingToBottomRef = useRef(false);
  const busyRef = useRef(false);
  // Ctrl+T / Ctrl+O user overrides for thinking/tool block expansion (null = default behavior).
  const [thinkingOverride, setThinkingOverride] = useState<boolean | null>(null);
  const [toolsOverride, setToolsOverride] = useState<boolean | null>(null);
  // Manual expand/collapse state for per-turn "Worked for …" groups.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [queued, setQueued] = useState<{ steering: string[]; followUp: string[] }>({ steering: [], followUp: [] });
  const [queueCollapsed, setQueueCollapsed] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState<{
    defaultProvider: string;
    defaultModel: string;
    defaultThinkingLevel: string;
    hideThinkingBlock: boolean;
    enableSkillCommands: boolean;
    steeringMode: string;
    followUpMode: string;
    defaultProjectTrust: string;
  }>({ defaultProvider: "", defaultModel: "", defaultThinkingLevel: "medium", hideThinkingBlock: false, enableSkillCommands: true, steeringMode: "all", followUpMode: "all", defaultProjectTrust: "ask" });
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    void piClient
      .checkUpdates()
      .then(setUpdateStatus)
      .catch(() => setUpdateStatus(null));
    void piClient
      .getConfig()
      .then((config) => {
        const t = typeof config.theme === "string" ? config.theme : "light";
        setTheme(t);
        document.body.dataset.theme = t;
        const prefs = config.projectPrefs;
        if (prefs && typeof prefs === "object" && !Array.isArray(prefs)) {
          setProjectPrefs(prefs as Record<string, ProjectPrefs>);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const meta = sessions.find((s) => s.sessionId === activeId);
    if (!meta) {
      setTrust(null);
      return;
    }
    void piClient.trustCheck(meta.cwd).then(setTrust).catch(() => setTrust(null));
  }, [activeId, sessions]);

  const runUpdate = async (targets: string[]): Promise<void> => {
    setUpdating(true);
    setUpdateOutput((prev) => `${prev}\n$ pi ${targets.join(" ")}\n`);
    const result = await piClient.runUpdate(targets);
    setUpdateOutput((prev) => `${prev}${result.output}\n[exit ${result.code}]\n`);
    setUpdating(false);
    if (targets.includes("--all") || targets.length === 0 || targets[0] === "self") setSelfUpdated(true);
    if (result.code === 0 && /Updated pi from/.test(result.output)) {
      // pi itself changed on disk; the running process still holds the old
      // SDK, so the update badge would linger until relaunch. Restart now.
      setNotice("pi 업데이트 완료 — 새 버전으로 다시 시작합니다.");
      window.setTimeout(() => void piClient.restartApp(), 900);
      return;
    }
    // Package updates land on disk; idle open sessions reload them in place.
    const selfOnly = targets.length === 1 && targets[0] === "self";
    if (!selfOnly && result.code === 0) {
      const reload = await piClient.reloadSessions().catch(() => null);
      if (reload) {
        setNotice(
          `업데이트를 연 세션 ${reload.reloaded}트에 적용했습니다.${
            reload.busy.length > 0 ? ` 사용 중인 세션 ${reload.busy.length}트는 재시작/리로드 시 적용됩니다.` : ""
          }`,
        );
      }
    }
    setUpdateStatus(await piClient.checkUpdates().catch(() => null));
  };

  const openSkills = async (): Promise<void> => {
    setShowSkills(true);
    setSkillError(null);
    setSkillRows(await piClient.skillsList().catch(() => []));
    setSkillProfile(activeId ? await piClient.skillsProfile(activeId).catch(() => null) : null);
  };

  const installSkill = async (kind: "local" | "git" | "npm"): Promise<void> => {
    let spec = skillSpec.trim();
    if (kind === "local" && !spec) {
      spec = (await piClient.pickDir()) ?? "";
      if (!spec) return;
    }
    if (!spec) return;
    setSkillError(null);
    const result = await piClient.skillsInstall(kind, spec);
    if (!result.ok) setSkillError(result.error ?? "설치 실패");
    setSkillSpec("");
    setSkillRows(await piClient.skillsList().catch(() => []));
  };

  const toggleSkill = async (name: string, enabled: boolean): Promise<void> => {
    if (!activeId) return;
    setSkillError(null);
    const result = await piClient.skillsToggle(activeId, name, enabled);
    if (!result.ok) setSkillError(result.error ?? "토글 실패");
    setSkillProfile(await piClient.skillsProfile(activeId));
  };

  const removeSkill = async (name: string): Promise<void> => {
    if (!window.confirm(`스킬 ${name} 삭제할까요?`)) return;
    await piClient.skillsRemove(name);
    setSkillRows(await piClient.skillsList().catch(() => []));
  };

  const openMcp = async (): Promise<void> => {
    setShowMcp(true);
    setMcpError(null);
    setMcpRows(await piClient.mcpList().catch(() => []));
  };

  const addMcpServer = async (): Promise<void> => {
    setMcpError(null);
    const spec = mcpForm.command
      ? { command: mcpForm.command, args: mcpForm.args.trim() ? mcpForm.args.trim().split(/\s+/) : undefined, exposure: mcpForm.exposure as "direct" }
      : { url: mcpForm.url, exposure: mcpForm.exposure as "direct" };
    const result = await piClient.mcpAdd(mcpForm.name.trim(), spec);
    if (!result.ok) setMcpError(result.error ?? "추가 실패");
    setMcpRows(await piClient.mcpList().catch(() => []));
  };

  const refreshMcpStatus = async (): Promise<void> => {
    setMcpError(null);
    const result = await piClient.mcpStatus();
    setMcpOutput(result.output);
  };

  const forkSession = async (sessionId: string): Promise<void> => {
    const result = await piClient.forkSession(sessionId);
    if (!result.ok || !result.meta) {
      setError(result.error ?? "fork failed");
      return;
    }
    messageCache.current.delete(result.meta.sessionId);
    await refreshSessions();
    await refreshSaved();
    await openSessionById(result.meta.sessionId);
  };

  const exportSession = async (sessionId: string): Promise<void> => {
    const outputPath = await piClient.saveHtmlDialog();
    if (!outputPath) return;
    const result = await piClient.exportSession(sessionId, outputPath);
    if (!result.ok) setError(result.error ?? "export failed");
    else setError(null);
  };

  const toggleTheme = async (): Promise<void> => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.body.dataset.theme = next;
    await piClient.setConfig({ theme: next });
  };


  const updateCount =
    (updateStatus?.self.updateAvailable ? 1 : 0) + (updateStatus?.packages.filter((p) => p.updateAvailable).length ?? 0);

  const openSettingsModal = (): void => {
    setShowSettings(true);
    setSettingsSaved(false);
    void piClient.authProviders().then(setProviderRows).catch(() => setProviderRows([]));
    void piClient.settingsGet().then((s) =>
      setSettingsForm({
        defaultProvider: s.defaultProvider ?? "",
        defaultModel: s.defaultModel ?? "",
        defaultThinkingLevel: s.defaultThinkingLevel ?? "medium",
        hideThinkingBlock: Boolean(s.hideThinkingBlock),
        enableSkillCommands: s.enableSkillCommands !== false,
        steeringMode: s.steeringMode ?? "all",
        followUpMode: s.followUpMode ?? "all",
        defaultProjectTrust: s.defaultProjectTrust ?? "ask",
      }),
    );
  };

  const runSlash = async (raw: string): Promise<void> => {
    const [cmd, ...rest] = raw.slice(1).split(/\s+/);
    const arg = rest.join(" ").trim();
    switch (cmd) {
      case "settings":
        openSettingsModal();
        break;
      case "model": {
        if (!arg) {
          setNotice("사용법: /model <provider/model>");
          break;
        }
        const changed = await changeModel(arg);
        setNotice(changed ? `모델 변경: ${arg}` : `모델 변경 실패: ${arg}`);
        break;
      }
      case "thinking": {
        if (!(THINKING_LEVELS as string[]).includes(arg)) {
          setNotice(`사용법: /thinking <${THINKING_LEVELS.join("|")}>`);
          break;
        }
        await changeThinking(arg as ThinkingLevelOption);
        setNotice(`Thinking: ${arg}`);
        break;
      }
      case "compact":
        await doCompact();
        break;
      case "name": {
        if (!activeId || !arg) {
          setNotice("사용법: /name <이름>");
          break;
        }
        const result = await piClient.renameSession(activeId, arg);
        if (!result.ok) setError(result.error ?? "rename failed");
        else setNotice(`이름: ${arg}`);
        await refreshSessions();
        break;
      }
      case "export": {
        if (!activeId) break;
        if (arg) {
          const result = await piClient.exportSession(activeId, arg);
          if (!result.ok) setError(result.error ?? "export failed");
          else setNotice(`내보내기: ${arg}`);
        } else {
          await exportSession(activeId);
        }
        break;
      }
      case "new":
        await newSession();
        break;
      case "fork":
        if (activeId) await forkSession(activeId);
        break;
      case "clone":
        if (activeId) {
          await forkSession(activeId);
          setNotice("현재 위치에서 세션 복제됨");
        }
        break;
      case "session": {
        const meta = sessions.find((s) => s.sessionId === activeId);
        if (!meta) {
          setNotice("세션 없음");
          break;
        }
        setNotice(
          `세션: ${meta.name ?? meta.cwd} · 모델: ${meta.modelName ?? meta.modelId ?? "?"} · thinking: ${meta.thinking ?? "?"} · 메시지: ${meta.messageCount} · 컨텍스트: ${contextPercent !== null ? `${contextPercent.toFixed(1)}%` : "?"}`,
        );
        break;
      }
      case "copy": {
        const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
        const text = (lastAssistant?.segments ?? [])
          .filter((s) => s.type === "text")
          .map((s) => s.text)
          .join("\n");
        if (text) {
          await navigator.clipboard.writeText(text);
          setNotice("마지막 답변을 복사했습니다.");
        } else {
          setNotice("복사할 답변이 없습니다.");
        }
        break;
      }
      case "resume":
        setShowSaved(true);
        setNotice("저장된 세션 목록을 펼쳤습니다.");
        break;
      case "reload": {
        const reload = await piClient.reloadSessions();
        setSkillRows(await piClient.skillsList().catch(() => []));
        setMcpRows(await piClient.mcpList().catch(() => []));
        await refreshSlashCommands();
        setNotice(
          `스킬/MCP/확장 명령어를 새로고침했습니다. 세션 ${reload.reloaded}트를 리로드했습니다.${
            reload.busy.length > 0 ? ` (사용 중 ${reload.busy.length}트 제외)` : ""
          }`,
        );
        break;
      }
      case "trust": {
        if (activeMeta) {
          await piClient.trustSet(activeMeta.cwd, true);
          setTrust({ required: true, trusted: true });
          setNotice(`프로젝트 신뢰 저장됨: ${activeMeta.cwd}`);
        }
        break;
      }
      case "hotkeys":
        setNotice("Ctrl+N 새 세션 · Esc 중단 · Enter 전송 · / 명령어");
        break;
      case "changelog":
        setShowUpdates(true);
        break;
      default: {
        // Not a GUI builtin: hand the raw text to the session so the SDK
        // expands prompt templates / skill commands and runs extension commands.
        if (!activeId) {
          setNotice("세션이 필요합니다.");
          break;
        }
        updateActiveCache((prev) => [...prev, { id: nextId("user"), role: "user", text: raw }]);
        const result = await piClient.prompt(activeId, raw);
        if (!result.ok) setError(result.error ?? `명령어 실행 실패: /${cmd}`);
        break;
      }
    }
  };

  const activeIdRef = useRef<string | null>(null);
  const messageCache = useRef<Map<string, Msg[]>>(new Map());
  const assistantIdRef = useRef<string | null>(null);
  // Last provider/model failure seen in a run; surfaced when auto-retries give up.
  const pendingModelErrorRef = useRef<string | null>(null);
  const deltaBuffer = useRef<{ text: string; thinking: string }>({ text: "", thinking: "" });
  const flushScheduled = useRef(false);
  // Turn timing for the "Worked for …" label.
  const turnStartRef = useRef<number | null>(null);
  const pendingHeadRef = useRef(false);
  const headIdRef = useRef<string | null>(null);
  // Maps sessionId → (toolcall contentIndex → tool call id) so streaming args reach the right pill.
  const toolCallIds = useRef<Map<string, Map<number, string>>>(new Map());
  const histories = useRef<Map<string, { items: string[]; idx: number }>>(new Map());
  const listRef = useRef<HTMLDivElement>(null);

  activeIdRef.current = activeId;

  const refreshSessions = useCallback(async () => {
    setSessions(await piClient.getSessions());
  }, []);

  const refreshSaved = useCallback(async () => {
    try {
      setSaved(await piClient.listSavedSessions());
    } catch (err) {
      console.error(err);
    }
  }, []);

  const refreshStats = useCallback(async (sessionId: string | null) => {
    if (!sessionId) {
      setStats(null);
      return;
    }
    setStats(await piClient.getStats(sessionId));
  }, []);

  const loadMessages = useCallback(async (sessionId: string) => {
    const cached = messageCache.current.get(sessionId);
    if (cached) {
      setMessages(cached);
      return;
    }
    const raw = await piClient.getMessages(sessionId);
    const msgs = historyToMsgs(raw);
    messageCache.current.set(sessionId, msgs);
    setMessages(msgs);
  }, []);

  useEffect(() => {
    void piClient.listModels().then(setModels).catch(() => setModels([]));
    void refreshSaved();

    const updateCache = (sessionId: string, updater: (prev: Msg[]) => Msg[]): void => {
      setMessages((prev) => {
        const next = updater(prev);
        messageCache.current.set(sessionId, next);
        return next;
      });
    };

    // Batch streaming deltas: one setState per ~60ms instead of one per token.
    const flushDeltas = (sessionId: string): void => {
      const buf = deltaBuffer.current;
      const text = buf.text;
      const thinking = buf.thinking;
      buf.text = "";
      buf.thinking = "";
      if (!text && !thinking) return;
      const id = assistantIdRef.current;
      if (!id) return;
      updateCache(sessionId, (prev) =>
        prev.map((msg) => {
          if (msg.id !== id || !msg.segments) return msg;
          let segments = msg.segments;
          if (thinking) {
            const last = segments[segments.length - 1];
            segments =
              last && last.type === "thinking"
                ? [...segments.slice(0, -1), { type: "thinking" as const, text: last.text + thinking }]
                : [...segments, { type: "thinking" as const, text: thinking }];
          }
          if (text) {
            const last = segments[segments.length - 1];
            segments =
              last && last.type === "text"
                ? [...segments.slice(0, -1), { type: "text" as const, text: last.text + text }]
                : [...segments, { type: "text" as const, text }];
          }
          return { ...msg, segments };
        }),
      );
    };
    const scheduleDeltaFlush = (sessionId: string): void => {
      if (flushScheduled.current) return;
      flushScheduled.current = true;
      setTimeout(() => {
        flushScheduled.current = false;
        flushDeltas(sessionId);
      }, 60);
    };

    const unsubscribe = piClient.onEvent((envelope: PiEventEnvelope) => {
      const { sessionId, event } = envelope;
      const isActive = sessionId === activeIdRef.current;

      if (event.type === "agent_start" || event.type === "agent_settled") {
        void refreshSessions();
        if (event.type === "agent_settled") {
          flushDeltas(sessionId);
          assistantIdRef.current = null;
          if (pendingModelErrorRef.current) {
            setError(`모델 오류: ${pendingModelErrorRef.current} (자동 재시도 소진)`);
            pendingModelErrorRef.current = null;
          }
          void refreshStats(sessionId === activeIdRef.current ? sessionId : activeIdRef.current);
        }
      }

      if (!isActive) return;
      switch (event.type) {
        case "message_start":
          if (event.message.role === "assistant") {
            const failure = (event.message as { errorMessage?: string }).errorMessage;
            if (failure) pendingModelErrorRef.current = failure;
            const id = nextId("assistant");
            assistantIdRef.current = id;
            updateCache(sessionId, (prev) => {
              const next = [...prev];
              const head = pendingHeadRef.current
                ? { id: nextId("turn"), role: "turn-head" as const, durationMs: undefined }
                : null;
              if (head) {
                pendingHeadRef.current = false;
                headIdRef.current = head.id;
              }
              next.push({ id, role: "assistant", segments: [] });
              if (head) next.splice(next.length - 1, 0, head);
              return next;
            });
          } else if (event.message.role === "user") {
            // Covers idle prompts and queued follow-ups/steering delivered into the run.
            updateCache(sessionId, (prev) => [
              ...prev,
              { id: nextId("user"), role: "user" as const, text: extractMessageText(event.message.content) },
            ]);
          }
          break;
        case "message_update": {
          const update = event.assistantMessageEvent;
          if (update.type === "text_delta" && assistantIdRef.current) {
            deltaBuffer.current.text += update.delta;
            scheduleDeltaFlush(sessionId);
          } else if (update.type === "thinking_delta" && assistantIdRef.current) {
            deltaBuffer.current.thinking += update.delta;
            scheduleDeltaFlush(sessionId);
          } else if (update.type === "error") {
            // Provider/model failures mid-run (missing auth, unknown model, …).
            const detail = (update as { errorMessage?: string }).errorMessage ?? "모델 응답 오류";
            setError(`모델 오류: ${detail}`);
          } else if (update.type === "toolcall_start") {
            // Show the tool pill as soon as the model starts calling the tool.
            // pi-ai sends {contentIndex, partial}; id/name live in the partial content block.
            let indexMap = toolCallIds.current.get(sessionId);
            if (!indexMap) {
              indexMap = new Map();
              toolCallIds.current.set(sessionId, indexMap);
            }
            const block = (update.partial?.content?.[update.contentIndex] ?? {}) as { id?: string; name?: string };
            const toolId = block.id ?? `tc-${update.contentIndex}`;
            indexMap.set(update.contentIndex, toolId);
            updateCache(sessionId, (prev) => [
              ...prev,
              { id: `tool-${toolId}`, role: "tool", toolName: block.name ?? "", toolArgs: "", toolStartMs: Date.now() },
            ]);
          } else if (update.type === "toolcall_delta") {
            const toolId = toolCallIds.current.get(sessionId)?.get(update.contentIndex);
            if (!toolId) break;
            updateCache(sessionId, (prev) =>
              prev.map((msg) => (msg.id === `tool-${toolId}` ? { ...msg, toolArgs: (msg.toolArgs ?? "") + update.delta } : msg)),
            );
          } else if (update.type === "toolcall_end") {
            const indexMap = toolCallIds.current.get(sessionId);
            const oldId = indexMap?.get(update.contentIndex);
            const realId = (update.toolCall as { id?: string }).id;
            const name = (update.toolCall as { name?: string }).name;
            if (oldId && realId && oldId !== realId) indexMap?.set(update.contentIndex, realId);
            const targetId = realId ?? oldId;
            if (!targetId) break;
            updateCache(sessionId, (prev) =>
              prev.map((msg) =>
                msg.id === `tool-${oldId ?? targetId}`
                  ? {
                      ...msg,
                      id: `tool-${targetId}`,
                      toolName: msg.toolName || name || "",
                      toolArgs: JSON.stringify((update.toolCall as { arguments?: unknown }).arguments ?? {}, null, 2),
                    }
                  : msg,
              ),
            );
          }
          break;
        }
        case "auto_retry_start": {
          // Server down / provider failure: SDK retries silently, so surface it.
          const attempt = (event as { attempt?: number }).attempt ?? 0;
          const max = (event as { maxAttempts?: number }).maxAttempts ?? 0;
          const delay = (event as { delayMs?: number }).delayMs ?? 0;
          const failure = (event as { errorMessage?: string }).errorMessage ?? "모델 연결 실패";
          setNotice(`모델 연결 실패 — 자동 재시도 ${attempt}/${max} (${Math.round(delay / 1000)}초 후): ${failure}`);
          break;
        }
        case "turn_start":
          turnStartRef.current = Date.now();
          // The collapsible "Worked for …" header is inserted in front of this
          // turn's first assistant message (see message_start), because queued
          // follow-ups fire their own turn_start/turn_end while the previous
          // turn is still settling — inserting at turn_end would place the
          // header before the wrong block.
          pendingHeadRef.current = true;
          break;
        case "turn_end": {
          // Fill in the duration of the header opened at message_start.
          const started = turnStartRef.current;
          const headId = headIdRef.current;
          turnStartRef.current = null;
          headIdRef.current = null;
          if (started !== null && headId !== null) {
            const durationMs = Date.now() - started;
            updateCache(sessionId, (prev) =>
              prev.map((m) => (m.id === headId ? { ...m, durationMs } : m)),
            );
          }
          break;
        }
        case "queue_update": {
          // Queue chips above the composer; bubbles appear only when dispatched.
          if (isActive) setQueued({ steering: [...event.steering], followUp: [...event.followUp] });
          break;
        }
        case "tool_execution_start":
          updateCache(sessionId, (prev) => {
            const existing = prev.some((msg) => msg.id === `tool-${event.toolCallId}`);
            if (existing) {
              // Pill was already shown at toolcall_start; keep it, fill args if empty.
              return prev.map((msg) =>
                msg.id === `tool-${event.toolCallId}`
                  ? { ...msg, toolArgs: msg.toolArgs || JSON.stringify(event.args ?? {}, null, 2) }
                  : msg,
              );
            }
            return [
              ...prev,
              {
                id: `tool-${event.toolCallId}`,
                role: "tool",
                toolName: event.toolName,
                toolArgs: JSON.stringify(event.args ?? {}, null, 2),
                toolStartMs: Date.now(),
              },
            ];
          });
          break;
        case "tool_execution_end": {
          const resultText =
            typeof event.result === "string" ? event.result : JSON.stringify(event.result ?? "", null, 2);
          updateCache(sessionId, (prev) =>
            prev.map((msg) =>
              msg.id === `tool-${event.toolCallId}`
                ? {
                    ...msg,
                    toolResult: resultText,
                    toolError: event.isError,
                    // GUI-measured: pill creation → result covers arg streaming + execution,
                    // while event.durationMs is only the execution slice (often 0.0s).
                    durationMs: msg.toolStartMs !== undefined ? Date.now() - msg.toolStartMs : event.durationMs,
                  }
                : msg,
            ),
          );
          break;
        }
        case "compaction_start":
          setCompacting(true);
          updateCache(sessionId, (prev) => [...prev, { id: nextId("system"), role: "system", text: "컴팩션 진행 중…" }]);
          break;
        case "compaction_end":
          setCompacting(false);
          updateCache(sessionId, (prev) =>
            prev.map((msg) => (msg.role === "system" && msg.text === "컴팩션 진행 중…" ? { ...msg, text: "컴팩션 완료" } : msg)),
          );
          break;
        default:
          break;
      }
    });

    piClient
      .restoreSession()
      .then(async (result) => {
        if (!result.ok || !result.meta) {
          setError(result.error ?? "session create failed");
          return;
        }
        await refreshSessions();
        setActiveId(result.meta.sessionId);
        await loadMessages(result.meta.sessionId);
        await refreshStats(result.meta.sessionId);
      })
      .catch((err: unknown) => setError(String(err)));

    const onKey = (event: KeyboardEvent): void => {
      if (extUiRef.current !== null) {
        // In-GUI ext dialog owns the keyboard while open (Esc cancels).
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          answerExtUi(null);
        }
        return;
      }
      if (extCustomRef.current !== null) {
        event.preventDefault();
        event.stopPropagation();
        void piClient.extCustomKey(activeIdRef.current ?? "", keyDataFromEvent(event));
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        void newSession();
      } else if (event.ctrlKey && event.key === "Enter") {
        // Steer into the running turn (works even when the composer is unfocused).
        const target = event.target as HTMLElement | null;
        if (!target?.closest("textarea")) {
          event.preventDefault();
          void sendRef.current?.(true);
        }
      } else if (event.ctrlKey && event.key.toLowerCase() === "t") {
        // pi default: toggle thinking blocks.
        event.preventDefault();
        setThinkingOverride((prev) => !(prev ?? busyRef.current));
      } else if (event.ctrlKey && event.key.toLowerCase() === "o") {
        // pi default: toggle tool call blocks (default open while running/errored).
        event.preventDefault();
        setToolsOverride((prev) => !(prev ?? busyRef.current));
      } else if (event.key === "Escape") {
        const id = activeIdRef.current;
        if (id) void piClient.abort(id);
      }
    };
    window.addEventListener("keydown", onKey);

    const offActivate = piClient.onActivate((sessionId) => {
      void openSessionById(sessionId);
    });

    const offNotice = piClient.onNotice((_sessionId, message, type) => {
      setNotice(type === "error" ? message : message);
    });

    const offExtCustom = piClient.onExtCustom((_sessionId, lines) => {
      setExtCustomLines(lines);
    });

    const offUiRequest = piClient.onUiRequest((_sessionId, payload) => {
      setExtUi(payload);
      setExtUiValue(payload.kind === "editor" ? payload.placeholder ?? "" : "");
    });

    return () => {
      unsubscribe();
      offActivate();
      offNotice();
      offExtCustom();
      offUiRequest();
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!stickBottomRef.current) return;
    // Heights settle one frame after the message lands (ResizeObserver +
    // rAF batch); scroll on the next frame so scrollHeight is final.
    const raf = requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    });
    return () => cancelAnimationFrame(raf);
  }, [messages]);

  // Glue to the bottom on any content-height change (streaming, expanding a
  // worked group / thinking block) while the user is pinned to the bottom.
  // The messages effect above misses height changes that don't add messages.
  useEffect(() => {
    const el = listRef.current;
    const column = el?.firstElementChild as HTMLElement | null;
    if (!el || !column || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stickBottomRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, []);

  // Group messages into turns: the "turn-head" marker is inserted in front of the
  // answer it produced (between question and answer), so it opens a new group
  // rather than closing the one before it. A user question likewise opens a new
  // group, keeping each answer under its own question even when a queued
  // follow-up is delivered while the previous turn is still rendering.
  const turnGroups = useMemo<Array<{ head: Msg | null; items: Msg[] }>>(() => {
    const groups: Array<{ head: Msg | null; items: Msg[] }> = [];
    let cur: { head: Msg | null; items: Msg[] } = { head: null, items: [] };
    for (const msg of messages) {
      if (msg.role === "turn-head") {
        groups.push(cur);
        cur = { head: msg, items: [] };
        continue;
      }
      if (msg.role === "user" && cur.items.length > 0) {
        groups.push(cur);
        cur = { head: null, items: [] };
      }
      cur.items.push(msg);
    }
    groups.push(cur);
    // Turns without an assistant answer are not interesting on their own: merge them
    // into the next group that has one (durations add up), so a long tool chain
    // shows a single "Worked for …" group above the answer it produced.
    const hasText = (group: { items: Msg[] }): boolean =>
      group.items.some((msg) => msg.role === "assistant" && (msg.segments ?? []).some((s) => s.type === "text"));
    const merged: Array<{ head: Msg | null; items: Msg[] }> = [];
    for (const group of groups) {
      const prev = merged[merged.length - 1];
      if (prev && !hasText(prev)) {
        prev.items = [...prev.items, ...group.items];
        const heads = [prev.head, group.head].filter((h): h is Msg => h !== null);
        const total = heads.reduce((sum, h) => sum + (h.durationMs ?? 0), 0);
        const lastHead = group.head ?? prev.head;
        prev.head = lastHead ? { ...lastHead, durationMs: total } : null;
      } else {
        merged.push({ head: group.head, items: [...group.items] });
      }
    }
    return merged;
  }, [messages]);

  const savedRef = useRef<SavedSessionInfo[]>([]);
  savedRef.current = saved;
  const termTabsRef = useRef<TermTabState[]>([]);
  termTabsRef.current = termTabs;
  const messagesRef = useRef<Msg[]>([]);
  messagesRef.current = messages;

  useEffect(() => {
    if (!piClient.isTestMode) return;
    (window as unknown as Record<string, unknown>).__piGuiTest = {
      pasteImage: (dataUrl: string, name = "pasted.png"): void => {
        const textarea = document.querySelector("textarea");
        if (!textarea) return;
        const comma = dataUrl.indexOf(",");
        const binary = atob(dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const file = new File([bytes], name, { type: "image/png" });
        const dt = new DataTransfer();
        dt.items.add(file);
        textarea.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      },
      typeText: (text: string): void => {
        const textarea = document.querySelector("textarea") as HTMLTextAreaElement | null;
        if (!textarea) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(textarea, text);
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
      },
      send: (): void => {
        (document.querySelector("form.composer-card") as HTMLFormElement | null)?.requestSubmit();
      },
      openUpdates: (): void => {
        setShowUpdates(true);
      },
      expandSaved: (): void => {
        setShowSaved(true);
      },
      collapseFolder: (name: string): void => {
        setCollapsedFolders((prev) => new Set(prev).add(name));
      },
      forceHover: (): void => {
        const rows = document.querySelectorAll(".session-item");
        rows[1]?.classList.add("hovered");
      },
      openSettings: (): void => {
        openSettingsModal();
      },
      termTabs: (): string[] => termTabsRef.current.map((t) => t.id),
      dumpMsgs: (): Array<{ role: string; text: string }> =>
        messagesRef.current.map((m) => ({
          role: m.role,
          text: String(m.text ?? (m.segments?.[0]?.text ?? "")).slice(0, 24),
        })),
      termWrite: (tabId: string, data: string): void => {
        void piClient.termWrite(tabId, data);
      },
      showSavedTooltip: (): void => {
        const first = savedRef.current[0];
        if (first)
          setHoverInfo({
            title: first.name ?? first.firstMessage ?? first.id,
            folder: first.cwd.split(/[\\/]/).filter(Boolean).pop() ?? "",
            meta: `Updated ${new Date(first.modified).toLocaleDateString("ko-KR")}`,
            x: 250,
            y: 320,
          });
      },
      runUpdateTargets: (targets: string[]): void => {
        void runUpdate(targets);
      },
      showError: (message: string): void => {
        setError(message);
      },
    };
  }, []);

  const activeMeta = sessions.find((s) => s.sessionId === activeId);
  const busy = activeMeta?.busy ?? false;

  // On busy -> idle, the thinking section collapses over 0.22s and the
  // total height shrinks; re-glue once it settles so the view lands on
  // this turn's answer instead of a transient mid-chat position.
  // (Declared after `busy`: the deps array is evaluated during render.)
  const prevBusyScrollRef = useRef(false);
  useEffect(() => {
    const wasBusy = prevBusyScrollRef.current;
    prevBusyScrollRef.current = busy;
    if (!wasBusy || busy) return;
    const t = window.setTimeout(() => {
      // Only re-glue if the user was still pinned to the bottom: if they
      // scrolled up to read earlier content during streaming, leave them
      // where they are instead of yanking the view to the new answer.
      if (stickBottomRef.current && listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    }, 280);
    return () => window.clearTimeout(t);
  }, [busy]);
  busyRef.current = busy;

  // External writes to the session file (turns made in the embedded terminal TUI)
  // refresh the GUI view. While the GUI streams itself, the change is remembered
  // and applied as soon as the turn ends, so nothing is missed.
  const reloadExternal = useCallback(async (id: string) => {
    const raw = await piClient.getMessages(id);
    const msgs = historyToMsgs(raw);
    messageCache.current.set(id, msgs);
    setMessages(msgs);
  }, []);
  const pendingExternalRef = useRef(false);
  useEffect(() => {
    if (!activeId) return;
    const off = piClient.onSessionExternal((id: string) => {
      if (id !== activeId) return;
      if (busyRef.current) {
        pendingExternalRef.current = true;
        return;
      }
      void reloadExternal(id).catch(() => {});
    });
    void piClient.watchSession(activeId);
    return off;
  }, [activeId, reloadExternal]);

  // Sync markers (user/turn) are written by the main process from the session
  // event stream; here we only apply TUI writes that arrived while streaming.
  const prevBusyRef = useRef(false);
  useEffect(() => {
    if (busy) {
      prevBusyRef.current = true;
      return;
    }
    if (!prevBusyRef.current) return;
    prevBusyRef.current = false;
    if (!activeId) return;
    if (pendingExternalRef.current) {
      // The TUI wrote while the GUI was streaming: pull those entries into the
      // session context (linearized), then refresh the view.
      pendingExternalRef.current = false;
      void (async () => {
        await piClient.resyncSession(activeId).catch(() => {});
        await reloadExternal(activeId).catch(() => {});
      })();
    }
  }, [busy, activeId, reloadExternal]);

  const openSessionById = useCallback(
    async (sessionId: string) => {
      setActiveId(sessionId);
      assistantIdRef.current = null;
      stickBottomRef.current = true;
      setQueued({ steering: [], followUp: [] });
      await loadMessages(sessionId);
      setSwitching(false);
      await refreshStats(sessionId);
    },
    [loadMessages, refreshStats],
  );

  const createInDir = async (cwd: string): Promise<void> => {
    setSelectedPath(null);
    setMessages([]);
    setSwitching(true);
    const result = await piClient.createSession(cwd);
    if (!result.ok || !result.meta) {
      setError(result.error ?? "session create failed");
      setSwitching(false);
      return;
    }
    messageCache.current.delete(result.meta.sessionId);
    await refreshSessions();
    await refreshSaved();
    await openSessionById(result.meta.sessionId);
  };

  const newSession = async (): Promise<void> => {
    const cwd = await piClient.pickDir();
    if (!cwd) return;
    await createInDir(cwd);
  };

  const openSaved = async (info: SavedSessionInfo): Promise<void> => {
    // Highlight + blank the chat immediately; the open itself can take a while.
    setSelectedPath(info.path);
    setMessages([]);
    setSwitching(true);
    // Already open: just switch to it instead of opening a duplicate.
    const alreadyOpen = sessions.find((s) => s.path === info.path);
    if (alreadyOpen) {
      await openSessionById(alreadyOpen.sessionId);
      return;
    }
    const result = await piClient.openSession(info.path);
    if (!result.ok || !result.meta) {
      setError(result.error ?? "open failed");
      setSelectedPath(null);
      setSwitching(false);
      if (activeId) void loadMessages(activeId);
      return;
    }
    messageCache.current.delete(result.meta.sessionId);
    await refreshSessions();
    await refreshSaved();
    await openSessionById(result.meta.sessionId);
  };

  // Close only the live session (dispose); the saved file stays on disk.
  const closeSession = async (sessionId: string): Promise<void> => {
    cancelTooltip();
    const closing = sessions.find((s) => s.sessionId === sessionId);
    if (closing && selectedPath === closing.path) setSelectedPath(null);
    const result = await piClient.disposeSession(sessionId);
    if (!result.ok) setError(result.error ?? "close failed");
    messageCache.current.delete(sessionId);
    if (activeId === sessionId) {
      setActiveId(null);
      setMessages([]);
    }
    await refreshSessions();
  };

  const deleteSaved = async (info: SavedSessionInfo): Promise<void> => {
    if (!window.confirm("저장된 세션 파일을 삭제할까요?")) return;
    const result = await piClient.deleteSavedSession(info.path);
    if (!result.ok) setError(result.error ?? "delete failed");
    // deleteSavedSession disposes any live session bound to the file too.
    if (activeId && sessions.find((s) => s.sessionId === activeId)?.path === info.path) {
      setActiveId(null);
      setMessages([]);
      messageCache.current.delete(activeId);
    }
    if (selectedPath === info.path) setSelectedPath(null);
    await refreshSaved();
    await refreshSessions();
  };

  // Delete every saved session file of one project, open sessions included:
  // the backend disposes each live session bound to a file before removing
  // it, so the confirm must not promise open sessions are kept.
  const deleteProject = async (cwd: string, infos: SavedSessionInfo[]): Promise<void> => {
    if (infos.length === 0) return;
    if (!window.confirm(`이 프로젝트의 저장된 세션 ${infos.length}개를 모두 삭제할까요? (열려 있는 세션도 함께 삭제됩니다)`)) return;
    const deletedPaths = new Set(infos.map((info) => info.path));
    let failed = 0;
    for (const info of infos) {
      const result = await piClient.deleteSavedSession(info.path);
      if (!result.ok) failed += 1;
    }
    if (failed > 0) setError(`${failed}개 세션 삭제 실패`);
    // Drop the deleted live sessions from the UI as well; without this the
    // sidebar kept showing them until the next refreshSessions().
    for (const session of sessions) {
      if (deletedPaths.has(session.path)) {
        messageCache.current.delete(session.sessionId);
        if (activeId === session.sessionId) {
          setActiveId(null);
          setMessages([]);
        }
        if (selectedPath === session.path) setSelectedPath(null);
      }
    }
    setProjectMenuCwd(null);
    removeProjectPref(cwd);
    await refreshSaved();
    await refreshSessions();
  };

  const getHistory = (sessionId: string | null): { items: string[]; idx: number } => {
    if (!sessionId) return { items: [], idx: -1 };
    let h = histories.current.get(sessionId);
    if (!h) {
      h = { items: [], idx: -1 };
      histories.current.set(sessionId, h);
    }
    return h;
  };

  const moveHistory = (dir: 1 | -1): boolean => {
    const h = getHistory(activeId);
    if (h.items.length === 0) return false;
    if (dir === 1) {
      if (h.idx === -1) {
        if (input.trim() !== "") return false;
        h.idx = 0;
      } else {
        h.idx = Math.min(h.idx + 1, h.items.length - 1);
      }
      setInput(h.items[h.idx]);
      return true;
    }
    if (h.idx === -1) return false;
    h.idx -= 1;
    setInput(h.idx >= 0 ? h.items[h.idx] : "");
    return true;
  };

  const send = async (steer = false): Promise<void> => {
    const text = input.trim();
    if (text.startsWith("/")) {
      if (!text.slice(1).trim()) return;
      setInput("");
      setSlashIdx(0);
      await runSlash(text);
      return;
    }
    if ((!text && attachments.length === 0) || !activeId) return;
    setInput("");
    if (text) {
      const h = getHistory(activeId);
      h.items = [text, ...h.items.filter((x) => x !== text)].slice(0, 100);
      h.idx = -1;
    }
    setError(null);
    const imageAttachments = attachments
      .filter((chip) => chip.kind === "image" && chip.data && chip.mimeType)
      .map((chip) => ({ data: chip.data as string, mimeType: chip.mimeType as string }));
    const filePaths = attachments.filter((chip) => chip.kind === "file" && chip.path).map((chip) => chip.path);
    const sessionRefs = attachments
      .filter((chip) => chip.kind === "session" && chip.path)
      .map((chip) => `- 세션 참조: ${chip.path}${chip.meta ? ` (${chip.meta})` : ""}`);
    let finalText = text;
    if (filePaths.length > 0) {
      finalText = `${finalText}${finalText ? "\n\n" : ""}첨부 파일:\n${filePaths.map((p) => `- ${p}`).join("\n")}`;
    }
    if (sessionRefs.length > 0) {
      finalText = `${finalText}${finalText ? "\n\n" : ""}참조 세션:\n${sessionRefs.join("\n")}`;
    }
    if (steer && busy) setNotice("스티어로 전송: 현재 턴의 도구 실행 후 주입됩니다.");
    setAttachments([]);
    stickBottomRef.current = true;
    // Second marker right after the user entry so the TUI bridge replays the
    // user message in real time (the turn-end marker closes the batch).
    // The user bubble appears when the message starts (message_start event),
    // so queued follow-ups only reach the chat when their turn comes.
    const result = await piClient.prompt(activeId, finalText, imageAttachments);
    if (!result.ok) setError(result.error ?? "prompt failed");
  };

  // send() closes over fresh state; the mount-time keydown listener needs a ref to it.
  const sendRef = useRef<((steer?: boolean) => Promise<void>) | null>(null);
  sendRef.current = send;

  const addImageFile = async (file: File): Promise<void> => {
    const dataUrl = await readAsDataUrl(file);
    const comma = dataUrl.indexOf(",");
    setAttachments((prev) => [
      ...prev,
      {
        id: nextId("att"),
        kind: "image",
        name: file.name || "clipboard.png",
        data: dataUrl.slice(comma + 1),
        mimeType: file.type || "image/png",
        url: dataUrl,
      },
    ]);
  };

  const addSessionRef = (payload: string): void => {
    try {
      const info = JSON.parse(payload) as { path?: string; id?: string; name?: string; meta?: string };
      if (!info.path) return;
      setAttachments((prev) => [
        ...prev,
        {
          id: nextId("att"),
          kind: "session",
          name: info.name ?? info.id ?? info.path.split(/[\\/]/).pop() ?? info.path,
          path: info.path,
          meta: info.meta,
        },
      ]);
    } catch {
      // ignore malformed drag payload
    }
  };

  const openTermTab = (command?: string[], title?: string): void => {
    if (!activeMeta && !command) return;
    const id = `term-${nextId("t")}`;
    setTermTabs((prev) => [
      ...prev,
      {
        id,
        title: title ?? activeMeta?.name ?? activeMeta?.cwd.split(/[\\/]/).pop() ?? "터미널",
        cwd: activeMeta?.cwd ?? ".",
        sessionPath: activeMeta?.path,
        command,
      },
    ]);
    setActiveTermId(id);
    setShowTerm(true);
  };

  const closeTermTab = (tabId: string): void => {
    setTermTabs((prev) => {
      const next = prev.filter((tab) => tab.id !== tabId);
      setActiveTermId((current) => (current === tabId ? (next.length > 0 ? next[next.length - 1].id : null) : current));
      if (next.length === 0) setShowTerm(false);
      return next;
    });
  };

  const addFiles = async (files: File[]): Promise<void> => {
    for (const file of files) {
      if (isImageFile(file.name, file.type)) {
        await addImageFile(file);
      } else {
        const path = (file as File & { path?: string }).path;
        setAttachments((prev) => [...prev, { id: nextId("att"), kind: "file", name: file.name, path }]);
      }
    }
  };

  const pickFiles = async (): Promise<void> => {
    const paths = await piClient.pickFiles();
    for (const filePath of paths) {
      if (isImageFile(filePath, "")) {
        const { data, mimeType } = await piClient.readFileAsBase64(filePath);
        setAttachments((prev) => [
          ...prev,
          { id: nextId("att"), kind: "image", name: filePath.split(/[\\/]/).pop() ?? filePath, data, mimeType, url: `data:${mimeType};base64,${data}` },
        ]);
      } else {
        setAttachments((prev) => [...prev, { id: nextId("att"), kind: "file", name: filePath.split(/[\\/]/).pop() ?? filePath, path: filePath }]);
      }
    }
  };

  const updateActiveCache = (updater: (prev: Msg[]) => Msg[]): void => {
    const id = activeIdRef.current;
    if (!id) return;
    setMessages((prev) => {
      const next = updater(prev);
      messageCache.current.set(id, next);
      return next;
    });
  };

  // Queue row actions: edit (pull into the editor), remove, or run now (abort current work first).
  const queueAction = async (kind: "steer" | "followUp", index: number, action: "edit" | "remove" | "run"): Promise<void> => {
    if (!activeId) return;
    const result = await piClient.queueEdit(activeId, kind, index, action);
    if (!result.ok) {
      setError(result.error ?? "큐 작업에 실패했습니다");
      return;
    }
    if (action === "edit" && result.text !== undefined) {
      setInput(result.text);
      (document.querySelector("textarea") as HTMLTextAreaElement | null)?.focus();
    }
  };

  const doCompact = async (): Promise<void> => {
    if (!activeId || compacting) return;
    setCompacting(true);
    const result = await piClient.compact(activeId);
    setCompacting(false);
    if (!result.ok) setError(result.error ?? "compact failed");
    await refreshStats(activeId);
  };

  const changeModel = async (value: string): Promise<boolean> => {
    if (!activeId || !value) return false;
    const slash = value.indexOf("/");
    const result = await piClient.setModel(activeId, value.slice(0, slash), value.slice(slash + 1));
    if (!result.ok) {
      setError(result.error ?? "model change failed");
      await refreshSessions();
      return false;
    }
    await refreshSessions();
    return true;
  };

  const changeThinking = async (value: ThinkingLevelOption): Promise<void> => {
    if (!activeId) return;
    const result = await piClient.setThinking(activeId, value);
    if (!result.ok) setError(result.error ?? "thinking change failed");
    await refreshSessions();
  };

  const contextPercent = stats?.contextPercent ?? null;

  const refreshSlashCommands = useCallback(async (): Promise<void> => {
    if (!activeId) {
      setDynamicCommands([]);
      return;
    }
    setDynamicCommands(await piClient.slashCommands(activeId).catch(() => []));
  }, [activeId]);

  useEffect(() => {
    void refreshSlashCommands();
  }, [refreshSlashCommands]);

  // GUI builtins take priority; installed packages (prompt templates, extensions, skills) fill the rest.
  const slashCombined = useMemo<Array<{ name: string; description: string; hint?: string; source?: string }>>(() => {
    const taken = new Set(SLASH_COMMANDS.map((c) => c.name));
    return [
      ...SLASH_COMMANDS,
      ...dynamicCommands
        .filter((c) => !taken.has(c.name))
        .map((c) => ({ name: c.name, description: c.description, hint: c.hint, source: c.source })),
    ];
  }, [dynamicCommands]);

  // Parse "/cmd" (command mode) or "/cmd arg..." (argument mode) for CLI-style completion.
  const slashParse = useMemo(() => {
    if (!input.startsWith("/")) return null;
    const space = input.indexOf(" ");
    if (space === -1) return { cmd: input.slice(1), arg: null as string | null };
    return { cmd: input.slice(1, space), arg: input.slice(space + 1) };
  }, [input]);

  const slashMatches = useMemo(() => {
    if (!slashParse) return [];
    if (slashParse.arg === null) {
      return slashCombined.filter((c) => c.name.startsWith(slashParse.cmd.toLowerCase()));
    }
    // Argument mode: suggest values for known commands, like the CLI.
    const cmdEntry = slashCombined.find((c) => c.name === slashParse.cmd);
    if (!cmdEntry) return [];
    const prefix = slashParse.arg.toLowerCase();
    if (cmdEntry.name === "model") {
      return models
        .filter((m) => `${m.providerId}/${m.modelId}`.toLowerCase().includes(prefix))
        .slice(0, 50)
        .map((m) => ({ name: `${m.providerId}/${m.modelId}`, description: m.name }));
    }
    if (cmdEntry.name === "thinking") {
      return THINKING_LEVELS.filter((l) => l.startsWith(prefix)).map((l) => ({ name: l, description: "Thinking 강도" }));
    }
    return argMatches;
  }, [slashParse, slashCombined, models, argMatches]);

  // Extension-declared argument completions (generic: any installed extension).
  useEffect(() => {
    if (!slashParse || slashParse.arg === null || !activeId) {
      setArgMatches([]);
      return;
    }
    const cmd = slashParse.cmd;
    if (cmd === "model" || cmd === "thinking") {
      setArgMatches([]);
      return;
    }
    const entry = slashCombined.find((c) => c.name === cmd);
    if (!entry || entry.source === undefined) {
      setArgMatches([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void piClient
        .slashArgCompletions(activeId, cmd, slashParse.arg ?? "")
        .then(setArgMatches)
        .catch(() => setArgMatches([]));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [slashParse, activeId, slashCombined]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 8000);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const displayName = (cwd: string): string =>
    projectPrefs[cwd]?.name ?? cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;

  const savedGroups = useMemo(() => {
    const byRecent = (a: SavedSessionInfo, b: SavedSessionInfo): number =>
      new Date(b.modified).getTime() - new Date(a.modified).getTime();
    const sortItems = (list: SavedSessionInfo[]): SavedSessionInfo[] => {
      const copy = [...list];
      if (savedSort === "name") {
        copy.sort((a, b) =>
          (a.name || a.firstMessage || a.id).localeCompare(b.name || b.firstMessage || b.id, undefined, { sensitivity: "base" }),
        );
      } else if (savedSort === "oldest") {
        copy.sort((a, b) => -byRecent(a, b));
      } else {
        copy.sort(byRecent);
      }
      return copy;
    };
    // Group by the full cwd so same-named folders in different parents stay apart;
    // the display title comes from projectPrefs.name ?? folder leaf.
    const groups = new Map<string, SavedSessionInfo[]>();
    for (const info of saved) {
      const key = info.cwd || "(기타)";
      const list = groups.get(key) ?? [];
      list.push(info);
      groups.set(key, list);
    }
    const entries = [...groups.entries()].map(([cwd, infos]) => ({ cwd, infos: sortItems(infos) }));
    if (savedSort === "name") {
      entries.sort((a, b) => displayName(a.cwd).localeCompare(displayName(b.cwd), undefined, { sensitivity: "base" }));
    } else {
      const edge = (g: (typeof entries)[number]): number =>
        savedSort === "oldest"
          ? Math.min(...g.infos.map((i) => new Date(i.modified).getTime()))
          : Math.max(...g.infos.map((i) => new Date(i.modified).getTime()));
      entries.sort((a, b) => (savedSort === "oldest" ? edge(a) - edge(b) : edge(b) - edge(a)));
    }
    // Pinned projects float to the top, keeping the sort order within each tier.
    entries.sort((a, b) => Number(Boolean(projectPrefs[b.cwd]?.pinned)) - Number(Boolean(projectPrefs[a.cwd]?.pinned)));
    return { entries, flat: sortItems(saved) };
  }, [saved, savedSort, projectPrefs]);

  const renderSavedRow = (info: SavedSessionInfo, folder?: string): JSX.Element => {
    const selected = (selectedPath ?? activeMeta?.path) === info.path;
    const openMeta = sessions.find((m) => m.path === info.path);
    const renaming = renamingSessionPath === info.path;
    const commitSessionRename = async (): Promise<void> => {
      if (renamingSessionPath !== info.path) return;
      const name = sessionRenameDraft.trim();
      setRenamingSessionPath(null);
      if (name === (info.name ?? "")) return;
      const result = await piClient.renameSavedSession(info.path, name);
      if (!result.ok) {
        setError(result.error ?? "rename failed");
        return;
      }
      await refreshSaved();
      await refreshSessions();
    };
    return (
    <div
      key={info.path}
      className={`session-item saved session-row ${selected ? "selected" : ""}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(
          SESSION_MIME,
          JSON.stringify({ path: info.path, id: info.id, name: info.name ?? info.firstMessage ?? info.id, meta: `${info.messageCount}개 메시지` }),
        );
        event.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => void openSaved(info)}
      onMouseEnter={(e) =>
        scheduleTooltip({
          title: info.name ?? info.firstMessage ?? info.id,
          folder: folder ?? info.cwd,
          meta: `Updated ${new Date(info.modified).toLocaleDateString("ko-KR")}, ${new Date(info.modified).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })}`,
          x: e.clientX,
          y: e.clientY,
        })
      }
      onMouseLeave={cancelTooltip}
    >
      {openMeta ? <span className="dot open" title="열려 있음" /> : null}
      {renaming ? (
        <input
          className="session-rename-input"
          autoFocus
          value={sessionRenameDraft}
          placeholder={info.firstMessage ?? info.id}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setSessionRenameDraft(e.target.value)}
          onBlur={() => void commitSessionRename()}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitSessionRename();
            if (e.key === "Escape") setRenamingSessionPath(null);
          }}
        />
      ) : (
        <span className="session-name">{info.name ?? info.firstMessage ?? info.id}</span>
      )}
      <span className="session-time">{relTime(info.modified)}</span>
      <span className="session-actions">
        {!renaming ? (
          <button
            title="세션 이름 변경"
            onClick={(e) => {
              e.stopPropagation();
              setSessionRenameDraft(info.name ?? "");
              setRenamingSessionPath(info.path);
            }}
          >
            <IconPencil />
          </button>
        ) : null}
        {openMeta ? (
          <button title="세션 닫기 (파일 유지)" onClick={(e) => { e.stopPropagation(); void closeSession(openMeta.sessionId); }}>
            <IconClose />
          </button>
        ) : null}
        <button title="파일 삭제" onClick={(e) => { e.stopPropagation(); void deleteSaved(info); }}>
          <IconTrash />
        </button>
      </span>
    </div>
    );
  };

  const renderProjectGroup = ({ cwd, infos }: { cwd: string; infos: SavedSessionInfo[] }): JSX.Element => {
    const collapsed = collapsedFolders.has(cwd);
    const pinned = Boolean(projectPrefs[cwd]?.pinned);
    const renaming = renamingCwd === cwd;
    const commitRename = (): void => {
      if (renamingCwd !== cwd) return;
      updateProjectPref(cwd, { name: renameDraft.trim() || undefined });
      setRenamingCwd(null);
    };
    return (
      <div key={cwd} className="project-wrap">
        <div className="project-header-wrap">
        <div
          className="section-label folder-group"
          title={cwd}
          onClick={() => {
            if (renaming) return;
            setProjectMenuCwd(null);
            setCollapsedFolders((prev) => {
              const next = new Set(prev);
              if (next.has(cwd)) next.delete(cwd);
              else next.add(cwd);
              return next;
            });
          }}
        >
          <span className="folder-icon"><IconFolder open={!collapsed} /></span>
          {renaming ? (
            <input
              className="project-rename-input"
              autoFocus
              value={renameDraft}
              placeholder={cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") setRenamingCwd(null);
              }}
            />
          ) : (
            <span className="project-title">{displayName(cwd)}</span>
          )}
          <span className="project-header-actions">
            <button
              type="button"
              className="project-action-btn"
              title="프로젝트 설정"
              onClick={(e) => {
                e.stopPropagation();
                const next = projectMenuCwd === cwd ? null : cwd;
                setProjectMenuCwd(next);
                if (next) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const MENU_HEIGHT = 240;
                  setProjectMenuPos(
                    rect.bottom + MENU_HEIGHT > window.innerHeight - 8
                      ? { bottom: window.innerHeight - rect.top + 6, left: rect.left }
                      : { top: rect.bottom + 6, left: rect.left },
                  );
                } else {
                  setProjectMenuPos(null);
                }
              }}
            >
              ⋮
            </button>
            <button
              type="button"
              className="project-action-btn"
              title="이 프로젝트에서 새 세션"
              onClick={(e) => {
                e.stopPropagation();
                void createInDir(cwd);
              }}
            >
              +
            </button>
          </span>
        </div>
        {projectMenuCwd === cwd
          ? createPortal(
              <>
                <span className="menu-backdrop" onClick={() => setProjectMenuCwd(null)} />
                <span
                  className="picker-panel saved-menu project-menu"
                  // Explicit top/bottom (not just one): an undefined side falls
                  // back to .picker-panel/.saved-menu `top: calc(100% + …)`,
                  // which for position:fixed is viewport-height + 6 — with a
                  // flipped `bottom` that collapses the menu to height 0, so
                  // the bottom-most project's menu never appeared.
                  style={{ position: "fixed", top: projectMenuPos?.top ?? "auto", bottom: projectMenuPos?.bottom ?? "auto", left: projectMenuPos?.left ?? 220, right: "auto", zIndex: 100 }}
                >
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setProjectMenuCwd(null);
                  setRenameDraft(projectPrefs[cwd]?.name ?? "");
                  setRenamingCwd(cwd);
                }}
              >
                프로젝트 이름 설정
              </button>
              <button
                type="button"
                className={`menu-item ${pinned ? "selected" : ""}`}
                onClick={() => updateProjectPref(cwd, { pinned: !pinned })}
              >
                {pinned ? "고정 해제" : "맨 위로 고정"}
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setProjectMenuCwd(null);
                  void piClient.openInExplorer(cwd).then((result) => {
                    if (!result.ok) setError(result.error ?? "폴더를 열 수 없습니다");
                  });
                }}
              >
                파일 탐색기에서 열기
              </button>
                  <span className="menu-divider" />
                  <button
                    type="button"
                    className="menu-item project-delete"
                    onClick={() => void deleteProject(cwd, infos)}
                  >
                    프로젝트 삭제…
                  </button>
                </span>
              </>,
              document.body,
            )
          : null}
        </div>
        {collapsed ? null : infos.map((info) => renderSavedRow(info, cwd))}
      </div>
    );
  };

  const pinnedEntriesAll = savedGroups.entries.filter((entry) => Boolean(projectPrefs[entry.cwd]?.pinned));
  const unpinnedEntriesAll = savedGroups.entries.filter((entry) => !Boolean(projectPrefs[entry.cwd]?.pinned));
  const flatUnpinned = savedGroups.flat.filter((info) => !Boolean(projectPrefs[info.cwd]?.pinned));
  const sortPinnedEntries = (entries: typeof savedGroups.entries): typeof savedGroups.entries => {
    const copy = [...entries];
    if (pinnedSort === "name") {
      copy.sort((a, b) => displayName(a.cwd).localeCompare(displayName(b.cwd), undefined, { sensitivity: "base" }));
    } else {
      const edge = (g: (typeof entries)[number]): number =>
        pinnedSort === "oldest"
          ? Math.min(...g.infos.map((i) => new Date(i.modified).getTime()))
          : Math.max(...g.infos.map((i) => new Date(i.modified).getTime()));
      copy.sort((a, b) => (pinnedSort === "oldest" ? edge(a) - edge(b) : edge(b) - edge(a)));
    }
    return copy;
  };

  const providerOptions = useMemo(
    () => [...new Set(models.map((model) => model.providerId))].sort(),
    [models],
  );
  const modelOptionsForProvider = settingsForm.defaultProvider
    ? models.filter((model) => model.providerId === settingsForm.defaultProvider).map((model) => model.modelId)
    : models.map((model) => `${model.providerId}/${model.modelId}`);

  return (
    <div className="app">
      <aside className={`sidebar ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="sidebar-brand">
          <span className="brand-mark">Pi Studio</span>
          <button className="icon-btn" title="사이드바 접기" onClick={() => setSidebarCollapsed(true)}>
            <IconMenu />
          </button>
        </div>
        <button
          className="new-chat"
          title="새 세션 (폴더 선택)"
          onClick={() => void newSession()}
        >
          + 새 세션
        </button>
        <div className="session-list">
          {pinnedEntriesAll.length > 0 ? (
            <>
              <div className="section-label saved-toggle saved-header">
                <span className="saved-toggle-label" onClick={() => setShowPinned((v) => !v)}>
                  고정된 프로젝트
                  <span className={`saved-toggle-arrow ${showPinned ? "open" : ""}`} aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </span>
                </span>
                <span className="saved-view-wrap">
                  <button
                    type="button"
                    className="icon-btn saved-view-btn"
                    title="정렬"
                    onClick={() => setPinnedMenuOpen((v) => !v)}
                  >
                    <IconSort />
                  </button>
                  {pinnedMenuOpen ? (
                    <>
                      <span className="menu-backdrop" onClick={() => setPinnedMenuOpen(false)} />
                      <span className="picker-panel saved-menu">
                        <span className="menu-title">정렬</span>
                        {(
                          [
                            ["recent", "최근 사용순"],
                            ["oldest", "오래된 순"],
                            ["name", "이름순"],
                          ] as Array<[typeof pinnedSort, string]>
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            className={`menu-item ${pinnedSort === key ? "selected" : ""}`}
                            onClick={() => changePinnedSort(key)}
                          >
                            {label}
                          </button>
                        ))}
                      </span>
                    </>
                  ) : null}
                </span>
              </div>
              {showPinned ? sortPinnedEntries(pinnedEntriesAll, pinnedSort).map(renderProjectGroup) : null}
            </>
          ) : null}
          <div className="section-label saved-toggle saved-header">
            <span className="saved-toggle-label" onClick={() => setShowSaved((v) => !v)}>
              프로젝트
              <span className={`saved-toggle-arrow ${showSaved ? "open" : ""}`} aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </span>
            </span>
            <span className="saved-view-wrap">
              <button
                type="button"
                className="icon-btn saved-view-btn"
                title="정렬/보기"
                onClick={() => setSavedMenuOpen((v) => !v)}
              >
                <IconSort />
              </button>
              {savedMenuOpen ? (
                <>
                  <span className="menu-backdrop" onClick={() => setSavedMenuOpen(false)} />
                  <span className="picker-panel saved-menu">
                    <span className="menu-title">정렬</span>
                    {(
                      [
                        ["recent", "최근 사용순"],
                        ["oldest", "오래된 순"],
                        ["name", "이름순"],
                      ] as Array<[typeof savedSort, string]>
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`menu-item ${savedSort === key ? "selected" : ""}`}
                        onClick={() => changeSavedSort(key)}
                      >
                        {label}
                      </button>
                    ))}
                    <span className="menu-divider" />
                    <button type="button" className="menu-item" onClick={() => changeSavedGrouped(!savedGrouped)}>
                      그룹: {savedGrouped ? "폴더별" : "플랫 목록"}
                    </button>
                  </span>
                </>
              ) : null}
            </span>
          </div>
          {showSaved ? (savedGrouped ? unpinnedEntriesAll.map(renderProjectGroup) : flatUnpinned.map((info) => renderSavedRow(info))) : null}
        </div>
        <nav className="sidebar-nav">
          <button onClick={() => setShowUpdates(true)}>
            <IconUpdate /> 업데이트 {updateCount > 0 ? <span className="nav-badge">{updateCount}</span> : null}
          </button>
          <button onClick={() => void openSkills()}>
            <IconSkill /> 스킬
          </button>
          <button onClick={() => void openMcp()}>
            <IconMcp /> MCP
          </button>
          <button onClick={() => openSettingsModal()}>
            <IconGear /> 설정
          </button>
        </nav>
      </aside>

      <div
        className="main"
        onDragOver={(event) => {
          event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          const sessionPayload = event.dataTransfer.getData(SESSION_MIME);
          if (sessionPayload) {
            addSessionRef(sessionPayload);
            return;
          }
          void addFiles([...event.dataTransfer.files]);
        }}
      >
        <header className="topbar">
          {sidebarCollapsed ? (
            <button className="icon-btn" title="사이드바 펼치기" onClick={() => setSidebarCollapsed(false)}>
              <IconMenu />
            </button>
          ) : null}
          <span className="session-title" title={activeMeta?.cwd}>{activeMeta?.name ? `${activeMeta.name} · ${activeMeta.cwd}` : activeMeta?.cwd ?? ""}</span>
          <span className="topbar-controls">
            <ModelPicker
              models={models}
              value={activeMeta ? `${activeMeta.providerId}/${activeMeta.modelId}` : ""}
              disabled={!activeId}
              onChange={(value) => void changeModel(value)}
            />
            <ThinkingPicker
              value={(activeMeta?.thinking as ThinkingLevelOption) ?? "medium"}
              disabled={!activeId}
              onChange={(value) => void changeThinking(value)}
            />
            <button className="pill-btn" onClick={() => void doCompact()} disabled={!activeId || compacting || busy}>
              {compacting ? "압축 중…" : "컨텍스트 압축"}
            </button>
            <button className="pill-btn theme-btn" onClick={() => void toggleTheme()} title="테마 전환">
              {theme === "dark" ? <IconSun /> : <IconMoon />}
            </button>
          </span>
          <span className="status-line">
            {busy ? "실행 중… (Esc로 중단)" : activeId ? "연결됨" : "세션 없음"}
          </span>
          <button
            className="icon-btn term-toggle"
            title={showTerm ? "터미널 패널 접기" : "터미널 패널 펼치기"}
            onClick={() => setShowTerm(!showTerm)}
          >
            <IconTermPanel open={showTerm} />
          </button>
        </header>
        <div className="main-body">
        <div className="main-left">
        {extCustomLines !== null ? (
          <div className="ext-custom-backdrop">
            <div className="ext-custom-modal">
              <pre className="ext-custom-lines">{extCustomLines.join("\n")}</pre>
              <div className="ext-custom-hint">↑/↓ 이동 · Enter 선택 · Esc 취소</div>
            </div>
          </div>
        ) : null}
        {extUi !== null ? (
          <div className="modal-backdrop">
            <div className="modal ext-ui-modal">
              <div className="modal-title">{extUi.title}</div>
              {extUi.kind === "confirm" && extUi.message ? <div className="ext-ui-message">{extUi.message}</div> : null}
              {extUi.kind === "select" ? (
                <div className="ext-ui-options">
                  {(extUi.options ?? []).map((option) => (
                    <button key={option} type="button" onClick={() => answerExtUi(option)}>
                      {option}
                    </button>
                  ))}
                </div>
              ) : null}
              {extUi.kind === "input" || extUi.kind === "editor" ? (
                <textarea
                  autoFocus
                  className="ext-ui-input"
                  rows={extUi.kind === "editor" ? 10 : 2}
                  placeholder={extUi.placeholder ?? ""}
                  value={extUiValue}
                  onChange={(event) => setExtUiValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (extUi.kind === "input" || event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      event.stopPropagation();
                      answerExtUi(extUiValue);
                    }
                  }}
                />
              ) : null}
              <div className="modal-actions">
                <button type="button" onClick={() => answerExtUi(null)}>
                  취소
                </button>
                {extUi.kind === "editor" ? (
                  <button type="button" onClick={() => answerExtUi(extUiValue)}>
                    확인
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        {error || notice ? (
          <div className={`error-toast ${error ? "toast-error" : "toast-info"}`} role="alert">
            <span className="error-toast-msg">{error ?? notice}</span>
            <button
              type="button"
              className="error-toast-close"
              title="닫기"
              onClick={() => {
                setError(null);
                setNotice(null);
              }}
            >
              <IconClose />
            </button>
          </div>
        ) : null}
        {trust?.required && !trust.trusted ? (
          <div className="trust-banner">
            <span>이 프로젝트({activeMeta?.cwd})는 권한 허용이 필요합니다 — 프로젝트 로컬 확장/스킬/MCP가 로드됩니다.</span>
            <button
              onClick={() => {
                if (activeMeta) {
                  void piClient.trustSet(activeMeta.cwd, true);
                  setTrust({ required: true, trusted: true });
                }
              }}
            >
              신뢰
            </button>
          </div>
        ) : null}
        <div className="chat-scroll" ref={listRef} onScroll={(e) => {
          const el = e.currentTarget;
          const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
          // Any real upward scroll disengages the glue. The old busy/400px
          // band kept re-pinning the view on every content-height change,
          // so small (trackpad) scrolls up during streaming never moved.
          // Content growth alone does not change scrollTop while pinned
          // (the glue sets it), so no busy special-case is needed.
          if (!scrollingToBottomRef.current) {
            stickBottomRef.current = distance <= 16;
          } else if (distance <= 0) {
            // Smooth scroll-to-bottom finished early; resume normal tracking.
            scrollingToBottomRef.current = false;
          }
          setShowScrollBottom(distance > 120);
        }}>
          <div className="chat-column">
            {messages.length === 0 && switching ? (
              <div className="skeleton" aria-hidden="true">
                {[
                  ["35%", "90%", "75%", "55%"],
                  ["25%", "60%", "95%", "70%"],
                  ["30%", "80%", "90%", "60%"],
                  ["28%", "85%", "65%", "78%"],
                ].map((widths, cardIndex) => (
                  <div key={cardIndex} className="skeleton-card">
                    <span className="skeleton-lines">
                      {widths.map((width, lineIndex) => (
                        <span key={lineIndex} className="skeleton-line" style={{ width }} />
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="empty-state">
                <div className="brand">Pi Studio</div>
                <p>무엇을 도와드릴까요? 파일을 드래그하거나 + 버튼으로 첨부할 수 있어요.</p>
              </div>
            ) : null}
            {turnGroups.length > 0 ? (
              <ChatGroupList
                groups={turnGroups}
                scrollRef={listRef}
                thinkingOpen={thinkingOverride ?? busy}
                toolsOpen={toolsOverride}
                busy={busy}
                openGroups={openGroups}
                setOpenGroups={setOpenGroups}
              />
            ) : null}
          </div>
        </div>
        <div className="composer-wrap">
          {queued.followUp.length > 0 || queued.steering.length > 0 ? (
            <div className="queue-panel">
              <div className="queue-head">
                <span className="queue-title">대기열</span>
                <span className="queue-count">{queued.steering.length + queued.followUp.length}</span>
                <span className="queue-hint">현재 실행이 끝난 뒤 순서대로 전송됩니다</span>
                <button
                  type="button"
                  className="queue-collapse"
                  title={queueCollapsed ? "펼치기" : "접기"}
                  onClick={() => setQueueCollapsed((value) => !value)}
                >
                  <IconChevron />
                </button>
              </div>
              {queueCollapsed
                ? null
                : [
                    ...queued.steering.map((text, index) => ({ text, kind: "steer" as const, index })),
                    ...queued.followUp.map((text, index) => ({ text, kind: "followUp" as const, index })),
                  ].map((row) => (
                    <div key={`${row.kind}-${row.index}`} className="queue-row">
                      <span className="queue-text" title={row.text}>
                        {row.text}
                      </span>
                      <span className="queue-actions">
                        <button
                          type="button"
                          title="지금 실행: 현재 작업 중단 후 이 메시지 바로 전송"
                          onClick={() => void queueAction(row.kind, row.index, "run")}
                        >
                          <IconArrowRight />
                        </button>
                        <button type="button" title="입력창으로 내려 수정" onClick={() => void queueAction(row.kind, row.index, "edit")}>
                          <IconPencil />
                        </button>
                        <button type="button" title="대기열에서 제거" onClick={() => void queueAction(row.kind, row.index, "remove")}>
                          <IconTrash />
                        </button>
                      </span>
                    </div>
                  ))}
            </div>
          ) : null}
          {attachments.length > 0 ? (
            <div className="attachments">
              {attachments.map((chip) => (
                <span key={chip.id} className="attachment-chip">
                  {chip.kind === "image" && chip.url ? (
                    <img src={chip.url} alt={chip.name} />
                  ) : chip.kind === "session" ? (
                    <IconLink />
                  ) : (
                    <IconFile />
                  )}
                  <span>{chip.name}</span>
                  <button type="button" onClick={() => setAttachments((prev) => prev.filter((c) => c.id !== chip.id))}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          {showScrollBottom ? (
            <div className="scroll-bottom-row">
              <button
                type="button"
                title="맨 아래로"
                onClick={() => {
                  stickBottomRef.current = true;
                  scrollingToBottomRef.current = true;
                  const el = listRef.current;
                  if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
                  window.setTimeout(() => {
                    scrollingToBottomRef.current = false;
                    const el = listRef.current;
                    // Long smooth scrolls outlast the timer; only hide
                    // the button once the bottom is actually reached.
                    if (el && el.scrollHeight - el.scrollTop - el.clientHeight <= 120) {
                      setShowScrollBottom(false);
                    }
                  }, 700);
                }}
              >
                <IconDown />
              </button>
            </div>
          ) : null}
          {slashMatches.length > 0 ? (
            <div className="slash-menu">
              {slashMatches.map((cmd, index) => (
                <button
                  key={cmd.name}
                  type="button"
                  className={`slash-item ${index === slashIdx ? "active" : ""}`}
                  onMouseEnter={() => setSlashIdx(index)}
                  onClick={() => {
                    setInput(slashParse && slashParse.arg !== null ? `/${slashParse.cmd} ${cmd.name}` : `/${cmd.name} `);
                    setSlashIdx(0);
                  }}
                >
                  <span className="slash-name">{slashParse && slashParse.arg !== null ? cmd.name : `/${cmd.name}`}</span>
                  {cmd.source ? <span className="slash-source">{cmd.source}</span> : null}
                  {cmd.hint ? <span className="slash-hint">{cmd.hint}</span> : null}
                  <span className="slash-desc">{cmd.description}</span>
                </button>
              ))}
            </div>
          ) : null}
          <form
            className="composer-card"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <button type="button" className="attach-btn" title="파일 첨부" onClick={() => void pickFiles()}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
            <div className="composer-input">
            <textarea
              ref={composerRef}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                autoGrowComposer();
              }}
              onPaste={(event) => {
                const items = [...event.clipboardData.items];
                for (const item of items) {
                  if (item.type.startsWith("image/")) {
                    const file = item.getAsFile();
                    if (file) void addImageFile(file);
                  }
                }
              }}
              onKeyDown={(event) => {
                if (slashMatches.length === 0) {
                  if (event.key === "ArrowUp") {
                    if (moveHistory(1)) {
                      event.preventDefault();
                      return;
                    }
                  } else if (event.key === "ArrowDown") {
                    if (getHistory(activeId).idx !== -1 && moveHistory(-1)) {
                      event.preventDefault();
                      return;
                    }
                  }
                }
                if (slashMatches.length > 0) {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSlashIdx((i) => (i + 1) % slashMatches.length);
                    return;
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSlashIdx((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                    return;
                  }
                  if (event.key === "Tab" || event.key === "Enter") {
                    event.preventDefault();
                    const pick = slashMatches[Math.min(slashIdx, slashMatches.length - 1)];
                    setInput(slashParse && slashParse.arg !== null ? `/${slashParse.cmd} ${pick.name}` : `/${pick.name} `);
                    setSlashIdx(0);
                    return;
                  }
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  // Ctrl+Enter steers into the running turn; plain Enter queues follow-up.
                  void send(event.ctrlKey);
                }
              }}
              rows={1}
              disabled={!activeId}
            />
            {input === "" ? (
              <span className="composer-placeholder">
                {activeId ? "Pi에게 메시지 보내기… ( / 로 명령어)" : "세션을 먼저 열어주세요"}
              </span>
            ) : null}
            </div>
            <button type="submit" className="send-btn" disabled={!activeId} title="전송 (Enter)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {busy ? (
              <button type="button" className="send-btn abort" title="중단 (Esc)" onClick={() => activeId && void piClient.abort(activeId)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
              </button>
            ) : null}
          </form>
          <div className="context-line" title={stats ? `컨텍스트 ${stats.contextTokens ?? "?"} / ${stats.contextWindow ?? "?"} 토큰` : ""}>
            <span>
              {contextPercent !== null && stats?.contextWindow
                ? `컨텍스트 ${contextPercent.toFixed(1)}% / ${Math.round(stats.contextWindow / 1000)}k`
                : "컨텍스트 —"}
            </span>
            <span className="context-track">
              <span className="context-fill" style={{ width: `${Math.min(100, contextPercent ?? 0)}%` }} />
            </span>
          </div>
        </div>
        </div>
        <div
          className="term-resizer"
          title="드래그해서 너비 조절"
          onMouseDown={(event) => {
            // Suppress the native text selection that would otherwise start
            // on mousedown and drag across the chat while resizing.
            event.preventDefault();
            termDragRef.current = true;
            document.body.classList.add("term-resizing");
          }}
        />
        <div
          className={`term-panel ${showTerm ? "" : "collapsed"}`}
          style={{ width: termWidth, marginRight: showTerm ? 0 : -termWidth }}
        >
          <div className="term-tabs">
            <button className="icon-btn term-add" title="새 터미널 탭" onClick={() => openTermTab()}>
              +
            </button>
              {termTabs.map((tab) => (
                <span
                  key={tab.id}
                  className={`term-tab ${activeTermId === tab.id ? "active" : ""}`}
                  onClick={() => setActiveTermId(tab.id)}
                >
                  {tab.title}
                  <button type="button" title="닫기" onClick={(event) => { event.stopPropagation(); closeTermTab(tab.id); }}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          {termTabs.map((tab) => (activeTermId === tab.id ? <TermPane key={tab.id} tab={tab} /> : null))}
        </div>
        </div>
      </div>

      {showUpdates ? (
        <UpdatesModal
          updateStatus={updateStatus}
          updating={updating}
          selfUpdated={selfUpdated}
          updateOutput={updateOutput}
          onRunUpdate={runUpdate}
          onStatusChange={setUpdateStatus}
          onClose={() => setShowUpdates(false)}
        />
      ) : null}

      {showSkills ? (
        <SkillsModal
          activeId={activeId}
          skillSpec={skillSpec}
          skillError={skillError}
          skillProfile={skillProfile}
          skillRows={skillRows}
          onSpecChange={setSkillSpec}
          onInstall={installSkill}
          onToggle={toggleSkill}
          onRemove={removeSkill}
          onClose={() => setShowSkills(false)}
        />
      ) : null}

      {showMcp ? (
        <McpModal
          mcpForm={mcpForm}
          mcpError={mcpError}
          mcpRows={mcpRows}
          mcpOutput={mcpOutput}
          onFormChange={setMcpForm}
          onAddServer={addMcpServer}
          onRefreshStatus={refreshMcpStatus}
          onReloadList={openMcp}
          onOutputChange={setMcpOutput}
          onClose={() => setShowMcp(false)}
        />
      ) : null}

      {showSettings ? (
        <SettingsModal
          settingsForm={settingsForm}
          setSettingsForm={setSettingsForm}
          models={models}
          providerOptions={providerOptions}
          modelOptionsForProvider={modelOptionsForProvider}
          providerRows={providerRows}
          setProviderRows={setProviderRows}
          apiKeyProvider={apiKeyProvider}
          setApiKeyProvider={setApiKeyProvider}
          apiKeyValue={apiKeyValue}
          setApiKeyValue={setApiKeyValue}
          settingsSaved={settingsSaved}
          setSettingsSaved={setSettingsSaved}
          onOpenTermTab={openTermTab}
          onNotice={setNotice}
          onClose={() => setShowSettings(false)}
        />
      ) : null}

      {hoverInfo ? (
        <div
          className="session-tooltip"
          style={{
            left: Math.min(hoverInfo.x + 14, window.innerWidth - 290),
            top: Math.min(hoverInfo.y + 10, window.innerHeight - 110),
          }}
        >
          <div className="tooltip-title">{hoverInfo.title}</div>
          <div className="tooltip-meta">
            <IconFolder open /> {hoverInfo.folder}
          </div>
          {hoverInfo.meta ? (
            <div className="tooltip-meta">
              <IconClock /> {hoverInfo.meta}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
