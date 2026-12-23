import type { McpServerRow } from "@pi-studio/shared";
import type { JSX } from "react";
import { piClient } from "../../api/piStudioClient";

export interface McpFormState {
  name: string;
  command: string;
  args: string;
  url: string;
  exposure: string;
}

export interface McpModalProps {
  mcpForm: McpFormState;
  mcpError: string | null;
  mcpRows: McpServerRow[];
  mcpOutput: string;
  onFormChange: (next: McpFormState) => void;
  onAddServer: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
  onReloadList: () => Promise<void>;
  onOutputChange: (output: string) => void;
  onClose: () => void;
}

export function McpModal({
  mcpForm,
  mcpError,
  mcpRows,
  mcpOutput,
  onFormChange,
  onAddServer,
  onRefreshStatus,
  onReloadList,
  onOutputChange,
  onClose,
}: McpModalProps): JSX.Element {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">MCP 서버</div>
        <div className="skill-install">
          <input
            placeholder="이름"
            value={mcpForm.name}
            onChange={(e) => onFormChange({ ...mcpForm, name: e.target.value })}
          />
          <input
            placeholder="command"
            value={mcpForm.command}
            onChange={(e) => onFormChange({ ...mcpForm, command: e.target.value })}
          />
          <input
            placeholder="args"
            value={mcpForm.args}
            onChange={(e) => onFormChange({ ...mcpForm, args: e.target.value })}
          />
        </div>
        <div className="skill-install">
          <input
            placeholder="또는 url (http)"
            value={mcpForm.url}
            onChange={(e) => onFormChange({ ...mcpForm, url: e.target.value })}
            style={{ flex: 1 }}
          />
          <select value={mcpForm.exposure} onChange={(e) => onFormChange({ ...mcpForm, exposure: e.target.value })}>
            <option value="direct">direct</option>
            <option value="codemode">codemode</option>
            <option value="deferred">deferred</option>
            <option value="hidden">hidden</option>
          </select>
          <button onClick={() => void onAddServer()}>추가</button>
          <button className="ghost" onClick={() => void onRefreshStatus()}>
            상태 확인
          </button>
        </div>
        {mcpError ? <div className="restart-note">{mcpError}</div> : null}
        <div className="update-rows">
          {mcpRows.map((row) => (
            <div key={row.name} className="update-row">
              <label className="update-name">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => {
                    void piClient.mcpSetEnabled(row.name, e.target.checked).then(() => void onReloadList());
                  }}
                />{" "}
                {row.name} <span className="muted">({row.kind})</span>
              </label>
              <span className="muted skill-desc" title={row.command ?? row.url}>
                {row.command ?? row.url}
              </span>
              {row.kind === "http" ? (
                <button
                  onClick={() => {
                    void piClient.mcpLogin(row.name).then((r) => onOutputChange(r.output));
                  }}
                >
                  로그인
                </button>
              ) : null}
              <button
                onClick={() => {
                  void piClient.mcpRemove(row.name).then(() => void onReloadList());
                }}
              >
                삭제
              </button>
            </div>
          ))}
          {mcpRows.length === 0 ? <div className="muted">서버 없음 — ~/.pi/agent/mcp.json</div> : null}
        </div>
        {mcpOutput ? <pre className="update-output">{mcpOutput}</pre> : null}
        <div className="modal-actions">
          <button onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}
