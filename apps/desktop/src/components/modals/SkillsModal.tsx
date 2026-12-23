import type { SkillRow } from "@pi-studio/shared";
import type { JSX } from "react";

const SKILL_DESC_PREVIEW_MAX = 60;

export interface SkillsModalProps {
  activeId: string | null;
  skillSpec: string;
  skillError: string | null;
  skillProfile: string[] | null;
  skillRows: SkillRow[];
  onSpecChange: (value: string) => void;
  onInstall: (kind: "local" | "git" | "npm") => Promise<void>;
  onToggle: (name: string, enabled: boolean) => Promise<void>;
  onRemove: (name: string) => Promise<void>;
  onClose: () => void;
}

export function SkillsModal({
  activeId,
  skillSpec,
  skillError,
  skillProfile,
  skillRows,
  onSpecChange,
  onInstall,
  onToggle,
  onRemove,
  onClose,
}: SkillsModalProps): JSX.Element {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">스킬 관리 {activeId ? `(세션 ${activeId.slice(0, 8)})` : ""}</div>
        <div className="skill-install">
          <input
            placeholder="로컬 경로 / git URL / npm 패키지명"
            value={skillSpec}
            onChange={(e) => onSpecChange(e.target.value)}
          />
          <button disabled={!activeId} onClick={() => void onInstall("local")}>
            로컬
          </button>
          <button disabled={!activeId} onClick={() => void onInstall("git")}>
            git
          </button>
          <button disabled={!activeId} onClick={() => void onInstall("npm")}>
            npm
          </button>
        </div>
        {skillError ? <div className="restart-note">{skillError}</div> : null}
        <div className="muted">
          {skillProfile === null ? "프로필 없음: 모든 글로벌 스킬 활성화" : `이 세션 활성화: ${skillProfile.length}개`}
        </div>
        <div className="update-rows">
          {skillRows.map((row) => {
            const enabled = skillProfile === null ? true : skillProfile.includes(row.name);
            return (
              <div key={row.dir} className="update-row">
                <label className="update-name">
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={!activeId}
                    onChange={(e) => void onToggle(row.name, e.target.checked)}
                  />{" "}
                  {row.name}
                </label>
                <span className="muted skill-desc" title={row.description}>
                  {row.description.slice(0, SKILL_DESC_PREVIEW_MAX)}
                </span>
                <button onClick={() => void onRemove(row.name)}>삭제</button>
              </div>
            );
          })}
          {skillRows.length === 0 ? <div className="muted">글로벌 스킬 없음 — ~/.pi/agent/skills</div> : null}
        </div>
        <div className="modal-actions">
          <button onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}
