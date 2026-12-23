import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { ArrowCounterClockwise, ArrowRight, CopySimple } from "@phosphor-icons/react";
import { AppLink, Button, cn } from "design-kit";
import { toast } from "sonner";
import { keepRound } from "@/data/history";
import { clearRound } from "@/data/round-store";
import { isCustomStep, isWritten } from "@/domain/custom";
import { clock, examScore } from "@/domain/exam";
import type { PracticeItem } from "@/domain/practice";
import { result, scoreWritten, toRecord, type Round } from "@/domain/round";
import { gradingPrompt } from "@/domain/agent-examples";
import { ScrollMore } from "@/ui/scroll-more";
import { MarksContext, RoundReview, ScoreCard, duration, kindLabel } from "./review";
import { Reference, SelfScore } from "./step-parts";

export function Results({ round, onAgain, update }: { round: Round; onAgain: (items: PracticeItem[]) => void; update: (change: (round: Round) => Round) => void }) {
  const outcome = useMemo(() => result(round), [round]);
  const exam = useMemo(() => (round.exam ? examScore(round) : null), [round]);
  const { marked } = useContext(MarksContext);
  const page = useRef<HTMLDivElement>(null);
  const [endedAt] = useState(() => Date.now());
  useEffect(() => {
    // The round goes into the history with the stars and scores it ended with.
    keepRound(toRecord(round, new Date(endedAt)));
    clearRound();
  }, [round, endedAt]);
  const written = round.items.flatMap((item, card) => item.steps.flatMap((step, at) => {
    const choice = round.choices[card]?.[at];
    return isCustomStep(step) && step.mode === "write" && isWritten(choice) ? [{ item, step, card, at, choice }] : [];
  }));
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success("已複製，貼給 AI 就會幫你改"); }
    catch { toast.error("這個瀏覽器不讓網頁複製文字"); }
  };
  return (
    <div className="relative min-h-0 flex-1">
      <div className="h-full overflow-y-auto overscroll-contain" ref={page}>
        <div className="mx-auto grid w-full max-w-xl content-start gap-3 px-3 pb-[calc(var(--safe-bottom)+2.5rem)] pt-[calc(var(--safe-top)+1rem)] md:pt-[calc(var(--safe-top)+2.5rem)]">
          <ScoreCard
            correct={outcome.correct}
            label={outcome.waiting ? `還有 ${outcome.waiting} 題要自己評分` : exam ? "模擬考" : "這一輪完成了"}
            marked={marked.length}
            points={exam ?? undefined}
            time={round.exam ? clock(round.exam.spent) : duration(round.startedAt, endedAt)}
            total={outcome.total}
            waiting={outcome.waiting}
          >
            <div className="grid grid-cols-[1.4fr_1fr] gap-2">
              {outcome.missed.length ? (
                <Button className="bg-canvas text-ink hover:bg-canvas/90" onClick={() => onAgain(outcome.missed)} size="lg"><ArrowCounterClockwise weight="bold" />再練錯的 {outcome.missed.length} 題</Button>
              ) : null}
              <Button asChild className={cn(outcome.missed.length ? "bg-canvas/12 text-canvas hover:bg-canvas/20" : "col-span-2 bg-canvas text-ink hover:bg-canvas/90")} size="lg"><AppLink href="/app">完成<ArrowRight weight="bold" /></AppLink></Button>
            </div>
          </ScoreCard>
          {written.map(({ item, step, card, at, choice }) => (
            <section className="grid gap-3 rounded-[1.5rem] bg-surface p-4" key={`${card}-${at}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-ink-muted">{kindLabel(item)}</p>
                <Button onClick={() => void copy(gradingPrompt(item, step, choice.text))} size="sm" variant="ghost"><CopySimple weight="bold" />請 AI 改</Button>
              </div>
              <p className="font-semibold leading-relaxed">{step.prompt}</p>
              <p className="whitespace-pre-line font-latin text-[1.0625rem] leading-relaxed" lang="en">{choice.text}</p>
              <Reference step={step} />
              <SelfScore essay={item.kind === "writing"} onScore={(score) => update((current) => scoreWritten(current, card, at, score))} value={choice} />
            </section>
          ))}
          <RoundReview choices={round.choices} items={round.items} marked={marked} written={false} />
        </div>
      </div>
      <ScrollMore className="absolute bottom-[calc(var(--safe-bottom)+1rem)] left-1/2 -translate-x-1/2" target={page} />
    </div>
  );
}
