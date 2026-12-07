import { useMemo, useState } from "react";
import { calendarDay, PRACTICE_TASKS, shiftDay, streak, type Tally } from "@lexiro/contract";
import { AnimatedNumber, EmptyState, AppLink, Button, ListGroup, Panel, SectionTitle, Tile, cn } from "design-kit";
import { ArrowRight } from "@phosphor-icons/react";
import { useRounds } from "@/data/history";
import { useLearning } from "@/data/learning";
import { FAMILIARITY_LABELS, TASK_LABELS } from "@/domain/labels";
import { Page } from "@/ui/page";
import { RoundRow, useSetNames } from "./round-row";

const WEEKS = 15;
const percent = (tally?: Tally) => (tally?.answered ? Math.round((tally.correct / tally.answered) * 100) : null);

/** The last few rounds, the way into the whole history. */
function RecentRounds() {
  const { rounds } = useRounds();
  const names = useSetNames();
  if (!rounds.length) return null;
  return (
    <ListGroup
      action={<Button asChild size="sm" variant="ghost"><AppLink href="/app/progress/history">全部<ArrowRight weight="bold" /></AppLink></Button>}
      title="練習紀錄"
    >
      {rounds.slice(0, 3).map((round) => <RoundRow key={round.id} names={names} round={round} />)}
    </ListGroup>
  );
}

export default function ProgressPage() {
  const { learning } = useLearning();
  const today = calendarDay(new Date());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const stats = useMemo(() => {
    const days = Object.values(learning.days);
    const total = days.reduce((sum, day) => ({ answered: sum.answered + day.answered, correct: sum.correct + day.correct }), { answered: 0, correct: 0 });
    const levels = [0, 0, 0, 0];
    for (const sense of Object.values(learning.senses)) levels[sense.level] += 1;
    let best = 0, run = 0;
    for (const day of Object.keys(learning.days).sort()) {
      run = learning.days[shiftDay(day, -1)]?.answered ? run + 1 : 1;
      best = Math.max(best, run);
    }
    return { total, levels, best, practised: Object.keys(learning.senses).length };
  }, [learning]);
  // A grid of the last WEEKS weeks, a column per week, Sunday on top.
  const grid = useMemo(() => {
    const start = shiftDay(today, -(WEEKS * 7 - 1) - new Date(`${today}T12:00:00Z`).getUTCDay() + 6);
    return Array.from({ length: WEEKS }, (_, week) => Array.from({ length: 7 }, (_, weekday) => shiftDay(start, week * 7 + weekday)));
  }, [today]);
  const peak = Math.max(learning.goal, ...Object.values(learning.days).map((day) => day.answered));
  if (!stats.total.answered)
    return (
      <Page title="進度">
        <EmptyState action={<Button asChild variant="primary"><AppLink href="/app/practice">開始練習</AppLink></Button>} description="練習過後，這裡會出現你的連續天數、答對率和熟悉度。" title="還沒有練習紀錄" />
      </Page>
    );
  return (
    <Page title="進度">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ["連續天數", streak(learning.days, today), "天"],
          ["最長連續", stats.best, "天"],
          ["總作答", stats.total.answered, "題"],
          ["答對率", percent(stats.total) ?? 0, "%"],
        ].map(([label, value, unit]) => (
          <Tile key={label as string}>
            <p className="text-sm text-ink-muted">{label}</p>
            <p className="font-latin text-3xl font-bold tracking-tight"><AnimatedNumber value={value as number} /><span className="ml-0.5 text-base font-medium text-ink-faint">{unit}</span></p>
          </Tile>
        ))}
      </div>
      <RecentRounds />
      <Panel className="grid gap-3">
        <SectionTitle
          action={
            selectedDay ? (
              <span className="content-in text-[0.8125rem] font-semibold text-accent-ink" key={selectedDay}>
                <span className="font-latin">{selectedDay}</span> · <span className="font-latin">{learning.days[selectedDay]?.answered ?? 0}</span> 題
              </span>
            ) : null
          }
        >
          最近 {WEEKS} 週
        </SectionTitle>
        <div className="flex gap-1 overflow-x-auto pb-1" role="group" aria-label={`最近 ${WEEKS} 週每天的作答量`}>
          {grid.map((week, index) => (
            <div className="grid shrink-0 gap-1" key={index}>
              {week.map((day) => {
                const answered = learning.days[day]?.answered ?? 0;
                const future = day > today;
                const level = future ? -1 : answered === 0 ? 0 : answered >= learning.goal ? 4 : Math.ceil((answered / peak) * 3);
                const selected = day === selectedDay;
                return (
                  <button
                    aria-label={`${day}：${answered} 題`}
                    aria-pressed={selected}
                    className={cn(
                      "size-4 rounded-[4px] outline-none transition-[scale,box-shadow] duration-[var(--motion-control)] md:size-5",
                      !future && "cursor-pointer active:scale-85 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                      level < 0 ? "bg-transparent" : level === 0 ? "bg-surface-raised" : "bg-contrast",
                      day === today && !selected && "ring-2 ring-highlight",
                      selected && "ring-2 ring-ink",
                    )}
                    disabled={future}
                    key={day}
                    onClick={() => setSelectedDay((prev) => (prev === day ? null : day))}
                    style={level > 0 ? { opacity: [0, 0.35, 0.6, 0.8, 1][level] } : undefined}
                    title={`${day}：${answered} 題`}
                    type="button"
                  />
                );
              })}
            </div>
          ))}
        </div>
        <p className="text-[0.8125rem] text-ink-muted">點選格子查看當天作答數，最深代表達成每日目標（{learning.goal} 題）。</p>
      </Panel>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="grid gap-3">
          <SectionTitle>熟悉度</SectionTitle>
          <p className="text-sm text-ink-muted">練習過 <span className="font-latin font-semibold text-ink">{stats.practised}</span> 個字義</p>
          <div className="flex h-3 overflow-hidden rounded-full bg-surface-raised">
            {stats.levels.map((count, level) => count ? <span className="bg-contrast" key={level} style={{ width: `${(count / stats.practised) * 100}%`, opacity: 0.25 + level * 0.25 }} /> : null)}
          </div>
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {stats.levels.map((count, level) => (
              <li className="flex items-center gap-2" key={level}><span className="size-2.5 rounded-full bg-contrast" style={{ opacity: 0.25 + level * 0.25 }} />{FAMILIARITY_LABELS[level]}<span className="ml-auto font-latin text-ink-muted">{count}</span></li>
            ))}
          </ul>
        </Panel>
        <Panel className="grid gap-3">
          <SectionTitle>各題型答對率</SectionTitle>
          <ul className="grid gap-2.5">
            {PRACTICE_TASKS.filter((task) => learning.tasks[task]?.answered).map((task) => {
              const rate = percent(learning.tasks[task])!;
              return (
                <li className="grid gap-1" key={task}>
                  <div className="flex text-sm"><span>{TASK_LABELS[task]}</span><span className="ml-auto font-latin text-ink-muted">{rate}% · {learning.tasks[task].answered} 題</span></div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-raised"><div className="h-full rounded-full bg-contrast" style={{ width: `${rate}%` }} /></div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </Page>
  );
}
