import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useQueries } from "@tanstack/react-query";
import { Check, Play } from "@phosphor-icons/react";
import type { PracticeTask } from "@lexiro/contract";
import { AppLink, Button, EmptyState, ListGroup, Panel, Reveal, Segmented, cn, useLast } from "design-kit";
import { useLearning } from "@/data/learning";
import { setQuery, useLibrary, usePrefs } from "@/data/queries";
import { clearRound, saveRound, useSavedRound } from "@/data/round-store";
import { TASK_HINTS, TASK_LABELS } from "@/domain/labels";
import { availableTasks, buildRound, hasPractisableRelations, roundCapacity, type Focus } from "@/domain/practice";
import { newRound } from "@/domain/round";
import { orderedSets } from "@/features/library/library-page";
import { BottomBar, Page } from "@/ui/page";
import { useScreen } from "@/ui/screen";
import { SetIcon } from "@/ui/set-icon";

const AMOUNTS: readonly string[] = ["10", "20", "30", "50"];

export default function SetupPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const library = useLibrary();
  const prefs = usePrefs();
  const { learning } = useLearning();
  const saved = useSavedRound();
  const unfinished = useLast(saved);
  // The round just started shows up here only once it covers this page.
  const { active } = useScreen();
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (active) return;
    const covered = setTimeout(() => setStarting(false), 700);
    return () => { clearTimeout(covered); setStarting(false); };
  }, [active]);
  const sets = orderedSets(library.data?.sets ?? []).filter((set) => set.wordCount > 0);
  // Opened from a set: practise that set; no second pick.
  const [fromSets] = useState(() => params.getAll("set"));
  const [chosen, setChosen] = useState<string[]>(fromSets);
  const back = fromSets.length === 1 ? { href: `/app/sets/${fromSets[0]}`, label: "回到單字集" } : { href: "/app", label: "回到今天" };
  const [tasks, setTasks] = useState<PracticeTask[]>(() => (params.getAll("task") as PracticeTask[]));
  const [focus, setFocus] = useState<Focus>(() => {
    const asked = params.get("focus");
    return asked === "weak" || asked === "starred" ? asked : "all";
  });
  const [includeRelations, setIncludeRelations] = useState(false);
  // "all" is every card the round can hold; a number past that is not offered.
  const [amount, setAmount] = useState(() => (params.get("amount") === "all" ? "all" : ""));
  const [error, setError] = useState("");
  // With nothing chosen yet, the round draws from every set.
  const ids = chosen.length ? chosen : sets.map((set) => set.id);
  const contents = useQueries({
    queries: ids.map((id) => setQuery(id, true)),
  });
  const loaded = contents.every((query) => query.data);
  // useQueries hands back a new array every render; key the derived data on
  // what was fetched, or the effect below re-runs every render and never settles.
  const stamp = contents.map((query) => query.dataUpdatedAt).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => contents.flatMap((query) => (query.data ? [query.data] : [])), [stamp]);
  const available = useMemo(() => (loaded ? availableTasks(data) : []), [loaded, data]);
  useEffect(() => {
    if (!available.length) return;
    setTasks((current) => {
      const kept = current.filter((task) => available.includes(task));
      if (kept.length && kept.length === current.length) return current;
      return kept.length ? kept : [available[0]];
    });
  }, [available]);
  const hasRelations = useMemo(() => (loaded ? hasPractisableRelations(data) : false), [loaded, data]);
  const hasWordTask = tasks.includes("meaning") || tasks.includes("reverse");
  const capacity = useMemo(() => (loaded && tasks.length ? roundCapacity({ contents: data, tasks, focus, learning, includeRelations: hasRelations && includeRelations }) : null), [loaded, data, tasks, focus, learning, hasRelations, includeRelations]);
  const offered = capacity === null ? AMOUNTS : AMOUNTS.filter((value) => Number(value) < capacity);
  const wanted = amount || AMOUNTS.find((value) => Number(value) >= (prefs.data?.practiceSize ?? 20)) || "all";
  const size = offered.includes(wanted) ? wanted : "all";
  const empty = capacity === 0 ? (focus === "starred" ? "選的單字集裡沒有標星的單字。" : "這些題型在選的單字集裡沒有可以出的題目。") : "";

  if (library.data && !sets.length)
    return (
      <Page back={{ href: "/app", label: "回到今天" }} title="練習">
        <EmptyState action={<Button asChild variant="primary"><AppLink href="/app/library">去加單字</AppLink></Button>} description="先在單字集裡加一些單字，就能開始練習。" title="還沒有可以練習的單字" />
      </Page>
    );
  const toggleSet = (id: string) => {
    setError("");
    setChosen((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  };
  const toggleTask = (task: PracticeTask) => {
    setError("");
    setTasks((current) => (current.includes(task) ? (current.length > 1 ? current.filter((value) => value !== task) : current) : [...current, task]));
  };
  const start = () => {
    const items = buildRound({ contents: data, tasks, amount: size === "all" ? Infinity : Number(size), focus, learning, includeRelations: hasRelations && includeRelations });
    if (!items.length) return setError(focus === "starred" ? "選的單字集裡沒有標星的單字。" : "這些題型在選的單字集裡沒有可以出的題目。");
    if (!saved) setStarting(true);
    saveRound(newRound(items, ids));
    navigate("/app/practice/run");
  };
  return (
    <Page back={back} title="練習">
      <Reveal gap="1.5rem" open={saved !== null && !starting}>
        <Panel className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">有一輪還沒做完</p>
            <p className="text-sm text-ink-muted">{unfinished ? `做到第 ${Math.min(unfinished.index + 1, unfinished.items.length)} / ${unfinished.items.length} 題` : null}</p>
          </div>
          <Button onClick={clearRound} variant="ghost">捨棄</Button>
          <Button asChild variant="primary"><AppLink href="/app/practice/run">繼續</AppLink></Button>
        </Panel>
      </Reveal>
      {fromSets.length ? (
        <ListGroup title="單字集">
          {sets.filter((set) => fromSets.includes(set.id)).map((set) => (
            <li className="flex min-h-14 items-center gap-3.5 px-4 py-2.5" key={set.id}>
              <SetIcon className="size-9 [&_svg]:size-5" icon={set.icon} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{set.name}</span>
                <span className="block text-[0.8125rem] text-ink-muted">{set.wordCount} 個單字{set.questionCount ? ` · ${set.questionCount} 題` : ""}</span>
              </span>
            </li>
          ))}
        </ListGroup>
      ) : <ListGroup footer={chosen.length ? undefined : "沒有選的話，會從所有單字集出題。"} title="單字集">
        {sets.map((set) => {
          const on = chosen.includes(set.id);
          return (
            <li key={set.id}>
              <button aria-pressed={on} className="flex min-h-14 w-full items-center gap-3.5 px-4 py-2.5 text-left outline-none transition-colors duration-[var(--motion-control)] hover:bg-surface-raised active:bg-surface-pressed focus-visible:bg-surface-raised" onClick={() => toggleSet(set.id)} type="button">
                <SetIcon className="size-9 [&_svg]:size-5" icon={set.icon} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{set.name}</span>
                  <span className="block text-[0.8125rem] text-ink-muted">{set.wordCount} 個單字{set.questionCount ? ` · ${set.questionCount} 題` : ""}</span>
                </span>
                <span aria-hidden className={cn("grid size-6 place-items-center rounded-full border-2 transition-colors", on ? "border-contrast bg-contrast text-on-contrast" : "border-ink-faint/50")}>
                  {on ? <Check className="mark-in size-3.5" weight="bold" /> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ListGroup>}
      {loaded ? (
        <ListGroup title="題型">
          {available.map((task) => {
            const on = tasks.includes(task);
            return (
              <li key={task}>
                <button
                  aria-pressed={on}
                  className={cn(
                    "flex min-h-14 w-full items-center gap-3.5 px-4 py-2.5 text-left outline-none transition-colors duration-[var(--motion-control)] hover:bg-surface-raised active:bg-surface-pressed focus-visible:bg-surface-raised",
                    on && "bg-accent-soft/35 hover:bg-accent-soft/50",
                  )}
                  onClick={() => toggleTask(task)}
                  type="button"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{TASK_LABELS[task]}</span>
                    <span className="block text-[0.8125rem] text-ink-muted">{TASK_HINTS[task]}</span>
                  </span>
                  <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-[var(--motion-control)]", on ? "border-contrast bg-contrast text-on-contrast" : "border-ink-faint/50")}>
                    {on ? <Check className="mark-in size-3.5" weight="bold" /> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ListGroup>
      ) : (
        <section className="grid gap-2">
          <h2 className="px-1 text-[0.8125rem] font-medium text-ink-muted">題型</h2>
          <p className="px-1 text-sm text-ink-faint">正在讀取單字集…</p>
        </section>
      )}
      {hasRelations && hasWordTask ? (
        <ListGroup title="範圍">
          <li>
            <button
              aria-pressed={includeRelations}
              className={cn(
                "flex min-h-14 w-full items-center gap-3.5 px-4 py-2.5 text-left outline-none transition-colors duration-[var(--motion-control)] hover:bg-surface-raised active:bg-surface-pressed focus-visible:bg-surface-raised",
                includeRelations && "bg-accent-soft/35 hover:bg-accent-soft/50",
              )}
              onClick={() => { setIncludeRelations((on) => !on); setError(""); }}
              type="button"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium">包含衍生字與片語</span>
                <span className="block text-[0.8125rem] text-ink-muted">把主單字底下的衍生字和片語一起加入單字測驗</span>
              </span>
              <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-[var(--motion-control)]", includeRelations ? "border-contrast bg-contrast text-on-contrast" : "border-ink-faint/50")}>
                {includeRelations ? <Check className="mark-in size-3.5" weight="bold" /> : null}
              </span>
            </button>
          </li>
        </ListGroup>
      ) : null}
      <section className="grid gap-2">
        <h2 className="px-1 text-[0.8125rem] font-medium text-ink-muted">出題方式</h2>
        <Segmented label="出題方式" onChange={(next) => { setFocus(next); setError(""); }} options={[{ value: "all", label: "隨機" }, { value: "weak", label: "不熟的優先" }, { value: "starred", label: "只練標星" }]} value={focus} />
      </section>
      <section className="grid gap-2">
        <h2 className="px-1 text-[0.8125rem] font-medium text-ink-muted">題數</h2>
        <Segmented
          disabled={!capacity}
          label="題數"
          onChange={setAmount}
          options={[...offered.map((value) => ({ value, label: value })), { value: "all", label: capacity ? `全部 ${capacity}` : "全部" }]}
          value={size}
        />
      </section>
      {error || empty ? <p className="message-in px-1 text-sm text-danger" role="alert">{error || empty}</p> : null}
      <BottomBar className="md:justify-self-start"><Button className="w-full shadow-[var(--elevation-glass)] md:w-auto" disabled={!capacity} onClick={start} size="lg" variant="primary"><Play weight="fill" />開始練習</Button></BottomBar>
    </Page>
  );
}
