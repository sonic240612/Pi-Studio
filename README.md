<p align="center">
  <img src="assets/pi-studio-banner.svg" width="900" alt="Pi Studio" />
</p>

<p align="center">
  <a href="README_ko.md">🇰🇷 한국어</a> &nbsp;·&nbsp; <a href="#running">Quick Start</a> &nbsp;·&nbsp; <a href="#features">Features</a> &nbsp;·&nbsp; <a href="#structure">Architecture</a> &nbsp;·&nbsp; <a href="#packaging-windows-nsis-installer">Packaging</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" alt="Electron 45" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Windows-x64-0078D6?logo=windows&logoColor=white" alt="Windows x64" />
  <img src="https://img.shields.io/badge/License-MIT-green" alt="MIT License" />
</p>

<p align="center">
  A desktop GUI layered on top of the <a href="https://github.com/earendil-works/pi-coding-agent">pi</a> agent — concurrent sessions, streaming chat, skills, MCP, and updates.
</p>

---

A desktop GUI layered on top of the pi agent (CLI/TUI). Built with **Electron + React**, it connects to the pi SDK in-process (`createAgentSession`). Like the CLI, it runs multiple sessions concurrently while managing streaming chat, skills, MCP, and updates.

GUI state is stored only in `~/.pi-studio/`. Files managed by pi (sessions/, settings.json, skills, mcp.json) are edited only according to their own rules.

## Running

```bash
npm install          # install the workspace (from the root)
npm run build        # build packages/shared + apps/desktop
npm start            # launch the Electron app
```

On Windows, `pi-studio-test.bat` in the root launches it in one click (builds first, then starts with a model preset).

For development:

```bash
npm run dev          # Vite dev server (HMR)
# run `npm start` in a separate terminal (the dev server is used when VITE_DEV_SERVER_URL is set)
```

The model can be specified with the `PI_GUI_MODEL="provider/model"` environment variable (e.g. `my-provider/my-model`). The default provider/model set in Settings, however, takes precedence over the environment variable.

The initial window size scales with the display: on a 1920×1080 work area it opens at 1500×950, and other resolutions apply the same per-axis ratios (minimum 950×640).

An automated smoke test (SDK round-trip + app screenshot) runs as follows:

```bash
cd apps/desktop
PI_GUI_MODEL=... PI_GUI_AUTOSMOKE=1 PI_GUI_SHOT=../screenshots/out.png npx electron .
```

Relative paths are resolved relative to `apps/desktop` (the app directory). UI regression screenshots (sort menu / toasts / slash menu / settings / streaming, etc.) are captured automatically with `PI_GUI_UIEVID=1` and `PI_GUI_SHOT1..13`. Verification screenshots are kept in the `screenshots/` folder and are not committed to git.

CDP-based live verification scripts are also provided. Launch Electron with a debugging port first, then run:

```bash
cd apps/desktop
npx electron . --remote-debugging-port=9222 &   # in a separate terminal
node scripts/cdp-verify.mjs    # free scrolling / tool-running indicator / Ctrl+T·O / queueing
node scripts/cdp-verify2.mjs   # queue panel: dispatch bubble, chip click to edit
node scripts/cdp-verify3.mjs   # queue row buttons (run now / edit / remove) + send/stop shown together
node scripts/event-probe.mjs   # SDK event-sequence probe (thinking / tool-call ordering)
```

## Packaging (Windows NSIS installer)

```bash
cd apps/desktop
npm run dist         # = build + electron-builder --win nsis --x64
# → release/pi-studio-<version>-setup.exe
```

## Features

### Sessions
- Create sessions (directory picker), switch, list, rename (pencil button on row hover, inline editing), delete, resume, and fork
- **Session restore on restart**: the most recently used session is automatically reopened with its history (a new session is created only on first run)
- Multiple sessions run concurrently, each with real-time streaming. Open sessions are marked with a green dot at the left of the row; hovering shows an X button that closes only the session (file kept), and the trash icon deletes the file
- A saved-session browser: grouped by project (cwd), with a **sort menu** (most recent / oldest / by name, by folder ↔ flat list) and hover previews
- Hovering a project header reveals `+` and `⋮` buttons: `+` opens a new session in that project, and the `⋮` menu offers project rename (inline editing), pin to top, open in Explorer, and delete project (all its saved sessions). Names and pins are stored in `projectPrefs` in `~/.pi-studio/config.json`
- On session switch, the clicked row highlights immediately and the chat shows a skeleton loading screen before messages fill in
- The top bar shows the selected session's name and path together
- Model and thinking-level pickers, manual compaction, and a context gauge (%)

### Chat
- Markdown streaming (code highlighting + copy button), tool cards (live start/result), and thinking blocks
- **Real-time "Thinking..." display**: automatically expands while streaming, batches deltas in 60 ms intervals, and memoizes messages to remove rendering lag
- **Free scrolling**: while streaming, scrolling up shows content freely without being forced to the bottom, with a scroll-to-bottom button to return. Content-height changes (including expansions) also keep the view glued to the bottom while pinned there
- **Worked for groups**: each turn collapses/expands its tools and thinking behind an animated `Worked for Ns` header
- Links in chat always open in the OS default browser (in-app navigation is blocked)
- **Tool-running feedback**: a spinner and "running…" indicator appear while a tool runs, and arguments are expanded so it doesn't look stalled
- **Shortcuts**: Ctrl+T toggles thinking blocks, Ctrl+O toggles tool blocks (pi CLI defaults)
- **Ctrl+Enter steer**: a message typed while a run is active is injected after the current turn's tool calls (steer). Works even when focus is outside the composer
- **Session drag references**: dragging a saved or open session into the chat area adds a 🔗 reference chip; on send, a `참조 세션:` list of paths is appended to the message
- **Terminal tabs**: the panel toggle button (SVG) at the far right of the top bar opens the pi CLI TUI in the right panel; drag the handle between chat and panel to resize. The same session (`pi --session <path>`) is used in both UIs. Add/close tabs with + on the tab bar (node-pty helper process + xterm)
- **Bidirectional real-time sync** (Telegram-bridge style): shared session file + `pi-studio-sync` extension (auto-loaded by pi processes). The GUI writes hidden markers right after sending a user message and when a turn ends; the extension injects the GUI messages in between as `pi.sendMessage` custom messages into the TUI session (labeled `Pi Studio · user/assistant`). TUI turns are picked up by the GUI's session-file watcher and reflected in the chat — bidirectional sync without restarts or resumes
- **Next-message queue**: messages sent while a run is active are queued (follow-up) and automatically sent in order when the current run finishes. While waiting, they stack line-by-line in a "Queue" panel (count / collapse) above the input; bubbles appear in the chat only when dispatched. Each line has buttons: → run now (stop the current work and send immediately), ✎ pull back into the input to edit, 🗑 remove from queue
- **Send/stop buttons shown together**: the send button stays while a run is active, with the stop button alongside it
- Sent questions are saved as **per-session history**, recallable from the input with ↑/↓
- Stop with Esc; shortcuts: Ctrl+N (new session) / Ctrl+T (thinking) / Ctrl+O (tools)
- Hovering a sent message reveals a **copy button**
- Attachments are supported via drag-and-drop, clipboard image paste, file picker, and attachment chips

### Slash commands (`/`)
Typing `/` in the input shows an autocomplete menu, navigable with ↑/↓ and selected with Tab/Enter. **Extension commands from installed packages (pi install), prompt templates, and skill commands (`/skill:name`) are auto-detected per session** and listed. Commands that are not built into the GUI are passed through to the session exactly as in the CLI. Extension notifications/select/confirm/input/editor UI renders as toasts and **in-GUI modals** (option buttons, confirm/cancel, text input) — no native Windows dialogs. `ui.custom` overlay components also render as GUI modals (with ↑/↓/Enter/Esc key forwarding), and the RPC fallback paths for `ui.select`/`ui.input` use the same modals. If an extension declares `getArgumentCompletions`, argument autocomplete is supported too. Built-in commands:

`/settings` `/model <provider/model>` `/thinking <level>` `/compact` `/name <name>` `/export [path]` `/new` `/fork` `/clone` `/session` `/copy` `/resume` `/reload` `/trust` `/hotkeys` `/changelog`

### Skills / MCP / Updates
- Skills: global install (`~/.pi/agent/skills`; local/git/npm), list/delete, and **per-session on/off** (`~/.pi-studio/skill-profiles.json`)
- MCP: add servers (stdio/http, exposure), remove, toggle, login, and status checks, delegated to `pi mcp`
- Updates: checked on startup (pi itself + npm packages), with CHANGELOG/version display and delegation to `pi update`

### Misc
- Dark/light theme (SVG icon toggle), HTML export, and project-trust banners
- Errors and notices are shown as **toasts** with a close button and auto-dismiss
- The settings GUI opens from the settings button on the left or with `/settings`: default provider/model/thinking, steeringMode, followUpMode, defaultProjectTrust, hideThinkingBlock, enableSkillCommands
- **Provider connection (same as pi auth)**: check per-provider connection status in settings, browser login (runs `pi auth login <provider>` in a terminal tab), save API keys (persisted to auth.json), and log out
- Changing the default provider automatically clears a default model that does not belong to the new provider

## Structure

```
pi-studio/
├── packages/shared/          # IPC type contract (PiStudioApi, event envelopes)
├── packages/pi-studio-sync/  # pi extension: GUI↔TUI bidirectional sync bridge
├── screenshots/              # verification screenshots (not tracked in git)
└── apps/desktop/
    ├── electron/
    │   ├── main.ts           # window (display-scaled size, icon) + IPC routing + external-link guards + UIEVID/AUTOSMOKE
    │   ├── preload.ts        # contextBridge + test hooks
    │   └── services/
    │       ├── pi-service.ts      # multi-session AgentSession host, fork/trust, skill profiles, saved-session rename
    │       ├── skill-service.ts   # global skill store + install (local/git/npm)
    │       ├── mcp-service.ts     # mcp.json management + pi mcp CLI delegation
    │       └── update-service.ts  # registry version checks + pi update delegation
    ├── src/App.tsx           # renderer (sidebar / chat / modals / toasts / slash)
    └── scripts/              # smoke / milestone / streaming-timing / event probes / CDP verification
```

See `../PLAN.md` for the detailed plan.

## License

[MIT License](LICENSE)
