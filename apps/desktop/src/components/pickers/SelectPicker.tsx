import { useState, type JSX, type ReactNode } from "react";

export interface SelectPickerProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  isSelected: (item: T) => boolean;
  onSelect: (item: T) => void;
  renderTrigger: () => ReactNode;
  renderItem: (item: T) => ReactNode;
  getItemTitle?: (item: T) => string | undefined;
  triggerClassName: string;
  triggerTitle?: string;
  wrapperClassName?: string;
  panelClassName?: string;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  filterItem?: (item: T, needle: string) => boolean;
  maxItems?: number;
  pinSelected?: boolean;
  emptyText?: string;
}

/**
 * Generic dropdown picker component unifying ModelPicker, SearchSelect, and ThinkingPicker.
 */
export function SelectPicker<T>({
  items,
  getKey,
  isSelected,
  onSelect,
  renderTrigger,
  renderItem,
  getItemTitle,
  triggerClassName,
  triggerTitle,
  wrapperClassName = "model-picker",
  panelClassName = "picker-panel",
  disabled = false,
  searchable = false,
  searchPlaceholder = "검색…",
  filterItem,
  maxItems,
  pinSelected = false,
  emptyText = "결과 없음",
}: SelectPickerProps<T>): JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const needle = searchable ? query.trim().toLowerCase() : "";
  const filtered = needle && filterItem ? items.filter((item) => filterItem(item, needle)) : [...items];
  const sliced = maxItems !== undefined ? filtered.slice(0, maxItems) : filtered;
  const current = pinSelected ? items.find(isSelected) : undefined;
  const ordered = current ? [current, ...sliced.filter((item) => item !== current)] : sliced;

  return (
    <span className={wrapperClassName}>
      <button
        type="button"
        className={triggerClassName}
        disabled={disabled}
        title={triggerTitle}
        onClick={() => {
          setOpen((v) => !v);
          if (searchable) setQuery("");
        }}
      >
        {renderTrigger()}
      </button>
      {open ? (
        <span className={panelClassName}>
          {searchable ? (
            <input
              className="picker-search"
              autoFocus
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          ) : null}
          <span className="picker-list">
            {ordered.map((item) => (
              <button
                key={getKey(item)}
                type="button"
                className={`picker-item ${isSelected(item) ? "selected" : ""}`}
                title={getItemTitle?.(item)}
                onClick={() => {
                  onSelect(item);
                  setOpen(false);
                }}
              >
                {renderItem(item)}
              </button>
            ))}
            {searchable && ordered.length === 0 ? <span className="picker-empty">{emptyText}</span> : null}
          </span>
        </span>
      ) : null}
    </span>
  );
}
