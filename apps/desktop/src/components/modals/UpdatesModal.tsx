import type { UpdateStatus } from "@pi-studio/shared";
import type { JSX } from "react";
import { piClient } from "../../api/piStudioClient";
import { IconSparkle } from "../icons/Icons";

export interface UpdatesModalProps {
  updateStatus: UpdateStatus | null;
  updating: boolean;
  selfUpdated: boolean;
  updateOutput: string;
  onRunUpdate: (targets: string[]) => Promise<void>;
  onStatusChange: (status: UpdateStatus) => void;
  onClose: () => void;
}

export function UpdatesModal({
  updateStatus,
  updating,
  selfUpdated,
  updateOutput,
  onRunUpdate,
  onStatusChange,
  onClose,
}: UpdatesModalProps): JSX.Element {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">업데이트</div>
        {updateStatus ? (
          <div className="update-rows">
            <div className="update-row">
              <span className="update-name">pi 자체</span>
              <span className="update-versions">
                {updateStatus.self.current}
                {updateStatus.self.latest ? ` → ${updateStatus.self.latest}` : ""}
                {updateStatus.self.updateAvailable ? <IconSparkle /> : null}
              </span>
              {updateStatus.self.updateAvailable ? (
                <button disabled={updating} onClick={() => void onRunUpdate(["--all"])}>
                  업데이트
                </button>
              ) : (
                <span className="muted">최신</span>
              )}
            </div>
            {updateStatus.packages.map((pkg) => (
              <div key={pkg.source} className="update-row">
                <span className="update-name" title={pkg.source}>
                  {pkg.name} <span className="muted">({pkg.kind})</span>
                </span>
                <span className="update-versions">
                  {pkg.installed ?? "?"}
                  {pkg.latest && pkg.latest !== pkg.installed ? ` → ${pkg.latest}` : ""}
                  {pkg.updateAvailable ? <IconSparkle /> : null}
                </span>
                {pkg.updateAvailable ? (
                  <button disabled={updating} onClick={() => void onRunUpdate([pkg.source])}>
                    업데이트
                  </button>
                ) : (
                  <span className="muted">{pkg.kind === "npm" ? "최신" : "확인 불가"}</span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="muted">확인 중…</div>
        )}
        <div className="muted">
          pi 자체 업데이트는 <code>pi update --all</code>이 전역 pi 설치를 갱신합니다(selfUpdateCommand 자동 설정). exit
          1로 실패하면 터미널에서 <code>pi update --all</code>을 직접 실행하세요.
        </div>
        {selfUpdated ? <div className="restart-note">자체 업데이트 완료 — 앱 재시작 시 내장 SDK도 갱신됩니다.</div> : null}
        <div className="update-actions">
          <button disabled={updating} onClick={() => void onRunUpdate(["--all"])}>
            전체 업데이트
          </button>
          <button disabled={updating} onClick={() => void onRunUpdate(["--models"])}>
            모델 카탈로그
          </button>
          <button className="ghost" onClick={() => void piClient.checkUpdates().then(onStatusChange)}>
            다시 확인
          </button>
        </div>
        {updateOutput ? <pre className="update-output">{updateOutput}</pre> : null}
        <div className="modal-actions">
          <button onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}
