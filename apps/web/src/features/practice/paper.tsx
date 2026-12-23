import { Fragment, useEffect, useRef, useState } from "react";
import { DragDropProvider, DragOverlay, useDraggable, useDroppable } from "@dnd-kit/react";
import { useIsPresent } from "motion/react";
import { CaretDown, Check, X } from "@phosphor-icons/react";
import { cn } from "design-kit";
import { answeredText, isCustomStep, isRight, rightAnswerText, type Choice, type CustomStep } from "@/domain/custom";
import { promptWord } from "@/domain/marks";
import { isComposed } from "@lexiro/contract";
import { passageParts, type ComposedCard, type PassageCard, type PracticeItem, type Step } from "@/domain/practice";
import { acceptTyped, bankOf, fill, goToStep, isOpen, openSteps, scoreWritten, swap, type Round } from "@/domain/round";
import { useScreen } from "@/ui/screen";
import { ScrollMore } from "@/ui/scroll-more";
import { Answer } from "./answer";
import { DRAG_SENSORS } from "./drag";
import { Explanation, MarkStar, isLatin, kindLabel, latinProps } from "./review";
import { Reference, SelfScore, TypedVerdict } from "./step-parts";
import { useWide } from "./use-wide";

type PaperItem = PassageCard | ComposedCard;
type Update = (change: (round: Round) => Round) => void;
const letter = (index: number) => String.fromCharCode(65 + index);
const moving = "outline-none transition-[background-color,border-color,color,opacity,scale] duration-[var(--motion-control)] ease-[var(--ease-move)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

/** What a drag carries: an option, and the step it came from when it was already placed. */
interface Carried { option: number; from: number | null }

/** One step of the passage as the views below need it. */
interface StepState { at: number; step: Step | CustomStep; value: Choice | null | undefined; revealed: boolean; right: boolean; active: boolean }

/**
 * A passage answered as a whole. The passage scrolls by itself and what it is
 * answered with stays in view: below it on a phone, beside it on a wide
 * screen. Steps go in any order; shared options are tapped or dragged into
 * their blanks, from blank to blank, and back.
 */
export function Paper({ round, update, onEnter, frozen = false, footer }: {
  round: Round;
  update: Update;
  /** Enter: check, or go on. */
  onEnter: () => void;
  /** A card looked back at: nothing on it changes but which step is picked out. */
  frozen?: boolean;
  /** Stays under the answers. */
  footer?: React.ReactNode;
}) {
  const item = round.items[round.index] as PaperItem;
  const wide = useWide();
  const bank = bankOf(item);
  const passage = useRef<HTMLElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  const steps: StepState[] = (item.steps as (Step | CustomStep)[]).map((step, at) => {
    const value = round.choices[round.index]?.[at];
    const revealed = round.revealed || round.shown.includes(at);
    return { at, step, value, revealed, right: revealed && isRight(step, value), active: at === round.step };
  });
  const active = steps[round.step] ?? steps[0];
  const go = (at: number) => { setFolded(false); update((current) => goToStep(current, at)); };
  const answer = (at: number, choice: Choice | null, onward = false) => { if (!frozen) update((current) => fill(current, at, choice, onward)); };
  const placed = new Map(steps.flatMap(({ at, value }) => (typeof value === "number" ? [[value, at] as const] : [])));
  /** The option goes into the picked blank; one already there comes out. */
  const takeOption = (option: number) => {
    if (active.value === option) answer(active.at, null);
    else answer(active.at, option, true);
  };
  const tapsOnward = (step: Step | CustomStep) => !isCustomStep(step) || step.mode === "single" || step.mode === "spot";

  // The picked step is brought into view in both columns.
  const seen = useRef(round.step);
  useEffect(() => {
    if (seen.current === round.step && !round.revealed) return;
    seen.current = round.step;
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    for (const column of [passage.current, side.current])
      column?.querySelector<HTMLElement>(`[data-step="${round.step}"]`)?.scrollIntoView?.({ behavior, block: column === passage.current ? "center" : "nearest" });
  }, [round.step, round.revealed]);

  const { active: onScreen } = useScreen();
  const present = useIsPresent();
  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const typing = !!target.closest("input,textarea");
    // Enter on an option still presses it, until there is nothing left to pick.
    const settled = round.revealed || !openSteps(round).length;
    if (event.key === "Enter" && !target.closest("textarea,a") && (!target.closest("button") || (settled && target.closest("[data-paper]")))) { event.preventDefault(); onEnter(); return; }
    if (typing || target.closest("[role=dialog],[role=alertdialog]")) return;
    const step = active.step;
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (by) { event.preventDefault(); go((active.at + by + steps.length) % steps.length); return; }
    if (active.revealed) return;
    if (event.key === "Backspace" || event.key === "Delete") { answer(active.at, null); return; }
    const options = isCustomStep(step) ? (step.mode === "single" || step.mode === "multiple" ? step.options : []) : step.options;
    const index = /^[0-9]$/.test(event.key) ? (Number(event.key) + 9) % 10 : /^[a-j]$/i.test(event.key) ? event.key.toUpperCase().charCodeAt(0) - 65 : -1;
    if (index < 0 || index >= options.length) return;
    if (isCustomStep(step) && step.mode === "multiple") {
      const picked = Array.isArray(active.value) ? active.value : [];
      const next = picked.includes(index) ? picked.filter((other) => other !== index) : [...picked, index].sort((a, b) => a - b);
      answer(active.at, next.length ? next : null);
    } else if (bank) takeOption(index);
    else answer(active.at, index, true);
  };
  const keys = useRef(onKey);
  useEffect(() => { keys.current = onKey; });
  useEffect(() => {
    if (!onScreen || !present) return;
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [onScreen, present]);

  const right = steps.filter((step) => step.right).length;
  const block = (state: StepState) => (
    <StepBlock item={item} key={state.at} onAnswer={(choice) => answer(state.at, choice, tapsOnward(state.step))} onFocus={() => { if (!state.active) go(state.at); }} state={state} update={frozen ? undefined : update} />
  );
  const head = (
    <div className="flex items-baseline justify-between gap-3 text-sm text-ink-muted">
      <p>{kindLabel(item)}</p>
      {round.revealed ? <p className="message-in">答對 <span className="font-latin font-semibold text-ink">{right} / {steps.length}</span></p> : null}
    </div>
  );
  const text = (
    <>
      {head}
      {"title" in item && item.title ? <h2 className="font-latin text-lg font-semibold" lang="en">{item.title}</h2> : null}
      {isComposed(item) && item.instructions ? <p className="text-[0.9375rem] text-ink-muted">{item.instructions}</p> : null}
      {item.passage ? <Passage frozen={frozen} go={go} item={item} steps={steps} text={item.passage} /> : null}
    </>
  );
  const pager = (
    <div className="flex items-center gap-1">
      <div aria-label="小題" className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]" role="group">
        {steps.map(({ at, step, value, revealed, right: correct, active: current }) => (
          <button
            aria-current={current || undefined}
            aria-label={`第 ${("blank" in step && step.blank) || at + 1} 題`}
            className={cn(
              "grid h-10 min-w-10 shrink-0 place-items-center rounded-[0.75rem] font-latin text-sm font-semibold tabular-nums", moving,
              current ? "bg-ink text-canvas" : revealed ? (correct ? "bg-positive/12 text-positive-ink" : "bg-danger/12 text-danger-ink") : isOpen(value) ? "bg-surface-raised text-ink-muted" : "bg-accent-soft text-accent-ink",
            )}
            key={at}
            onClick={() => go(at)}
            type="button"
          >
            {("blank" in step && step.blank) || at + 1}
          </button>
        ))}
      </div>
      <button aria-expanded={!folded} aria-label={folded ? "展開作答區" : "收起作答區"} className={cn("grid size-10 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-surface-raised", moving)} onClick={() => setFolded((value) => !value)} type="button">
        <CaretDown className={cn("transition-transform duration-[var(--motion-control)]", folded && "rotate-180")} weight="bold" />
      </button>
    </div>
  );
  const options = bank && !round.revealed ? <Bank bank={bank} disabled={frozen} onPick={takeOption} placed={placed} steps={steps} /> : null;

  const body = wide ? (
    <div data-paper="" className={cn("grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2", item.passage ? "grid-cols-2" : "mx-auto w-full max-w-2xl")}>
      {item.passage ? (
        <div className="relative min-h-0">
          <section className="flex h-full flex-col gap-3 overflow-y-auto overscroll-contain rounded-[2rem] bg-surface p-6" ref={passage}>{text}</section>
          <ScrollMore className="absolute bottom-3 left-1/2 -translate-x-1/2" target={passage} />
        </div>
      ) : null}
      <div className="flex min-h-0 flex-col gap-2">
      <div className="relative min-h-0 flex-1">
        <div className="flex h-full flex-col gap-2 overflow-y-auto overscroll-contain rounded-[1.5rem]" ref={side}>
          {item.passage ? null : <section className="grid gap-2 rounded-[2rem] bg-surface p-5">{text}</section>}
          {options ? <section className="rounded-[1.5rem] bg-surface p-4">{options}</section> : steps.map((state) => <section className={cn("rounded-[1.5rem] bg-surface p-4 transition-shadow duration-[var(--motion-control)]", state.active && "shadow-[inset_0_0_0_1.5px_var(--ink)]")} data-step={state.at} key={state.at}>{block(state)}</section>)}
        </div>
        <ScrollMore className="absolute bottom-3 left-1/2 -translate-x-1/2" target={side} />
      </div>
      {footer}
      </div>
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-paper="">
      <section className={cn("flex min-h-24 flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-[1.75rem] bg-surface p-4", item.passage ? "flex-1" : "shrink-0")} ref={passage}>{text}</section>
      <section aria-label="作答區" className={cn("flex min-h-0 shrink-0 flex-col gap-2.5 rounded-[1.75rem] bg-surface p-3", item.passage ? "max-h-[52%]" : "flex-1")}>
        {/* Blanks of a short word bank are picked in the passage itself. */}
        {options && item.kind === "wordBank" ? null : pager}
        {folded ? null : (
          <div className="min-h-0 overflow-y-auto overscroll-contain" ref={side}>
            {options ?? <div className="content-in px-1 pb-1" key={active.at}>{block(active)}</div>}
          </div>
        )}
      </section>
      {footer}
    </div>
  );
  if (!bank) return body;
  return (
    <DragDropProvider
      onDragEnd={({ canceled, operation: { source, target } }) => {
        if (canceled || !source || !target || frozen) return;
        const { option, from } = source.data as unknown as Carried;
        const to = target.data.at as number | null;
        if (to === null) { if (from !== null) answer(from, null); } else if (from === null) answer(to, option, true);
        else update((current) => swap(current, from, to));
      }}
      sensors={DRAG_SENSORS}
    >
      {body}
      <DragOverlay dropAnimation={null}>
        {(source) => <span className="mx-auto block w-fit max-w-72 truncate rounded-[0.75rem] bg-ink px-3 py-2 font-latin text-base font-semibold text-canvas shadow-float" lang="en">{bank[(source.data as unknown as Carried).option]}</span>}
      </DragOverlay>
    </DragDropProvider>
  );
}

function Passage({ item, text, steps, go, frozen }: { item: PracticeItem; text: string; steps: StepState[]; go: (at: number) => void; frozen: boolean }) {
  const parts = passageParts(text);
  return (
    <p className={cn("whitespace-pre-line font-latin text-[1.0625rem]", parts.length > 1 ? "leading-[2.05]" : "leading-[1.8]")} lang="en">
      {parts.map((part, index) => {
        // A blank line is half a line of space, not a whole one.
        if (typeof part === "string") return part.split(/\n\s*\n/).map((text, at) => <Fragment key={`${index}-${at}`}>{at ? <span aria-hidden className="block h-3" /> : null}{text}</Fragment>);
        const state = steps.find(({ step }) => "blank" in step && step.blank === part);
        return state ? <Blank frozen={frozen} go={go} key={index} number={part} state={state} whole={item.kind === "discourse"} /> : null;
      })}
    </p>
  );
}

/** A blank of the passage: tap to pick it out, drop an option on it, or drag what it holds elsewhere. */
function Blank({ state, number, whole, go, frozen }: { state: StepState; number: number; whole: boolean; go: (at: number) => void; frozen: boolean }) {
  const { at, value, revealed, right, active } = state;
  const step = state.step as Step;
  const held = typeof value === "number" ? value : null;
  const still = revealed || frozen;
  const drag = useDraggable({ id: `held-${at}`, data: { option: held ?? 0, from: at } satisfies Carried, disabled: still || held === null });
  const drop = useDroppable({ id: `blank-${at}`, data: { at }, disabled: still });
  const words = held === null ? null : step.options[held];
  return (
    <button
      aria-label={`第 ${number} 格${words ? `：${words}` : ""}`}
      aria-pressed={active}
      className={cn(
        "relative mx-0.5 rounded-chip px-1.5 py-0.5 text-left font-semibold leading-normal after:absolute after:-inset-x-0.5 after:-inset-y-1.5", moving,
        whole ? "inline [box-decoration-break:clone] [-webkit-box-decoration-break:clone]" : "inline-flex min-w-14 items-baseline justify-center",
        revealed ? (right ? "bg-positive/12 text-positive-ink" : "bg-danger/12 text-danger-ink")
          : drop.isDropTarget ? "bg-ink text-canvas"
            : words === null ? "bg-surface-pressed text-ink-muted" : "bg-accent-soft text-accent-ink",
        active && "shadow-[0_0_0_2px_var(--ink)]",
        drag.isDragging && "opacity-40",
        whole && !revealed && words === null && "px-5",
      )}
      data-step={at}
      onClick={() => go(at)}
      ref={(element) => { drag.ref(element); drop.ref(element); }}
      type="button"
    >
      {words === null || revealed ? <span className={cn("font-normal tabular-nums", (words || revealed) && "mr-1 text-[0.8em] opacity-70")}>{number}</span> : null}
      {revealed && !right && words ? <s className="mr-1.5 font-normal opacity-70">{words}</s> : null}
      {revealed ? step.options[step.answer] : words}
    </button>
  );
}

/** The shared options. One in use stays where it was, dimmed, so nothing jumps; tapping it moves it here. */
function Bank({ bank, placed, steps, onPick, disabled }: { bank: string[]; placed: Map<number, number>; steps: StepState[]; onPick: (option: number) => void; disabled: boolean }) {
  const { ref, isDropTarget } = useDroppable({ id: "bank", data: { at: null }, disabled });
  const sentences = bank.some((option) => option.length > 32);
  return (
    <div aria-label="選項" className={cn("gap-1.5 rounded-[1rem] transition-colors duration-[var(--motion-control)]", sentences ? "grid" : "flex flex-wrap md:grid md:grid-cols-2", isDropTarget && "bg-surface-raised")} ref={ref} role="group">
      {bank.map((option, index) => {
        const at = placed.get(index);
        const locked = at !== undefined && steps[at].revealed;
        return <BankOption disabled={disabled || locked} index={index} key={index} onPick={onPick} option={option} sentence={sentences} usedAt={at === undefined ? null : ("blank" in steps[at].step && steps[at].step.blank) || at + 1} />;
      })}
    </div>
  );
}

function BankOption({ option, index, usedAt, sentence, disabled, onPick }: { option: string; index: number; usedAt: number | null; sentence: boolean; disabled: boolean; onPick: (option: number) => void }) {
  // Words are only for dragging, so they follow the finger at once; sentences fill a list that may scroll.
  const { ref, isDragging } = useDraggable({ id: `option-${index}`, data: { option: index, from: null, instant: !sentence }, disabled: disabled || usedAt !== null });
  return (
    <button
      aria-label={usedAt === null ? undefined : `${option}，已用在第 ${usedAt} 格`}
      className={cn(
        "flex min-h-11 items-center gap-2 rounded-[0.75rem] bg-surface-raised px-3 text-left font-latin text-base font-medium hover:bg-surface-pressed active:scale-[var(--motion-press-scale)] disabled:cursor-default", moving,
        sentence ? "py-2 text-[0.9375rem] leading-snug md:py-3 md:text-base" : "touch-none md:min-h-13 md:cursor-grab",
        usedAt !== null && "opacity-40",
        isDragging && "opacity-40",
      )}
      disabled={disabled}
      lang="en"
      onClick={() => onPick(index)}
      ref={ref}
      type="button"
    >
      <span aria-hidden className="shrink-0 font-mono text-xs text-ink-muted">{usedAt === null ? letter(index) : usedAt}</span>
      <span className={cn("min-w-0", sentence && usedAt !== null && "truncate")}>{option}</span>
    </button>
  );
}

/** One question: what is asked, its answer, and once checked, why. */
function StepBlock({ item, state, onAnswer, onFocus, update }: { item: PracticeItem; state: StepState; onAnswer: (choice: Choice | null) => void; onFocus: () => void; update?: Update }) {
  const { step, at, value, revealed, right } = state;
  const wide = useWide();
  const number = ("blank" in step && step.blank) || at + 1;
  const shared = !!bankOf(item);
  const answer = rightAnswerText(step);
  const word = promptWord(item, step);
  const written = isCustomStep(step) && step.mode === "write";
  return (
    <div className="grid gap-2.5" onPointerDownCapture={onFocus}>
      {/* On a phone the row of numbers above already says which blank this is. */}
      {wide || revealed || step.prompt ? <div className="flex items-start gap-2.5">
        <span className={cn("grid h-6 min-w-6 shrink-0 place-items-center font-latin text-sm font-semibold", revealed && !written ? (right ? "text-base text-positive-ink" : "text-base text-danger-ink") : "text-ink-muted")}>
          {revealed && !written ? (right ? <Check aria-label="答對" className="mark-in" weight="bold" /> : <X aria-label="答錯" className="mark-in" weight="bold" />) : number}
        </span>
        {step.prompt ? <p className={cn("min-w-0 flex-1 leading-relaxed", isLatin(step.prompt) ? "font-latin text-[1.0625rem] font-medium" : "font-semibold")} lang={isLatin(step.prompt) ? "en" : undefined}>{step.prompt}</p>
          : shared && revealed ? <p className="min-w-0 flex-1 font-latin text-[1.0625rem] font-semibold leading-snug" lang="en">{answer}</p>
            : <span className="flex-1" />}
        {revealed && word ? <MarkStar className="-my-1.5 -mr-1.5" word={word} /> : null}
      </div> : null}
      {shared ? null : <Answer onChange={onAnswer} revealed={revealed} step={step} value={value} />}
      {revealed ? (
        <div className="content-in grid gap-2 pl-8.5 max-md:pl-1">
          {shared && !right ? <p className="text-[0.9375rem] text-danger-ink">你的答案：<span {...latinProps(answeredText(step, value))}>{answeredText(step, value)}</span></p> : null}
          <TypedVerdict onAccept={update ? () => update((current) => acceptTyped(current, at)) : undefined} right={right} step={step} value={value} />
          {written ? <><Reference step={step} /><SelfScore onScore={update ? (score) => update((current) => scoreWritten(current, current.index, at, score)) : undefined} value={value} /></> : null}
          <Explanation brief chosen={value} item={item} step={step} />
        </div>
      ) : null}
    </div>
  );
}

/** The one button under a passage: what it still waits for, or what comes next. */
export const openLabel = (round: Round) => {
  const open = openSteps(round).length;
  const item = round.items[round.index];
  return open ? `還有 ${open} ${"steps" in item && "blank" in item.steps[0] && item.steps[0].blank ? "格" : "題"}` : "對答案";
};
