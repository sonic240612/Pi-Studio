import { THINKING_LEVELS, type ModelOption, type PiSettings, type ProviderAuthRow } from "@pi-studio/shared";
import type { Dispatch, JSX, SetStateAction } from "react";
import { piClient } from "../../api/piStudioClient";
import { SearchSelect } from "../pickers";

export interface SettingsFormState {
  defaultProvider: string;
  defaultModel: string;
  defaultThinkingLevel: string;
  hideThinkingBlock: boolean;
  enableSkillCommands: boolean;
  steeringMode: string;
  followUpMode: string;
  defaultProjectTrust: string;
}

export interface SettingsModalProps {
  settingsForm: SettingsFormState;
  setSettingsForm: Dispatch<SetStateAction<SettingsFormState>>;
  models: ModelOption[];
  providerOptions: string[];
  modelOptionsForProvider: string[];
  providerRows: ProviderAuthRow[];
  setProviderRows: Dispatch<SetStateAction<ProviderAuthRow[]>>;
  apiKeyProvider: string | null;
  setApiKeyProvider: Dispatch<SetStateAction<string | null>>;
  apiKeyValue: string;
  setApiKeyValue: Dispatch<SetStateAction<string>>;
  settingsSaved: boolean;
  setSettingsSaved: Dispatch<SetStateAction<boolean>>;
  onOpenTermTab: (command: string[], title: string) => void;
  onNotice: (message: string) => void;
  onClose: () => void;
}

export function SettingsModal({
  settingsForm,
  setSettingsForm,
  models,
  providerOptions,
  modelOptionsForProvider,
  providerRows,
  setProviderRows,
  apiKeyProvider,
  setApiKeyProvider,
  apiKeyValue,
  setApiKeyValue,
  settingsSaved,
  setSettingsSaved,
  onOpenTermTab,
  onNotice,
  onClose,
}: SettingsModalProps): JSX.Element {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal fixed" onClick={(e) => e.stopPropagation()}>
        <div className="modal-scroll">
          <div className="modal-title">설정 (pi)</div>
          <div className="settings-form">
            <label>
              기본 프로바이더
              <SearchSelect
                options={providerOptions}
                value={settingsForm.defaultProvider}
                onChange={(v) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    defaultProvider: v,
                    defaultModel:
                      v && !models.some((m) => m.providerId === v && m.modelId === prev.defaultModel)
                        ? ""
                        : prev.defaultModel,
                  }))
                }
                placeholder="프로바이더 선택…"
              />
            </label>
            <label>
              기본 모델
              <SearchSelect
                options={modelOptionsForProvider}
                value={settingsForm.defaultModel}
                onChange={(v) => {
                  if (!settingsForm.defaultProvider && v.includes("/")) {
                    const slash = v.indexOf("/");
                    setSettingsForm({
                      ...settingsForm,
                      defaultProvider: v.slice(0, slash),
                      defaultModel: v.slice(slash + 1),
                    });
                  } else {
                    setSettingsForm({ ...settingsForm, defaultModel: v });
                  }
                }}
                placeholder="모델 선택…"
              />
            </label>
            <label>
              기본 thinking
              <select
                value={settingsForm.defaultThinkingLevel}
                onChange={(e) => setSettingsForm({ ...settingsForm, defaultThinkingLevel: e.target.value })}
              >
                {THINKING_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Steering 모드 (steeringMode)
              <select
                value={settingsForm.steeringMode}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, steeringMode: e.target.value as SettingsFormState["steeringMode"] })
                }
              >
                <option value="all">all — 실행 중 보내는 모든 메시지 반영</option>
                <option value="one-at-a-time">one-at-a-time — 하나씩 반영</option>
              </select>
            </label>
            <label>
              Follow-up 모드 (followUpMode)
              <select
                value={settingsForm.followUpMode}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, followUpMode: e.target.value as SettingsFormState["followUpMode"] })
                }
              >
                <option value="all">all</option>
                <option value="one-at-a-time">one-at-a-time</option>
              </select>
            </label>
            <label>
              프로젝트 신뢰 (defaultProjectTrust)
              <select
                value={settingsForm.defaultProjectTrust}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    defaultProjectTrust: e.target.value as SettingsFormState["defaultProjectTrust"],
                  })
                }
              >
                <option value="ask">ask — 매번 확인</option>
                <option value="always">always — 항상 신뢰</option>
                <option value="never">never — 항상 확인</option>
              </select>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={settingsForm.hideThinkingBlock}
                onChange={(e) => setSettingsForm({ ...settingsForm, hideThinkingBlock: e.target.checked })}
              />{" "}
              thinking 블록 숨기기 (hideThinkingBlock)
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={settingsForm.enableSkillCommands}
                onChange={(e) => setSettingsForm({ ...settingsForm, enableSkillCommands: e.target.checked })}
              />{" "}
              스킬 커맨드 /skill:name (enableSkillCommands)
            </label>
          </div>
          <div className="settings-section">
            <div className="settings-section-title">프로바이더 연결 (pi auth)</div>
            {providerRows.map((provider) => (
              <div key={provider.id} className="provider-row">
                <span className="provider-name" title={provider.id}>
                  {provider.name}
                </span>
                <span className={`provider-status ${provider.connected ? "connected" : ""}`}>
                  {provider.connected ? `연결됨 (${provider.kind ?? ""})` : "미연결"}
                </span>
                <span className="provider-actions">
                  <button
                    type="button"
                    onClick={() => onOpenTermTab(["auth", "login", provider.id], `로그인 ${provider.id}`)}
                  >
                    브라우저 로그인
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setApiKeyProvider(provider.id);
                      setApiKeyValue("");
                    }}
                  >
                    API 키
                  </button>
                  {provider.connected ? (
                    <button
                      type="button"
                      onClick={() =>
                        void piClient.authLogout(provider.id).then(() => piClient.authProviders().then(setProviderRows))
                      }
                    >
                      로그아웃
                    </button>
                  ) : null}
                </span>
              </div>
            ))}
            {apiKeyProvider ? (
              <div className="api-key-row">
                <input
                  type="password"
                  placeholder={`${apiKeyProvider} API 키…`}
                  value={apiKeyValue}
                  onChange={(event) => setApiKeyValue(event.target.value)}
                />
                <button
                  type="button"
                  onClick={() => {
                    void piClient.authSetApiKey(apiKeyProvider, apiKeyValue).then((result) => {
                      onNotice(result.ok ? `${apiKeyProvider} API 키 저장됨` : result.error ?? "API 키 저장 실패");
                      if (result.ok) {
                        setApiKeyProvider(null);
                        void piClient.authProviders().then(setProviderRows);
                      }
                    });
                  }}
                >
                  저장
                </button>
                <button type="button" onClick={() => setApiKeyProvider(null)}>
                  취소
                </button>
              </div>
            ) : null}
          </div>
          {settingsSaved ? <div className="restart-note">저장됨 — 새 세션부터 적용됩니다.</div> : null}
          <div className="modal-actions">
            <button
              onClick={() => {
                const payload: PiSettings = {
                  defaultProvider: settingsForm.defaultProvider,
                  defaultModel: settingsForm.defaultModel,
                  defaultThinkingLevel: settingsForm.defaultThinkingLevel,
                  hideThinkingBlock: settingsForm.hideThinkingBlock,
                  enableSkillCommands: settingsForm.enableSkillCommands,
                  steeringMode: settingsForm.steeringMode as PiSettings["steeringMode"],
                  followUpMode: settingsForm.followUpMode as PiSettings["followUpMode"],
                  defaultProjectTrust: settingsForm.defaultProjectTrust as PiSettings["defaultProjectTrust"],
                };
                void piClient.settingsSet(payload).then(() => setSettingsSaved(true));
              }}
            >
              저장
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
