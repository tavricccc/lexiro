import { useId, useState } from "react";
import { DragDropProvider, useDraggable, useDroppable } from "@dnd-kit/react";
import { motion, useReducedMotion } from "motion/react";
import { Check, X } from "@phosphor-icons/react";
import { countEnglishWords } from "@lexiro/contract";
import { Input, Textarea, cn, timing } from "design-kit";
import { isCustomStep, isRight, isWritten, type Choice, type CustomStep } from "@/domain/custom";
import type { Step } from "@/domain/practice";
import { DRAG_SENSORS } from "./drag";

/**
 * The answer area of one step. The answer lives in the round: `value` is what
 * it holds, `onChange` changes it, and nothing here checks it.
 */
export interface AnswerProps {
  step: Step | CustomStep;
  value: Choice | null | undefined;
  revealed: boolean;
  onChange: (choice: Choice | null) => void;
  /** Typing goes straight into the answer when it is the only one on screen. */
  autoFocus?: boolean;
}
type Mode<M extends CustomStep["mode"]> = Extract<CustomStep, { mode: M }>;
type Props<M extends CustomStep["mode"]> = Omit<AnswerProps, "step"> & { step: Mode<M> };

const latin = (text: string) => /[A-Za-z]/.test(text);
const moving = "outline-none transition-[background-color,border-color,color,opacity,scale] duration-[var(--motion-control)] ease-[var(--ease-move)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-default";
const tile = cn("rounded-tile border px-3.5 py-2.5 text-left text-base", moving);
const chip = cn("rounded-chip border px-3 py-2 font-latin text-base", moving);
const idle = "border-line bg-surface-raised hover:bg-surface-pressed active:scale-[var(--motion-press-scale)]";
const on = "border-contrast bg-accent-soft";
const good = "border-positive bg-positive/12";
const bad = "border-danger bg-danger/12";

/** A list of options, one or several of them right. */
function Options({ options, answers, picked, revealed, multiple = false, onPick }: { options: string[]; answers: number[]; picked: number[]; revealed: boolean; multiple?: boolean; onPick: (index: number) => void }) {
  const short = options.length === 4 && options.every((option) => option.length <= 16);
  return (
    <div aria-label={multiple ? "選項，可複選" : "選項"} className={cn("grid gap-1.5", short && "grid-cols-2")} role="group">
      {options.map((option, index) => {
        const chosen = picked.includes(index);
        const right = revealed && answers.includes(index);
        const wrong = revealed && chosen && !right;
        return (
          <button
            aria-pressed={chosen}
            className={cn(tile, "flex min-h-11 items-center gap-2.5", right ? good : wrong ? bad : revealed ? "border-transparent bg-surface-raised opacity-60" : chosen ? on : idle)}
            disabled={revealed}
            key={index}
            onClick={() => onPick(index)}
            type="button"
          >
            <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center font-mono text-xs transition-colors duration-[var(--motion-control)]", right ? "text-sm text-positive-ink" : wrong ? "text-sm text-danger-ink" : chosen ? "font-semibold text-accent-ink" : "text-ink-muted")}>
              {right ? <Check className="mark-in" key="right" weight="bold" /> : wrong ? <X className="mark-in" key="wrong" weight="bold" /> : multiple && chosen ? <Check className="mark-in" key="on" weight="bold" /> : String.fromCharCode(65 + index)}
            </span>
            <span className={cn("min-w-0 flex-1 leading-snug", latin(option) && "font-latin")} lang={latin(option) ? "en" : undefined}>{option}</span>
          </button>
        );
      })}
    </div>
  );
}

function Typed({ step, value, revealed, onChange, autoFocus }: Props<"input">) {
  const right = revealed && isRight(step, value);
  return (
    <Input
      aria-label="你的答案"
      autoCapitalize="off"
      autoComplete="off"
      autoCorrect="off"
      autoFocus={autoFocus}
      className={cn("h-14 font-latin text-lg transition-colors duration-[var(--motion-control)]", revealed && (right ? good : bad))}
      disabled={revealed}
      enterKeyHint="done"
      lang="en"
      onChange={(event) => onChange(event.target.value || null)}
      spellCheck={false}
      value={typeof value === "string" ? value : ""}
    />
  );
}

function Order({ step, value, revealed, onChange }: Props<"order">) {
  const line = Array.isArray(value) ? value : [];
  // One piece is one element in both places, so it travels between them.
  const group = useId();
  const reduced = useReducedMotion();
  const move = { layout: "position" as const, transition: reduced ? { duration: 0 } : timing("control", "move") };
  const left = step.pieces.map((_, index) => index).filter((index) => !line.includes(index));
  const place = (next: number[]) => onChange(next.length ? next : null);
  return (
    <div className="grid gap-3">
      <div aria-label="你排的順序" className="flex min-h-16 flex-wrap content-start gap-2 rounded-tile border border-dashed border-line p-2" role="list">
        {line.map((index, at) => (
          <motion.button
            className={cn(chip, revealed ? (step.order[at] === index ? good : bad) : cn(on, "active:scale-[var(--motion-press-scale)]"))}
            disabled={revealed}
            key={index}
            {...move}
            lang="en"
            layoutId={`${group}-${index}`}
            onClick={() => place(line.filter((other) => other !== index))}
            role="listitem"
            type="button"
          >
            {step.pieces[index]}
          </motion.button>
        ))}
      </div>
      {revealed || !left.length ? null : (
        <div aria-label="還沒排的片段" className="flex flex-wrap gap-2" role="group">
          {left.map((index) => (
            <motion.button className={cn(chip, idle)} key={index} {...move} lang="en" layoutId={`${group}-${index}`} onClick={() => place([...line, index])} type="button">
              {step.pieces[index]}
            </motion.button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Gives `at` what was picked and takes it from whoever had it; all open again is no answer. */
const assign = (current: number[], at: number, picked: number, unique: boolean) => {
  const next = current.map((value, index) => (index === at ? picked : unique && picked !== -1 && value === picked ? -1 : value));
  return next.every((value) => value === -1) ? null : next;
};
const filled = (value: Choice | null | undefined, length: number) => (Array.isArray(value) && value.length === length ? value : Array.from({ length }, () => -1));

function Match({ step, value, revealed, onChange }: Props<"match">) {
  const pairs = filled(value, step.left.length);
  const [active, setActive] = useState(() => Math.max(0, pairs.indexOf(-1)));
  const pick = (right: number) => {
    const next = assign(pairs, active, right, true);
    onChange(next);
    const open = (next ?? []).findIndex((entry) => entry === -1);
    if (open !== -1) setActive(open);
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <div aria-label="左欄" className="grid auto-rows-fr gap-2" role="group">
        {step.left.map((text, index) => {
          const right = revealed && pairs[index] === step.match[index];
          return (
            <button
              aria-pressed={!revealed && active === index}
              className={cn(tile, "flex min-h-14 items-center gap-2", revealed ? (right ? good : bad) : active === index ? on : idle)}
              disabled={revealed}
              key={index}
              onClick={() => setActive(index)}
              type="button"
            >
              <span aria-hidden className="w-4 shrink-0 text-center font-latin text-xs font-semibold text-ink-muted">{index + 1}</span>
              <span className={cn("min-w-0 flex-1 break-words", latin(text) && "font-latin")} lang={latin(text) ? "en" : undefined}>{text}</span>
            </button>
          );
        })}
      </div>
      <div aria-label="右欄" className="grid auto-rows-fr gap-2" role="group">
        {step.right.map((text, index) => {
          const owner = pairs.indexOf(index);
          const truth = step.match.indexOf(index);
          return (
            <button className={cn(tile, "flex min-h-14 items-center gap-2", owner === -1 || revealed ? idle : "border-contrast/40 bg-surface-pressed")} disabled={revealed} key={index} onClick={() => pick(index)} type="button">
              <span className={cn("min-w-0 flex-1 break-words", latin(text) && "font-latin")} lang={latin(text) ? "en" : undefined}>{text}</span>
              {revealed ? <span aria-label={`正確是第 ${truth + 1} 項`} className="shrink-0 font-latin text-xs font-semibold text-positive-ink">{truth + 1}</span>
                : owner === -1 ? null : <span aria-label={`配給第 ${owner + 1} 項`} className="mark-in grid size-6 shrink-0 place-items-center rounded-full bg-contrast font-latin text-xs font-semibold text-on-contrast" key={owner}>{owner + 1}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Spot({ step, value, revealed, onChange }: Props<"spot">) {
  return (
    <p aria-label="點出有錯的地方" className="font-latin text-lg leading-[2.2]" lang="en" role="group">
      {step.segments.map((segment, index) => {
        const right = revealed && index === step.answer;
        const wrong = revealed && value === index && !right;
        return (
          <span key={index}>
            <button
              aria-pressed={value === index}
              className={cn("rounded-chip border-b-2 px-1.5 py-1 text-left", moving, right ? "border-positive bg-positive/12 text-positive-ink" : wrong ? "border-danger bg-danger/12 text-danger-ink" : value === index ? on : "border-line hover:bg-surface-raised")}
              disabled={revealed}
              onClick={() => onChange(index)}
              type="button"
            >
              {segment}
            </button>{" "}
          </span>
        );
      })}
    </p>
  );
}

function SortEntry({ index, text, state, active, disabled, onPick }: { index: number; text: string; state?: "good" | "bad"; active: boolean; disabled: boolean; onPick: () => void }) {
  const { ref, isDragging } = useDraggable({ id: `entry-${index}`, data: { index, instant: true }, disabled });
  return (
    <button aria-pressed={active} className={cn(chip, "touch-none", state === "good" ? good : state === "bad" ? bad : active ? on : idle, isDragging && "z-10 shadow-float")} disabled={disabled} lang={latin(text) ? "en" : undefined} onClick={onPick} ref={ref} type="button">
      {text}
    </button>
  );
}

function SortGroup({ index, name, disabled, onPick, children }: { index: number; name: string; disabled: boolean; onPick: () => void; children: React.ReactNode }) {
  const { ref, isDropTarget } = useDroppable({ id: `group-${index}`, data: { group: index }, disabled });
  return (
    <div className={cn("grid content-start gap-2 rounded-tile border border-dashed p-2 transition-colors duration-[var(--motion-control)]", isDropTarget ? on : "border-line")} ref={ref}>
      <button className={cn("min-h-9 rounded-chip px-1.5 text-left text-sm font-semibold", moving, !disabled && "hover:bg-surface-raised")} disabled={disabled} onClick={onPick} type="button">{name}</button>
      <div className="flex min-h-10 flex-wrap content-start gap-1.5">{children}</div>
    </div>
  );
}

function Sort({ step, value, revealed, onChange }: Props<"sort">) {
  const places = filled(value, step.entries.length);
  const [active, setActive] = useState(() => Math.max(0, places.indexOf(-1)));
  const put = (entry: number, group: number) => {
    const next = assign(places, entry, group, false);
    onChange(next);
    const open = (next ?? places.map(() => -1)).findIndex((place) => place === -1);
    if (open !== -1) setActive(open);
  };
  // Once checked, every entry stands in the group it belongs to; its colour says whether it was put there.
  const shown = revealed ? step.sort : places;
  const entries = (group: number) => step.entries.map((text, index) => ({ text, index })).filter(({ index }) => shown[index] === group).map(({ text, index }) => (
    <SortEntry active={!revealed && active === index} disabled={revealed} index={index} key={index} onPick={() => setActive(index)} state={revealed ? (places[index] === group ? "good" : "bad") : undefined} text={text} />
  ));
  const waiting = entries(-1);
  return (
    <DragDropProvider
      onDragEnd={({ canceled, operation: { source, target } }) => {
        if (!canceled && source && target) put(source.data.index as number, target.data.group as number);
      }}
      sensors={DRAG_SENSORS}
    >
      <div className="grid gap-3">
        {waiting.length ? <div aria-label="還沒分的項目" className="flex flex-wrap gap-1.5" role="group">{waiting}</div> : null}
        <div className={cn("grid gap-2", step.groups.length === 3 ? "sm:grid-cols-3" : "grid-cols-2")}>
          {step.groups.map((name, index) => <SortGroup disabled={revealed} index={index} key={index} name={name} onPick={() => put(active, index)}>{entries(index)}</SortGroup>)}
        </div>
      </div>
    </DragDropProvider>
  );
}

function Write({ step, value, revealed, onChange, autoFocus }: Props<"write">) {
  const text = isWritten(value) ? value.text : "";
  const words = countEnglishWords(text);
  const long = (step.minWords ?? 0) > 40;
  return (
    <div className="grid gap-1.5">
      <Textarea
        aria-label="你的答案"
        autoFocus={autoFocus}
        className={cn("font-latin text-[1.0625rem] leading-relaxed", long ? "min-h-56" : "min-h-28")}
        lang="en"
        maxLength={6000}
        onChange={(event) => onChange(event.target.value ? { text: event.target.value, score: null } : null)}
        readOnly={revealed}
        spellCheck={false}
        value={text}
      />
      {step.minWords ? <p className={cn("justify-self-end font-latin text-sm tabular-nums", words < step.minWords ? "text-ink-muted" : "text-positive-ink")}>{words} / {step.minWords} 字</p> : null}
    </div>
  );
}

export function Answer({ step, ...rest }: AnswerProps) {
  const { value, revealed, onChange } = rest;
  if (!isCustomStep(step) || step.mode === "single")
    return <Options answers={[step.answer]} onPick={onChange} options={step.options} picked={typeof value === "number" ? [value] : []} revealed={revealed} />;
  switch (step.mode) {
    case "multiple": {
      const picked = Array.isArray(value) ? value : [];
      const toggle = (index: number) => {
        const next = picked.includes(index) ? picked.filter((other) => other !== index) : [...picked, index].sort((a, b) => a - b);
        onChange(next.length ? next : null);
      };
      return <Options answers={step.answers} multiple onPick={toggle} options={step.options} picked={picked} revealed={revealed} />;
    }
    case "input": return <Typed step={step} {...rest} />;
    case "order": return <Order step={step} {...rest} />;
    case "match": return <Match step={step} {...rest} />;
    case "spot": return <Spot step={step} {...rest} />;
    case "sort": return <Sort step={step} {...rest} />;
    case "write": return <Write step={step} {...rest} />;
  }
}
