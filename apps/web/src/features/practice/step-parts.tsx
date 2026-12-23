import { Check, Circle, X } from "@phosphor-icons/react";
import { Button, cn } from "design-kit";
import { isCustomStep, isWritten, type Choice, type CustomStep } from "@/domain/custom";
import type { Step } from "@/domain/practice";
import { latinProps } from "./review";

/** A typed answer that was not accepted: what is, and a way to say it was right after all. */
export function TypedVerdict({ step, value, right, onAccept }: { step: Step | CustomStep; value: Choice | null | undefined; right: boolean; onAccept?: () => void }) {
  if (!isCustomStep(step) || step.mode !== "input" || right) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-[0.9375rem]">正確答案是 <span className="font-latin font-semibold text-positive-ink" lang="en">{step.accepted.join(" / ")}</span></p>
      {typeof value === "string" && onAccept ? <Button onClick={onAccept} size="sm" variant="ghost">我其實答對了</Button> : null}
    </div>
  );
}

/** What a written answer is compared with. */
export function Reference({ step }: { step: Extract<CustomStep, { mode: "write" }> }) {
  return (
    <div className="grid gap-2.5 rounded-[1rem] bg-surface-raised px-3.5 py-3">
      {step.reference.map((text, index) => (
        <p className="whitespace-pre-line text-[1.0625rem] leading-relaxed" key={index}><span {...latinProps(text)}>{text}</span></p>
      ))}
      {step.rubric?.length ? <ul className="grid list-disc gap-1 border-t border-line pl-5 pt-2.5 text-[0.9375rem] leading-relaxed text-ink-muted marker:text-ink-faint">{step.rubric.map((point) => <li key={point}>{point}</li>)}</ul> : null}
    </div>
  );
}

const SCORES = [
  { score: 0, label: "不對", icon: X, tone: "text-danger-ink" },
  { score: 0.5, label: "差一點", icon: Circle, tone: "text-ink-muted" },
  { score: 1, label: "寫對了", icon: Check, tone: "text-positive-ink" },
];

/** The bands an official 英文作文 is marked in, each scored at its middle. */
const BANDS = [
  { label: "劣", range: "0–4", score: 0.1 },
  { label: "差", range: "5–9", score: 0.35 },
  { label: "可", range: "10–14", score: 0.6 },
  { label: "優", range: "15–18", score: 0.825 },
  { label: "特優", range: "19–20", score: 0.975 },
];

/** The learner's own score for a written answer; an essay is scored in the official bands. */
export function SelfScore({ value, onScore, essay = false, large = false }: { value: Choice | null | undefined; onScore?: (score: number) => void; essay?: boolean; large?: boolean }) {
  if (!isWritten(value)) return null;
  if (essay) return (
    <div aria-label="幫自己的作文評分" className="grid grid-cols-5 gap-1.5" role="group">
      {BANDS.map(({ label, range, score }) => (
        <Button aria-label={`${label}，${range} 分`} aria-pressed={value.score === score} className={cn("h-14 flex-col gap-0 rounded-[1.125rem] px-1", value.score === score && "border-contrast bg-accent-soft")} disabled={!onScore} key={score} onClick={() => onScore?.(score)}>
          <span>{label}</span><span className="font-latin text-xs text-ink-muted">{range}</span>
        </Button>
      ))}
    </div>
  );
  return (
    <div aria-label="幫自己的答案評分" className="grid grid-cols-3 gap-2" role="group">
      {SCORES.map(({ score, label, icon: Icon, tone }) => (
        <Button aria-pressed={value.score === score} className={cn("px-2", large && "h-14 rounded-[1.125rem]", value.score === score && "border-contrast bg-accent-soft")} disabled={!onScore} key={score} onClick={() => onScore?.(score)} size="md">
          <Icon className={tone} weight="bold" />{label}
        </Button>
      ))}
    </div>
  );
}
