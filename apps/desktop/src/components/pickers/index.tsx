import { THINKING_LEVELS, type ModelOption, type ThinkingLevelOption } from "@pi-studio/shared";
import type { JSX } from "react";
import { PICKER_LIMITS } from "../../constants/ui";
import { IconChevron } from "../icons/Icons";
import { SelectPicker } from "./SelectPicker";

export interface ModelPickerProps {
  models: ModelOption[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

export function ModelPicker({ models, value, disabled, onChange }: ModelPickerProps): JSX.Element {
  const current = models.find((model) => `${model.providerId}/${model.modelId}` === value);
  return (
    <SelectPicker
      items={models}
      getKey={(model) => `${model.providerId}/${model.modelId}`}
      isSelected={(model) => model.name === value}
      onSelect={(model) => onChange(model.name)}
      triggerClassName="pill-btn model-btn"
      triggerTitle={current ? `${current.providerId}/${current.modelId} — 모델 검색/선택` : "모델 선택…"}
      disabled={disabled}
      searchable
      searchPlaceholder="모델 이름 검색…"
      filterItem={(model, needle) => model.name.toLowerCase().includes(needle)}
      maxItems={PICKER_LIMITS.MODEL_MAX_ITEMS}
      pinSelected
      getItemTitle={(model) => `${model.providerId}/${model.modelId}`}
      renderTrigger={() => (current ? current.modelId : "모델 선택…")}
      renderItem={(model) => (
        <>
          <span className="picker-model">{model.modelId}</span>
          <span className="picker-provider">{model.providerId}</span>
        </>
      )}
    />
  );
}

export interface SearchSelectProps {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}

export function SearchSelect({ options, value, onChange, placeholder }: SearchSelectProps): JSX.Element {
  return (
    <SelectPicker
      items={options}
      getKey={(option) => option}
      isSelected={(option) => option === value}
      onSelect={onChange}
      wrapperClassName="model-picker settings-select"
      triggerClassName="pill-btn settings-btn"
      triggerTitle={value || placeholder}
      searchable
      searchPlaceholder="검색…"
      filterItem={(option, needle) => option.toLowerCase().includes(needle)}
      maxItems={PICKER_LIMITS.SEARCH_SELECT_MAX_ITEMS}
      getItemTitle={(option) => option}
      renderTrigger={() => value || placeholder}
      renderItem={(option) => <span className="picker-model">{option}</span>}
    />
  );
}

export interface ThinkingPickerProps {
  value: ThinkingLevelOption;
  disabled: boolean;
  onChange: (value: ThinkingLevelOption) => void;
}

export function ThinkingPicker({ value, disabled, onChange }: ThinkingPickerProps): JSX.Element {
  return (
    <SelectPicker
      items={THINKING_LEVELS}
      getKey={(level) => level}
      isSelected={(level) => level === value}
      onSelect={onChange}
      wrapperClassName="model-picker thinking-picker"
      panelClassName="picker-panel thinking-panel"
      triggerClassName="pill-btn thinking-btn"
      triggerTitle="Thinking 강도"
      disabled={disabled}
      renderTrigger={() => (
        <>
          {value}
          <span className="thinking-chevron">
            <IconChevron />
          </span>
        </>
      )}
      renderItem={(level) => <span className="picker-model">{level}</span>}
    />
  );
}
