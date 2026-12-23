import { useRef } from "react";
import { Check, SpeakerHigh, X } from "@phosphor-icons/react";
import { isComposed } from "@lexiro/contract";
import { cn } from "design-kit";
import { isCustomStep, isRight, rightAnswerText, type Choice, type CustomStep } from "@/domain/custom";
import { optionWord } from "@/domain/marks";
import { isWordItem, type PracticeItem, type Step } from "@/domain/practice";
import { ScrollMore } from "@/ui/scroll-more";
import { SpeakButton, speak } from "@/ui/speak";
import { Answer } from "./answer";
import { Explanation, MarkStar, isLatin, kindLabel, latinProps } from "./review";
import { Reference, TypedVerdict } from "./step-parts";
import { useWide } from "./use-wide";

/** One question with its answers, one step at a time; `footer` stays under them. */
export function StepCard({ item, step, at, value, revealed, onPick, onChange, onAccept, footer }: {
  item: PracticeItem;
  step: Step | CustomStep;
  at: number;
  value: Choice | null | undefined;
  revealed: boolean;
  /** A tap on an option, which answers at once in practice. */
  onPick: (choice: Choice) => void;
  /** An answer being put together. */
  onChange: (choice: Choice | null) => void;
  onAccept?: () => void;
  footer: React.ReactNode;
}) {
  const wide = useWide();
  const page = useRef<HTMLDivElement>(null);
  const prompt = useRef<HTMLElement>(null);
  const answers = useRef<HTMLDivElement>(null);
  const question = (
    <>
      <p className="text-sm text-ink-muted">
        {kindLabel(item)}
        {item.steps.length > 1 ? <span className="font-latin"> · {at + 1}/{item.steps.length}</span> : null}
      </p>
      <Prompt item={item} revealed={revealed} step={step} />
    </>
  );
  const options = (
    <div className="message-in shrink-0" key={at}>
      {isCustomStep(step) && step.mode !== "single"
        ? <div className="rounded-[2rem] bg-surface p-3.5"><Answer autoFocus onChange={onChange} revealed={revealed} step={step} value={value} /></div>
        : <Options chosen={value as number | null | undefined} pick={onPick} revealed={revealed} step={step as Step} />}
    </div>
  );
  const feedback = revealed ? <Feedback item={item} onAccept={onAccept} step={step} value={value} /> : null;
  // Pairs are the whole question; there is nothing to show beside them.
  if (item.kind === "match") return (
    <>
      <div className="relative min-h-0 flex-1">
        <div className="mx-auto grid h-full w-full max-w-2xl content-center gap-2 overflow-y-auto overscroll-contain pb-2" ref={page}>{options}</div>
        <ScrollMore className="absolute bottom-2 left-1/2 -translate-x-1/2" target={page} />
      </div>
      <div className="mx-auto w-full max-w-2xl">{footer}</div>
    </>
  );
  if (wide) return (
    <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-[minmax(0,1fr)] gap-2">
      <div className="relative min-h-0">
        <section className="flex h-full flex-col gap-3 overflow-y-auto overscroll-contain rounded-[2rem] bg-surface p-6" ref={prompt}>{question}</section>
        <ScrollMore className="absolute bottom-3 left-1/2 -translate-x-1/2" target={prompt} />
      </div>
      <div className="flex min-h-0 flex-col gap-2">
        <div className="relative min-h-0 flex-1">
          <div className="flex h-full flex-col gap-2 overflow-y-auto overscroll-contain" ref={answers}>{options}{feedback}</div>
          <ScrollMore className="absolute bottom-3 left-1/2 -translate-x-1/2" target={answers} />
        </div>
        {footer}
      </div>
    </div>
  );
  return (
    <>
      <div className="relative min-h-0 flex-1">
        <div className="h-full overflow-y-auto overscroll-contain" ref={page}>
          {/* Once answered, the top of the feedback shows below the question. */}
          <div className={cn("flex flex-col gap-2 pb-2 transition-[min-height] duration-[var(--motion-control)] ease-[var(--ease-move)] motion-reduce:transition-none", revealed ? "min-h-[calc(100%-4.25rem)]" : "min-h-full")}>
            <section className="flex min-h-44 flex-auto flex-col gap-3 rounded-[2rem] bg-surface p-5">{question}</section>
            {options}
          </div>
          {feedback}
        </div>
        <ScrollMore className="absolute bottom-2 left-1/2 -translate-x-1/2" target={page} />
      </div>
      {footer}
    </>
  );
}

/** A sentence with its blank, filled in once answered. */
function Sentence({ text, filled }: { text: string; filled: string | null }) {
  const [before, after] = text.split("_____");
  return (
    <p className="font-latin text-xl leading-relaxed" lang="en">
      {before}
      <span className={cn("mx-1 inline-block min-w-20 rounded-chip border-b-2 px-2 text-center transition-colors duration-[var(--motion-control)]", filled ? "border-positive bg-positive/10 text-positive-ink" : "border-ink bg-surface-raised")}>{filled ?? " "}</span>
      {after}
    </p>
  );
}

function Prompt({ item, step, revealed }: { item: PracticeItem; step: Step | CustomStep; revealed: boolean }) {
  if (isWordItem(item)) {
    const heard = item.kind === "listening" && !revealed;
    return (
      <div className="mt-auto grid gap-3">
        {item.kind === "context" ? (
          <>
            <Sentence filled={revealed ? item.word : null} text={step.prompt} />
            {"hint" in step && step.hint ? <p className="text-[0.9375rem] text-ink-muted">{step.hint}</p> : null}
          </>
        ) : heard ? (
          <button aria-label="播放" autoFocus className="grid size-24 place-items-center rounded-full bg-ink text-4xl text-canvas outline-none transition-[scale,background-color] duration-[var(--motion-control)] hover:bg-ink/88 active:scale-[var(--motion-press-scale)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2" onClick={() => speak(item.word)} type="button"><SpeakerHigh weight="fill" /></button>
        ) : item.kind === "meaning" || item.kind === "listening"
          ? <h1 className="break-words font-latin text-5xl font-semibold tracking-[-0.03em]" lang="en">{item.word}</h1>
          : <h1 className="text-4xl font-bold">{item.sense.meaning}</h1>}
        {item.kind === "spelling" && !revealed ? <p aria-label={`${item.word[0]} 開頭，${item.word.length} 個字母`} className="font-mono text-xl tracking-[0.2em] text-ink-muted">{[...item.word].map((char, index) => (index === 0 || !/[A-Za-z]/.test(char) ? char : "_")).join("")}</p> : null}
        <div className="flex min-h-9 items-center gap-2 text-sm text-ink-muted">
          <span className="font-latin">{heard ? null : item.sense.pos}</span>
          <span className="ml-auto flex gap-1">
            {item.kind === "meaning" || (revealed && item.kind !== "context") ? <SpeakButton text={item.word} /> : null}
            {item.kind === "meaning" || revealed ? <MarkStar word={item.word} /> : null}
          </span>
        </div>
      </div>
    );
  }
  if (!isCustomStep(step)) return <Sentence filled={revealed ? step.options[step.answer] : null} text={step.prompt} />;
  if (!isComposed(item)) return null;
  return (
    <div className="grid gap-3">
      {item.title ? <h2 className="font-latin text-lg font-semibold" lang="en">{item.title}</h2> : null}
      {item.instructions ? <p className="text-[0.9375rem] text-ink-muted">{item.instructions}</p> : null}
      {item.passage ? <p className="whitespace-pre-line rounded-[1.25rem] bg-surface-raised px-4 py-3 font-latin text-[1.0625rem] leading-[1.8]" lang="en">{item.passage}</p> : null}
      <p className={cn("whitespace-pre-line leading-relaxed", isLatin(step.prompt) ? "font-latin text-xl" : "text-xl font-semibold")} lang={isLatin(step.prompt) ? "en" : undefined}>{step.prompt}</p>
    </div>
  );
}

/** What an option stands for, shown once answered: part of speech and the word or meaning behind it. */
function Gloss({ step, index }: { step: Pick<Step, "glosses" | "poses">; index: number }) {
  const gloss = step.glosses?.[index];
  const pos = step.poses?.[index];
  if (!gloss) return null;
  return (
    <span className="message-in mt-0.5 block text-[0.8125rem] leading-snug text-ink-muted">
      {pos ? <span className="mr-1 font-latin">{pos}</span> : null}
      <span {...latinProps(gloss)}>{gloss}</span>
    </span>
  );
}

function Options({ step, chosen, revealed, pick }: { step: Pick<Step, "options" | "answer" | "glosses" | "poses">; chosen: number | null | undefined; revealed: boolean; pick: (option: number) => void }) {
  const wide = step.options.length > 4 || step.options.some((option) => option.length > 18);
  return (
    <div className={cn("grid gap-2", !wide && "grid-cols-2")} role="group" aria-label="選項">
      {step.options.map((option, index) => {
        const right = revealed && index === step.answer;
        const wrong = revealed && index === chosen && chosen !== step.answer;
        const word = revealed ? optionWord(step as Step, index) : undefined;
        return (
          <div className="relative min-w-0" key={index}>
            <button
              className={cn(
                "flex size-full rounded-[1.5rem] bg-surface px-4 py-3 text-left outline-none transition-[background-color,scale,opacity] duration-[var(--motion-control)] ease-[var(--ease-move)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-default",
                wide ? "min-h-16 items-center gap-3" : "min-h-24 flex-col justify-between gap-2",
                !revealed && (index === chosen ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--contrast)]" : "hover:bg-surface-solid hover:shadow-panel"),
                !revealed && "active:scale-[var(--motion-press-scale)]",
                right && "bg-positive/12",
                wrong && "bg-danger/10",
                revealed && !right && !wrong && "opacity-70",
              )}
              disabled={revealed}
              aria-pressed={!revealed && chosen === index ? true : undefined}
              onClick={() => pick(index)}
              type="button"
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-[0.45rem] font-mono text-xs transition-colors duration-[var(--motion-control)]",
                  right ? "text-base text-positive-ink" : wrong ? "text-base text-danger-ink" : "border border-line text-ink-muted",
                )}
              >
                {right ? <Check className="mark-in" key="right" weight="bold" /> : wrong ? <X className="mark-in" key="wrong" weight="bold" /> : index + 1}
              </span>
              <span className={cn("min-w-0", wide && "flex-1", word && "pr-7")}>
                <span className={cn("block text-lg font-semibold leading-snug transition-colors duration-[var(--motion-control)]", right && "text-positive-ink", wrong && "text-danger-ink", isLatin(option) && "font-latin tracking-[-0.01em]")} lang={isLatin(option) ? "en" : undefined}>{option}</span>
                {revealed ? <Gloss index={index} step={step} /> : null}
              </span>
            </button>
            {word ? <MarkStar className={cn("absolute right-1.5", wide ? "top-1/2 -translate-y-1/2" : "top-1.5")} word={word} /> : null}
          </div>
        );
      })}
    </div>
  );
}

function Feedback({ item, step, value, onAccept }: { item: PracticeItem; step: Step | CustomStep; value: Choice | null | undefined; onAccept?: () => void }) {
  const right = isRight(step, value);
  if (isCustomStep(step) && step.mode === "write")
    return <div className="content-in grid shrink-0 gap-2.5 rounded-[2rem] bg-surface p-5" role="status"><Reference step={step} /><Explanation brief chosen={value} item={item} step={step} /></div>;
  const typed = isCustomStep(step) && step.mode === "input";
  // Entries and pairs already show where they belong.
  const shown = isCustomStep(step) && (step.mode === "sort" || step.mode === "match");
  const answer = rightAnswerText(step);
  return (
    <div className="content-in grid shrink-0 gap-2.5 rounded-[2rem] bg-surface p-5" role="status">
      {typed && !right ? <TypedVerdict onAccept={onAccept} right={right} step={step} value={value} /> : (
        <p className="flex items-center gap-2.5 font-semibold">
          <span aria-hidden className={cn("grid shrink-0 place-items-center text-lg", right ? "text-positive-ink" : "text-danger-ink")}>{right ? <Check weight="bold" /> : <X weight="bold" />}</span>
          {right ? "答對了" : shown ? "有幾個放錯了" : <span>正確答案是 <span {...latinProps(answer)}>{answer}</span></span>}
        </p>
      )}
      <Explanation brief chosen={value} item={item} step={step} />
    </div>
  );
}
