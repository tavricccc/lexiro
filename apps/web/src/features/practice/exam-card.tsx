import { useCallback, useEffect, useRef, useState } from "react";
import { useIsPresent } from "motion/react";
import { CaretLeft, CaretRight, SquaresFour, X } from "@phosphor-icons/react";
import { AppLink, Button, ConfirmDialog, HeaderButton, Sheet, StepSlide, cn } from "design-kit";
import { toast } from "sonner";
import { clock } from "@/domain/exam";
import { TASK_LABELS } from "@/domain/labels";
import { currentStep, fill, goToCard, handIn, isOpen, isPaper, type Round } from "@/domain/round";
import { isCustomStep } from "@/domain/custom";
import { useScreen } from "@/ui/screen";
import { Paper } from "./paper";
import { StepCard } from "./step-card";

type Update = (change: (round: Round) => Round) => void;

/** Seconds left, counted only while the exam is on screen; time up hands it in. */
function useExamClock(round: Round, update: Update, running: boolean) {
  const exam = round.exam!;
  const [spent, setSpent] = useState(exam.spent);
  const now = useRef(exam.spent);
  const total = exam.minutes * 60;
  const keep = useCallback((current: Round): Round => (current.exam ? { ...current, exam: { ...current.exam, spent: Math.round(now.current) } } : current), []);
  useEffect(() => {
    if (!running) return;
    let last = performance.now();
    let saved = now.current;
    const tick = () => {
      const time = performance.now();
      // A sleeping device wakes to one long tick, which was not spent on the exam.
      now.current += Math.min(5, (time - last) / 1000);
      last = time;
      setSpent(now.current);
      if (now.current >= total) {
        clearInterval(timer);
        toast("時間到，已經交卷了。");
        update((current) => handIn(keep(current)));
      } else if (now.current - saved >= 10) { saved = now.current; update(keep); }
    };
    const timer = setInterval(tick, 1000);
    return () => { clearInterval(timer); update(keep); };
  }, [running, total, update, keep]);
  return { left: total - spent, keep };
}

/** A mock exam: any card at any time, every answer changeable, nothing shown until it is handed in. */
export function ExamCard({ round, update }: { round: Round; update: Update }) {
  const { active } = useScreen();
  const present = useIsPresent();
  const running = active && present;
  const { left, keep } = useExamClock(round, update, running);
  const [sheet, setSheet] = useState(false);
  const [asking, setAsking] = useState(false);
  const item = round.items[round.index];
  const paper = isPaper(item, true);
  const step = currentStep(round)!;
  const steps = round.items.flatMap((entry, card) => entry.steps.map((_, at) => ({ card, at, open: isOpen(round.choices[card]?.[at]) })));
  const open = steps.filter((entry) => entry.open).length;
  const last = round.index + 1 === round.items.length;
  const go = (index: number) => update((current) => goToCard(current, index));
  const onward = () => { if (last) setAsking(true); else go(round.index + 1); };
  const [place, setPlace] = useState({ index: round.index, back: false });
  if (place.index !== round.index) setPlace({ index: round.index, back: round.index < place.index });

  const onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (event.metaKey || event.ctrlKey || event.altKey || target.closest("textarea,[role=dialog],[role=alertdialog]")) return;
    if (event.key === "Enter" && !target.closest("button,a")) { event.preventDefault(); onward(); return; }
    if (target.closest("input")) return;
    if (event.key === "ArrowLeft") { event.preventDefault(); go(round.index - 1); }
    if (event.key === "ArrowRight") { event.preventDefault(); if (!last) go(round.index + 1); }
    const number = Number(event.key);
    const options = isCustomStep(step) ? (step.mode === "single" ? step.options : []) : step.options;
    if (number >= 1 && number <= options.length) update((current) => fill(current, current.step, number - 1));
  };
  const keys = useRef(onKey);
  useEffect(() => { keys.current = onKey; });
  useEffect(() => {
    if (!running || paper) return;
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [running, paper]);

  // Numbered through like the paper; a word on its own starts each part.
  let number = 0;
  const parts = Object.entries(Object.groupBy(round.items.map((entry, card) => ({ entry, card })), ({ entry }) => entry.kind));
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col overscroll-none px-3 pb-[max(0.75rem,var(--safe-bottom))] pt-[calc(var(--safe-top)+0.5rem)] md:max-w-6xl md:px-6 md:pt-[calc(var(--safe-top)+1rem)]">
      <header className="flex items-center gap-3 px-1">
        <HeaderButton aria-label="離開（時間會暫停）" asChild><AppLink back href="/app/practice"><X weight="bold" /></AppLink></HeaderButton>
        <p aria-label="剩餘時間" className={cn("flex-1 font-latin text-xl font-semibold tabular-nums", left <= 300 && "text-danger-ink")} role="timer">{clock(left)}</p>
        <span className="font-latin text-sm tabular-nums text-ink-muted">{round.index + 1} / {round.items.length}</span>
        <HeaderButton aria-label="答案卡" onClick={() => setSheet(true)}><SquaresFour weight="bold" /></HeaderButton>
        <ConfirmDialog
          cancelLabel="繼續寫"
          confirmLabel="交卷"
          description={open ? `還有 ${open} 題沒寫，交卷後不能再改。` : "交卷後不能再改。"}
          onConfirm={() => { setAsking(false); update((current) => handIn(keep(current))); }}
          onOpenChange={setAsking}
          open={asking}
          title="要交卷嗎？"
          trigger={<Button size="sm">交卷</Button>}
        />
      </header>
      <StepSlide className="mx-[calc(50%-50vw)] flex min-h-0 flex-1 flex-col" direction={place.back ? -1 : 1} step={round.index}>
        <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col px-3 pt-3 md:max-w-6xl md:px-6 md:pt-4">
          {paper ? <Paper onEnter={onward} round={round} update={update} /> : (
            <StepCard at={round.step} footer={null} item={item} onChange={(choice) => update((current) => fill(current, current.step, choice))} onPick={(choice) => update((current) => fill(current, current.step, choice))} revealed={false} step={step} value={round.choices[round.index]?.[round.step]} />
          )}
        </div>
      </StepSlide>
      <nav aria-label="題目" className="grid shrink-0 grid-cols-[auto_1fr] gap-2 pt-2">
        <Button aria-label="上一題" className="size-14 rounded-[1.125rem]" disabled={round.index === 0} onClick={() => go(round.index - 1)} size="icon"><CaretLeft weight="bold" /></Button>
        <Button className="h-14 rounded-[1.125rem]" onClick={onward} size="lg" variant="solid">{last ? "交卷" : <>下一題<CaretRight weight="bold" /></>}</Button>
      </nav>
      <Sheet onOpenChange={setSheet} open={sheet} title="答案卡">
        <div className="grid gap-4">
          {parts.map(([kind, cards]) => (
            <section className="grid gap-1.5" key={kind}>
              <h3 className="text-sm text-ink-muted">{TASK_LABELS[kind as keyof typeof TASK_LABELS]}</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">
                {cards!.flatMap(({ entry, card }) => entry.steps.map((_, at) => {
                  number += 1;
                  const empty = isOpen(round.choices[card]?.[at]);
                  const here = card === round.index;
                  return (
                    <button
                      aria-label={`第 ${number} 題${empty ? "，還沒寫" : ""}`}
                      className={cn("grid h-11 place-items-center rounded-[0.75rem] font-latin text-sm font-semibold tabular-nums outline-none transition-colors duration-[var(--motion-control)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]", empty ? "bg-surface-raised text-ink-muted hover:bg-surface-pressed" : "bg-contrast text-on-contrast", here && "shadow-[0_0_0_2px_var(--ink)]")}
                      key={`${card}-${at}`}
                      onClick={() => { setSheet(false); update((current) => ({ ...goToCard(current, card), step: at })); }}
                      type="button"
                    >
                      {number}
                    </button>
                  );
                }))}
              </div>
            </section>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
