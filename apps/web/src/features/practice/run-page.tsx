import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useIsPresent } from "motion/react";
import { CaretLeft, X } from "@phosphor-icons/react";
import { calendarDay, normalizeWord } from "@lexiro/contract";
import { AppLink, Button, HeaderButton, ProgressBar, StepSlide, cn } from "design-kit";
import { recordAnswer } from "@/data/learning";
import { usePrefs } from "@/data/queries";
import { loadRound, saveRound } from "@/data/round-store";
import { isComplete, isCustomStep, isRight, type Choice } from "@/domain/custom";
import { acceptTyped, advance, check, choose, currentStep, fill, finished, isPaper, lookBack, needsScore, newAnswers, newRound, openSteps, resume, scoreWritten, type Round } from "@/domain/round";
import { useScreen } from "@/ui/screen";
import { useDocumentTitle } from "@/ui/title";
import { ExamCard } from "./exam-card";
import { Paper, openLabel } from "./paper";
import { Results } from "./results";
import { MarksContext, useSetWords } from "./review";
import { StepCard } from "./step-card";
import { SelfScore } from "./step-parts";

/** How long a right answer stays before the round goes on by itself. */
const AUTO_NEXT_MS = 900;

const open = () => { const round = loadRound(); return round && resume(round); };

export default function RunPage() {
  const navigate = useNavigate();
  const [round, setRound] = useState<Round | null>(open);
  const latest = useRef(round);
  useDocumentTitle(round?.exam ? "模擬考" : "練習");
  useEffect(() => {
    if (!round) navigate("/app/practice", { replace: true });
  }, [round, navigate]);
  // A round this page starts itself; after that, every change saves it.
  const id = round?.id;
  useEffect(() => { if (latest.current && !finished(latest.current)) saveRound(latest.current); }, [id]);
  // Answers are recorded from the latest round outside the state update, which must stay pure.
  useLayoutEffect(() => { latest.current = round; }, [round]);
  const update = useCallback((change: (round: Round) => Round) => {
    const before = latest.current;
    if (!before) return;
    const after = change(before);
    if (after === before) return;
    const day = calendarDay(new Date());
    for (const answer of newAnswers(before, after)) recordAnswer({ ...answer, day });
    latest.current = after;
    // Saved here, not in an effect, so what changes while the page is leaving is kept too.
    if (!finished(after)) saveRound(after);
    setRound(after);
  }, []);
  const words = useSetWords(round?.setIds ?? []);
  const mark = useCallback((word: string, on: boolean) => update((current) => {
    const rest = (current.marked ?? []).filter((entry) => normalizeWord(entry) !== normalizeWord(word));
    return { ...current, marked: on ? [...rest, word] : rest };
  }), [update]);
  const marks = useMemo(() => ({ words, marked: round?.marked ?? [], mark }), [words, round?.marked, mark]);
  if (!round) return null;
  return (
    <MarksContext.Provider value={marks}>
      <StepSlide className="absolute inset-0 flex flex-col" direction={1} step={`${round.id}:${finished(round)}`}>
        {finished(round) ? <Results onAgain={(items) => setRound(newRound(items, round.setIds, { check: round.check }))} round={round} update={update} />
          : round.exam ? <ExamCard round={round} update={update} />
            : <PracticeCard round={round} update={update} />}
      </StepSlide>
    </MarksContext.Provider>
  );
}

function PracticeCard({ round: live, update }: { round: Round; update: (change: (round: Round) => Round) => void }) {
  const autoNext = usePrefs().data?.autoNext ?? false;
  // Answered cards can be looked at again, as they were answered.
  const [back, setBack] = useState(0);
  const [looked, setLooked] = useState(0);
  const past = lookBack(live, back);
  const paper = isPaper(past.items[past.index]);
  const round = back && paper ? { ...past, step: looked } : past;
  const item = round.items[round.index];
  const step = currentStep(round)!;
  const value = round.choices[round.index]?.[round.step];
  const first = round.index === 0 && (paper || round.step === 0);
  const goBack = () => { if (!first) { setBack(back + 1); setLooked(0); } };
  const next = () => { if (back) { setBack(back - 1); setLooked(0); } else update(advance); };
  const options = isCustomStep(step) ? (step.mode === "single" ? step.options : []) : step.options;
  const tapped = !isCustomStep(step) || step.mode === "single";
  const complete = paper ? openSteps(round).length === 0 : isComplete(step, value);
  const written = !paper && isCustomStep(step) && step.mode === "write";
  const waiting = needsScore(round);
  const enter = () => { if (round.revealed) { if (!waiting) next(); } else if (complete) update(check); };

  const { active } = useScreen();
  const present = useIsPresent();
  const onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (event.metaKey || event.ctrlKey || event.altKey || target.closest("textarea,[role=dialog]")) return;
    if (event.key === "Enter" && !target.closest("button,a")) { event.preventDefault(); enter(); return; }
    if (target.closest("input")) return;
    if (event.key === "ArrowLeft") { event.preventDefault(); goBack(); return; }
    if (round.revealed) { if ((event.key === " " && !target.closest("button,a")) || event.key === "ArrowRight") { event.preventDefault(); if (!waiting) next(); } return; }
    const number = Number(event.key);
    if (number >= 1 && number <= options.length) update((current) => choose(current, number - 1));
  };
  const keys = useRef(onKey);
  useEffect(() => { keys.current = onKey; });
  useEffect(() => {
    // A passage has keys of its own.
    if (!active || !present || paper) return;
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [active, present, paper]);

  const goesOn = autoNext && !back && !paper && live.revealed && isRight(step, value);
  useEffect(() => {
    if (!goesOn || !active) return;
    const timer = setTimeout(() => update(advance), AUTO_NEXT_MS);
    return () => clearTimeout(timer);
  }, [goesOn, active, live.index, live.step, update]);

  // Looking back brings the card in from the other side.
  const [place, setPlace] = useState({ index: round.index, back: false });
  if (place.index !== round.index) setPlace({ index: round.index, back: round.index < place.index });
  const last = !back && round.index + 1 === round.items.length && (paper || round.step + 1 === item.steps.length);
  const footer = written && round.revealed && !back ? (
    <div className="content-in shrink-0 max-md:pt-2">
      <SelfScore essay={item.kind === "writing"} large onScore={(score) => update((current) => advance(scoreWritten(current, current.index, current.step, score)))} value={value} />
      {value ? null : <NextButton last={last} onClick={next} />}
    </div>
  ) : round.revealed ? (
    <div className={cn("content-in shrink-0", !paper && "max-md:pt-2")}>
      {paper && waiting ? <Button className="h-14 w-full rounded-[1.125rem]" disabled size="lg">先幫自己寫的答案評分</Button> : <NextButton last={last} onClick={next} />}
    </div>
  ) : paper || !tapped ? (
    <div className={cn("shrink-0", !paper && "max-md:pt-2")}>
      <Button className="h-14 w-full rounded-[1.125rem]" disabled={!complete} onClick={() => update(check)} size="lg" variant="solid">{paper ? openLabel(round) : "確認"}</Button>
    </div>
  ) : null;
  return (
    // The round sits still on the screen; the question and answers scroll only when they are longer than it.
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col overscroll-none px-3 pb-[max(0.75rem,var(--safe-bottom))] pt-[calc(var(--safe-top)+0.5rem)] md:max-w-6xl md:px-6 md:pt-[calc(var(--safe-top)+1rem)]">
      <header className="flex items-center gap-3 px-1">
        <HeaderButton aria-label="離開練習（進度會保留）" asChild><AppLink back href="/app/practice"><X weight="bold" /></AppLink></HeaderButton>
        <HeaderButton aria-label="上一題" disabled={first} onClick={goBack}><CaretLeft weight="bold" /></HeaderButton>
        <ProgressBar className="flex-1" label="練習進度" value={(round.index + (round.revealed ? 1 : 0)) / round.items.length} />
        <span className="font-latin text-sm tabular-nums text-ink-muted">{round.index + 1} / {round.items.length}</span>
        <Button className={cn(round.revealed && "pointer-events-none opacity-0")} inert={round.revealed} onClick={() => update(check)} size="sm" variant="secondary">看答案</Button>
      </header>
      <StepSlide className="mx-[calc(50%-50vw)] flex min-h-0 flex-1 flex-col" direction={place.back ? -1 : 1} step={round.index}>
        <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col px-3 pt-3 md:max-w-6xl md:gap-2 md:px-6 md:pt-4">
          {paper ? (
              <Paper footer={footer} frozen={back > 0} onEnter={enter} round={round} update={back ? (change) => setLooked(change(round).step) : update} />
          ) : (
            <StepCard
              at={round.step}
              footer={footer}
              item={item}
              onAccept={back ? undefined : () => update(acceptTyped)}
              onChange={(choice: Choice | null) => update((current) => fill(current, current.step, choice))}
              onPick={(choice) => update((current) => choose(current, choice))}
              revealed={round.revealed}
              step={step}
              value={value}
            />
          )}
        </div>
      </StepSlide>
    </div>
  );
}

function NextButton({ last, onClick }: { last: boolean; onClick: () => void }) {
  return (
    <Button autoFocus className="h-14 w-full rounded-[1.125rem]" onClick={onClick} size="lg" variant="solid">
      {last ? "看結果" : "下一題"}
      <kbd className="hidden rounded-[0.3rem] bg-canvas/15 px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium md:inline">Enter</kbd>
    </Button>
  );
}
