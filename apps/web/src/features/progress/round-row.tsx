import { useMemo } from "react";
import { calendarDay, shiftDay, type RoundSummary } from "@lexiro/contract";
import { AppLink, cn } from "design-kit";
import { useLibrary } from "@/data/queries";
import { TASK_LABELS } from "@/domain/labels";

const pad = (value: number) => String(value).padStart(2, "0");
export const clock = (iso: string) => {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** 今天, 昨天, or the date, with the year only when it is not this one. */
export function dayLabel(iso: string, now = new Date()) {
  const date = new Date(iso);
  const day = calendarDay(date), today = calendarDay(now);
  if (day === today) return "今天";
  if (day === shiftDay(today, -1)) return "昨天";
  const md = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === now.getFullYear() ? md : `${date.getFullYear()}年${md}`;
}

/** The names of a round's sets, as the library has them now. */
export function useSetNames() {
  const library = useLibrary();
  return useMemo(() => new Map((library.data?.sets ?? []).map((set) => [set.id, set.name])), [library.data?.sets]);
}

export function roundTitle(round: RoundSummary, names: Map<string, string>) {
  const known = round.setIds.map((id) => names.get(id)).filter((name): name is string => Boolean(name));
  if (!known.length) return round.tasks.map((task) => TASK_LABELS[task]).join("、");
  return known.length > 2 ? `${known.slice(0, 2).join("、")} 等 ${known.length} 個單字集` : known.join("、");
}

/** One finished round in a list: its sets, when and how much, and its score. */
export function RoundRow({ round, names }: { round: RoundSummary; names: Map<string, string> }) {
  const wrong = round.total - round.correct;
  const score = Math.round((round.correct / round.total) * 100);
  return (
    <li>
      <AppLink className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none transition-colors duration-[var(--motion-control)] hover:bg-surface-raised active:bg-surface-pressed focus-visible:bg-surface-raised" href={`/app/progress/history/${round.id}`}>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{roundTitle(round, names)}</span>
          <span className="block truncate text-[0.8125rem] text-ink-muted">
            <span className="font-latin">{clock(round.endedAt)}</span> · <span className="font-latin">{round.total}</span> 題
            {round.marked.length ? <> · 標星 <span className="font-latin">{round.marked.length}</span></> : null}
          </span>
        </span>
        <span className="grid shrink-0 justify-items-end">
          <span className={cn("font-latin text-lg font-semibold tabular-nums", score === 100 && "text-positive-ink")}>{score}%</span>
          {wrong ? <span className="text-[0.75rem] text-danger-ink">錯 <span className="font-latin">{wrong}</span></span> : null}
        </span>
      </AppLink>
    </li>
  );
}
