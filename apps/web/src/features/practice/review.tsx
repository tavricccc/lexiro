import { createContext, useContext, useMemo, useState } from "react";
import type * as React from "react";
import { useQueries } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Circle, X } from "@phosphor-icons/react";
import { descriptionPoints, isComposed, normalizeExample, normalizeWord } from "@lexiro/contract";
import { AnimatedNumber, Button, Segmented, cn } from "design-kit";
import { errorMessage } from "@/data/api";
import { starWords } from "@/data/library";
import { setQuery } from "@/data/queries";
import { answeredText, isCustomStep, isRight, isUnscored, isWritten, rightAnswerText, type Choice, type CustomStep } from "@/domain/custom";
import { TASK_LABELS } from "@/domain/labels";
import { isMarked, promptWord, wordIndex, type SetWord } from "@/domain/marks";
import { isWordItem, type PracticeItem, type Step } from "@/domain/practice";
import { StarMark } from "@/ui/star-button";

/**
 * Starring from a round or its review: a word of the round's sets stars for
 * good; another word is only marked on the round, when `mark` is given.
 */
interface Marks { words: Map<string, SetWord>; marked: string[]; mark?: (word: string, on: boolean) => void }
export const MarksContext = createContext<Marks>({ words: new Map(), marked: [] });

export const isLatin = (text: string | undefined) => !!text && /[A-Za-z]/.test(text);
export const latinProps = (text: string | undefined) => (isLatin(text) ? { className: "font-latin", lang: "en" } : {});
export const kindLabel = (item: PracticeItem) => ((isComposed(item) && item.label) || TASK_LABELS[item.kind]);

/** The words of the round's sets by spelling, as the cache has them now. */
export function useSetWords(setIds: string[]) {
  const contents = useQueries({ queries: setIds.map((id) => setQuery(id, true)) });
  const stamp = contents.map((query) => query.dataUpdatedAt).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => wordIndex(contents.flatMap((query) => (query.data ? [query.data] : []))), [stamp]);
}

export function MarkStar({ word, className }: { word: string; className?: string }) {
  const { words, marked, mark } = useContext(MarksContext);
  const entry = words.get(normalizeWord(word));
  const starred = entry ? entry.starred : isMarked(marked, word);
  if (!entry && !mark) {
    return starred ? <span aria-label={`已標星 ${word}`} className={cn("grid size-8 shrink-0 place-items-center text-highlight", className)} role="img"><StarMark starred /></span> : null;
  }
  return (
    <Button
      aria-label={starred ? `取消標星 ${word}` : `標星 ${word}`}
      aria-pressed={starred}
      className={cn("shrink-0", starred ? "text-highlight hover:text-highlight" : "text-ink-faint", className)}
      onClick={(event) => {
        event.stopPropagation();
        mark?.(word, !starred);
        if (entry) starWords(entry.setId, [entry.wordId], !starred).catch((reason) => { mark?.(word, starred); toast.error(errorMessage(reason)); });
      }}
      size="icon-sm"
      variant="ghost"
    >
      <StarMark starred={starred} />
    </Button>
  );
}

/** Every option's reason for being wrong that the question carries, the picked one first. */
function reasonsFor(step: Step | CustomStep, chosen: Choice | null | undefined): { option: string; reason: string; picked: boolean }[] {
  if (isCustomStep(step) && step.mode !== "single" && step.mode !== "multiple") return [];
  const picked = new Set(typeof chosen === "number" ? [chosen] : Array.isArray(chosen) && isCustomStep(step) && step.mode === "multiple" ? chosen : []);
  return step.options
    .map((option, index) => ({ option, reason: step.whyWrong?.[option], picked: picked.has(index) }))
    .filter((entry): entry is { option: string; reason: string; picked: boolean } => !!entry.reason)
    .sort((a, b) => Number(b.picked) - Number(a.picked));
}

/** The explanation a step carries: the sense's notes and example for word tasks, the question's own otherwise. */
function hasExplanation(item: PracticeItem, step: Step | CustomStep, chosen: Choice | null | undefined) {
  if (isWordItem(item)) return !!item.sense.examples[0] || descriptionPoints(item.sense.description).length > 0;
  return !!step.explanation || reasonsFor(step, chosen).length > 0;
}

export function Explanation({ item, step, chosen, brief = false }: { item: PracticeItem; step: Step | CustomStep; chosen: Choice | null | undefined; brief?: boolean }) {
  const reasons = reasonsFor(step, chosen);
  const word = isWordItem(item);
  const notes = word ? descriptionPoints(item.sense.description) : [];
  const rawExample = word ? item.sense.examples[0] : undefined;
  const example = rawExample ? normalizeExample(rawExample) : undefined;
  return (
    <>
      {word && !brief ? (
        <p className="text-[0.9375rem]"><span className="font-latin font-semibold" lang="en">{item.word}</span> {item.sense.pos ? <span className="font-latin text-ink-muted">{item.sense.pos}</span> : null} {item.sense.meaning}</p>
      ) : null}
      {example ? (
        <div className="grid gap-1 rounded-[1rem] bg-surface-raised px-3.5 py-2.5">
          <p className="font-latin text-[0.9375rem] leading-relaxed" lang="en">{example.en}</p>
          {example.zh ? <p className="text-[0.875rem] leading-relaxed text-ink-muted">{example.zh}</p> : null}
        </div>
      ) : null}
      {notes.length ? <ul className="grid list-disc gap-1 pl-5 text-[0.9375rem] leading-relaxed text-ink-muted marker:text-ink-faint">{notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null}
      {step.explanation && !word ? <p className="whitespace-pre-line text-[0.9375rem] leading-relaxed text-ink-muted">{step.explanation}</p> : null}
      {reasons.length ? (
        <ul className="grid gap-1.5 text-[0.9375rem] leading-relaxed">
          {reasons.map(({ option, reason, picked }) => (
            <li key={option}>
              <span className={cn("font-semibold", picked ? "text-danger-ink" : "text-ink")} {...(isLatin(option) ? { lang: "en" } : {})}><span className={cn(isLatin(option) && "font-latin")}>{option}</span></span>
              <span className="text-ink-muted">：{reason}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** What a wrongly picked option really stands for, when the round knows it. */
function pickedGloss(step: Step | CustomStep, choice: Choice | null | undefined): string | undefined {
  return typeof choice === "number" && !isCustomStep(step) ? step.glosses?.[choice] : undefined;
}

/** What an Agent said about a written answer. */
export function AgentFeedback({ value }: { value: Choice | null | undefined }) {
  if (!isWritten(value) || !value.feedback) return null;
  return <p className="whitespace-pre-line rounded-[1rem] bg-accent-soft px-3.5 py-3 text-[0.9375rem] leading-relaxed">{value.feedback}</p>;
}

/** `m:ss`, or `h:mm:ss` from an hour, between two moments. */
export function duration(from: string, to: string | number) {
  const seconds = Math.max(0, Math.round(((typeof to === "number" ? to : Date.parse(to)) - Date.parse(from)) / 1000));
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A finished round's score on the dark card, with its counts and the actions that follow. */
export function ScoreCard({ label, total, correct, waiting, marked, time, points, children }: {
  label: React.ReactNode;
  total: number;
  correct: number;
  /** Written answers without a score, which are not wrong. */
  waiting: number;
  marked: number;
  time: string;
  /** An exam's points, shown in place of the share answered right. */
  points?: { earned: number; points: number };
  children?: React.ReactNode;
}) {
  const score = total ? Math.round((correct / total) * 100) : 0;
  return (
    <section className="grid gap-4 rounded-[2rem] bg-ink p-5 text-canvas">
      <div>
        <p className="text-sm text-canvas/65">{label}</p>
        <p className="mt-1 font-latin text-[4.25rem] font-bold leading-none tracking-[-0.04em]">{points ? <>{points.earned}<span className="text-3xl tracking-normal text-canvas/55"> / {points.points}</span></> : <><AnimatedNumber value={score} /><span className="text-3xl text-canvas/55">%</span></>}</p>
      </div>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-canvas/70">
        {[["答對", String(correct)], ["答錯", String(total - correct - waiting)], ["標星", String(marked)], ["用時", time]].map(([name, value]) => (
          <div className="flex items-baseline gap-1" key={name}><dt className="order-2">{name}</dt><dd className="font-latin text-base font-semibold text-canvas">{value}</dd></div>
        ))}
      </dl>
      {children}
    </section>
  );
}

type ReviewFilter = "missed" | "starred" | "all";

/**
 * Going back over a round: what was missed, what was starred, or every step.
 * `partial` says the round kept only some of its cards (see `fitRecord`), so
 * "every step" would not be every step. Without `written`, answers scored
 * elsewhere on the page are left out.
 */
export function RoundReview({ items, choices, marked, partial = false, written = true }: { items: PracticeItem[]; choices: (Choice | null)[][]; marked: string[]; partial?: boolean; written?: boolean }) {
  const { words } = useContext(MarksContext);
  const steps = useMemo(() => items.flatMap((item, index) => (item.steps as (Step | CustomStep)[]).map((step, at) => ({ item, step, key: `${index}-${at}`, at, choice: choices[index]?.[at] }))).filter((entry) => written || !isWritten(entry.choice)), [items, choices, written]);
  const missed = useMemo(() => steps.filter((entry) => !isUnscored(entry.choice) && !isRight(entry.step, entry.choice)), [steps]);
  const [filter, setFilter] = useState<ReviewFilter>(missed.length ? "missed" : marked.length ? "starred" : "all");
  const [switched, setSwitched] = useState(false);
  const options = [
    ...(missed.length ? [{ value: "missed" as const, label: `答錯 ${missed.length}` }] : []),
    ...(marked.length ? [{ value: "starred" as const, label: `標星 ${marked.length}` }] : []),
    ...(partial ? [] : [{ value: "all" as const, label: `全部 ${steps.length}` }]),
  ];
  const current = options.some((option) => option.value === filter) ? filter : options[0]?.value;
  if (!current) return null;
  const shown = current === "missed" ? missed : steps;
  return (
    <>
      {options.length > 1 ? (
        <Segmented<ReviewFilter> className="justify-self-start" label="復盤範圍" onChange={(next) => { setFilter(next); setSwitched(true); }} options={options} value={current} />
      ) : null}
      {current === "starred" ? (
        <ul className="content-in grid rounded-[1.5rem] bg-surface px-2 py-1">
          {marked.map((word) => {
            const entry = words.get(normalizeWord(word));
            return (
              <li className="flex items-center gap-2 border-t border-line py-1.5 pl-2 first:border-t-0" key={word}>
                <span className="font-latin font-semibold" lang="en">{entry?.word ?? word}</span>
                <span className="min-w-0 flex-1 truncate text-right text-[0.9375rem] text-ink-muted">{entry ? entry.meaning : "不在單字集"}</span>
                <MarkStar word={word} />
              </li>
            );
          })}
        </ul>
      ) : (
        <ol className={cn("grid gap-2", switched && "content-in")} key={current}>
          {shown.map(({ item, step, key, choice }) => <ReviewItem choice={choice} item={item} key={key} step={step} />)}
        </ol>
      )}
    </>
  );
}

function ReviewItem({ item, step, choice }: { item: PracticeItem; step: Step | CustomStep; choice: Choice | null | undefined }) {
  const right = isRight(step, choice);
  const answer = rightAnswerText(step);
  const word = promptWord(item, step);
  const wordTask = isWordItem(item);
  const title = wordTask ? item.word : step.prompt || ("blank" in step && step.blank ? `${kindLabel(item)} 第 ${step.blank} 格` : kindLabel(item));
  const answered = answeredText(step, choice);
  const picked = pickedGloss(step, choice);
  const explained = hasExplanation(item, step, choice);
  const [open, setOpen] = useState(!right);
  const written = isWritten(choice);
  const waiting = isUnscored(choice);
  return (
    <li className="grid gap-1.5 rounded-[1.5rem] bg-surface px-4 py-3.5">
      <div className="flex items-start gap-2.5">
        <span aria-label={waiting ? "還沒評分" : right ? "答對" : "答錯"} className={cn("mt-1 grid size-5 shrink-0 place-items-center text-base", waiting ? "text-ink-faint" : right ? "text-positive-ink" : "text-danger-ink")} role="img">{waiting ? <Circle weight="bold" /> : right ? <Check weight="bold" /> : <X weight="bold" />}</span>
        <button aria-expanded={explained ? open : undefined} className="min-w-0 flex-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-default" disabled={!explained} onClick={() => setOpen((value) => !value)} type="button">
          <span className={cn("leading-relaxed", wordTask ? "font-latin text-lg font-semibold tracking-[-0.01em]" : "text-[0.9375rem]", !wordTask && isLatin(title) && "font-latin")} lang={isLatin(title) ? "en" : undefined}>{title.replace("_____", "＿＿")}</span>
          {wordTask ? <span className="ml-1.5 font-latin text-sm text-ink-muted">{item.sense.pos}</span> : null}
        </button>
        {word ? <MarkStar className="-my-1.5 -mr-2" word={word} /> : null}
      </div>
      <div className="grid gap-1 pl-7.5">
        <p className="text-[0.9375rem]">
          {wordTask ? <span className="font-medium">{item.sense.meaning}</span> : <span className={cn("font-semibold text-positive-ink", "whitespace-pre-line", isLatin(answer) && "font-latin")}>{answer}</span>}
        </p>
        {written ? <><p className="whitespace-pre-line font-latin text-[0.9375rem] text-ink-muted" lang="en">{answered}</p><AgentFeedback value={choice} /></> : right ? null : (
          <p className="text-[0.8125rem] text-danger-ink">
            你的答案：<span className={cn(isLatin(answered) && "font-latin")}>{answered}</span>
            {picked ? <span className="text-ink-muted"> — 那是 <span className={cn(isLatin(picked) && "font-latin")}>{picked}</span></span> : null}
          </p>
        )}
        {explained ? (
          <div className="fold" data-open={open || undefined} inert={!open}>
            <div><div className="mt-1.5 grid gap-2 border-t border-line pt-2.5"><Explanation brief chosen={choice} item={item} step={step} /></div></div>
          </div>
        ) : null}
      </div>
    </li>
  );
}
