import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type JSX,
  type RefObject,
  type SetStateAction,
} from "react";
import { CHAT_VIRTUALIZATION } from "../../constants/ui";
import type { TurnGroup } from "../../types/chat";
import { TurnGroupRow } from "./TurnGroupRow";

const groupKey = (group: TurnGroup, index: number): string => group.head?.id ?? `turn-open-${index}`;

export interface ChatGroupListProps {
  groups: TurnGroup[];
  scrollRef: RefObject<HTMLDivElement | null>;
  thinkingOpen: boolean;
  toolsOpen: boolean | null;
  busy: boolean;
  openGroups: Record<string, boolean>;
  setOpenGroups: Dispatch<SetStateAction<Record<string, boolean>>>;
}

/**
 * Virtualized chat turn-group list with per-key height caching and hysteresis
 * so long sessions remain responsive while streaming or scrolling.
 */
export function ChatGroupList({
  groups,
  scrollRef,
  thinkingOpen,
  toolsOpen,
  busy,
  openGroups,
  setOpenGroups,
}: ChatGroupListProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [windowState, setWindowState] = useState({ top: 0, bottom: 0, scrollTop: 0, clientHeight: 0 });
  const rafRef = useRef(0);

  const measure = useCallback((): void => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      setWindowState({
        top: el.scrollTop,
        bottom: el.scrollTop + el.clientHeight,
        scrollTop: el.scrollTop,
        clientHeight: el.clientHeight,
      });
    });
  }, [scrollRef]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
  }, [measure, scrollRef]);

  const heightsRef = useRef<Record<string, number>>({});
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [mounted, setMounted] = useState({ start: 0, end: 0 });
  const rowObserverRef = useRef<ResizeObserver | null>(null);
  const observedRowsRef = useRef(new Set<HTMLElement>());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!rowObserverRef.current) {
      let raf = 0;
      rowObserverRef.current = new ResizeObserver((entries) => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          let changed = false;
          for (const entry of entries) {
            const key = (entry.target as HTMLElement).dataset.key;
            if (!key) continue;
            const h = (entry.target as HTMLElement).offsetHeight;
            if (!h) continue;
            if (heightsRef.current[key] !== h) {
              heightsRef.current[key] = h;
              changed = true;
            }
          }
          if (changed) setHeights({ ...heightsRef.current });
        });
      });
    }
    const current = new Set([...container.children] as HTMLElement[]);
    for (const node of observedRowsRef.current) {
      if (!current.has(node)) {
        rowObserverRef.current?.unobserve(node);
        observedRowsRef.current.delete(node);
      }
    }
    current.forEach((node) => {
      if (!observedRowsRef.current.has(node)) {
        observedRowsRef.current.add(node);
        rowObserverRef.current?.observe(node);
      }
    });
  });

  useEffect(
    () => () => {
      rowObserverRef.current?.disconnect();
      rowObserverRef.current = null;
      observedRowsRef.current.clear();
    },
    [],
  );

  useLayoutEffect(() => {
    const nodes = containerRef.current?.children ?? [];
    let changed = false;
    [...nodes].forEach((node) => {
      const key = (node as HTMLElement).dataset.key;
      if (!key) return;
      const h = (node as HTMLElement).offsetHeight;
      if (!h) return;
      if (heightsRef.current[key] !== h) {
        heightsRef.current[key] = h;
        changed = true;
      }
    });
    if (changed) setHeights({ ...heightsRef.current });
  }, [groups, mounted, busy]);

  const offsets = useMemo(() => {
    const arr: Array<{ offset: number; height: number }> = [];
    let acc = 0;
    for (let i = 0; i < groups.length; i++) {
      const h = heights[groupKey(groups[i], i)] ?? CHAT_VIRTUALIZATION.FALLBACK_ROW_HEIGHT_PX;
      arr.push({ offset: acc, height: h });
      acc += h;
    }
    return { arr, totalHeight: acc };
  }, [groups, heights]);

  useEffect(() => {
    if (offsets.arr.length === 0) return;
    let start = offsets.arr.length;
    let end = -1;
    for (let i = 0; i < offsets.arr.length; i++) {
      const { offset, height } = offsets.arr[i];
      if (
        offset + height > windowState.top - CHAT_VIRTUALIZATION.OVERSCAN_PX &&
        offset < windowState.bottom + CHAT_VIRTUALIZATION.OVERSCAN_PX
      ) {
        if (i < start) start = i;
        end = i;
      }
    }
    if (end < 0) return;
    setMounted((prev) => {
      const nextStart =
        start < prev.start ? start : start > prev.start + CHAT_VIRTUALIZATION.HYSTERESIS_GROUPS ? start : prev.start;
      const nextEnd =
        end > prev.end ? end : end < prev.end - CHAT_VIRTUALIZATION.HYSTERESIS_GROUPS ? end : prev.end;
      return nextStart === prev.start && nextEnd === prev.end
        ? prev
        : { start: Math.max(0, nextStart), end: Math.min(offsets.arr.length - 1, nextEnd) };
    });
  }, [windowState, offsets]);

  const renderEnd = Math.min(mounted.end, groups.length - 1);

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: offsets.totalHeight }}>
      {Array.from({ length: Math.max(0, renderEnd - mounted.start + 1) }, (_, k) => mounted.start + k).map((index) => {
        const group = groups[index];
        if (!group) return null;
        return (
          <div
            key={index}
            data-key={groupKey(group, index)}
            style={{ position: "absolute", top: offsets.arr[index]?.offset ?? 0, left: 0, right: 0 }}
          >
            <TurnGroupRow
              group={group}
              index={index}
              thinkingOpen={thinkingOpen}
              toolsOpen={toolsOpen}
              busy={busy}
              isOpen={openGroups[group.head?.id ?? `turn-open-${index}`] ?? (busy && index === groups.length - 1)}
              setOpenGroups={setOpenGroups}
            />
          </div>
        );
      })}
    </div>
  );
}
