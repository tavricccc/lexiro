import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useQueries } from "@tanstack/react-query";
import { CaretDown, Check, CopySimple, Play } from "@phosphor-icons/react";
import { COMPOSED_KINDS, PRACTICE_TASKS, QUESTION_KINDS, WORD_TASKS, type PracticeTask, type SetContent } from "@lexiro/contract";
import { AppLink, Button, EmptyState, ListGroup, Pane, Panel, Reveal, Segmented, Switch, cn, useLast, useStepDirection } from "design-kit";
import { toast } from "sonner";
import { useLearning } from "@/data/learning";
import { setQuery, useLibrary, usePrefs } from "@/data/queries";
import { clearRound, saveRound, useSavedRound } from "@/data/round-store";
import { loadSetup, saveSetup } from "@/data/setup-store";
import { missingPartsPrompt } from "@/domain/agent-examples";
import { buildExam, examMinutes, examParts, examScore } from "@/domain/exam";
import { TASK_LABELS } from "@/domain/labels";
import { availableTasks, buildRound, hasPractisableRelations, roundCapacity, type Focus } from "@/domain/practice";
import { newRound } from "@/domain/round";
import { orderedSets } from "@/features/library/library-page";
import { BottomBar, Page } from "@/ui/page";
import { useScreen } from "@/ui/screen";
import { SetIcon } from "@/ui/set-icon";

const AMOUNTS: readonly string[] = ["10", "20", "30", "50"];
/** Sets listed before the rest are folded away. */
const SETS_SHOWN = 5;
const GROUPS: { title: string; tasks: readonly PracticeTask[] }[] = [
  { title: "單字", tasks: WORD_TASKS },
  { title: "學測題型", tasks: [...QUESTION_KINDS, ...COMPOSED_KINDS.filter((kind) => kind !== "custom")] },
  { title: "自訂", tasks: ["custom"] },
];
const isTask = (value: string): value is PracticeTask => (PRACTICE_TASKS as readonly string[]).includes(value);
type View = "practice" | "exam";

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
  // What was chosen last time on this device, under what the link asks for.
  const [remembered] = useState(loadSetup);
  const [view, setView] = useState<View>(params.get("mode") === "exam" ? "exam" : "practice");
  const direction = useStepDirection(view, view === "exam" ? 1 : 0);
  // Opened from a set: practise that set; no second pick.
  const [fromSets] = useState(() => params.getAll("set"));
  const [chosen, setChosen] = useState<string[]>(fromSets);
  const [allSets, setAllSets] = useState(false);
  const back = fromSets.length === 1 ? { href: `/app/sets/${fromSets[0]}`, label: "回到單字集" } : { href: "/app", label: "回到今天" };
  const [tasks, setTasks] = useState<PracticeTask[]>(() => { const asked = params.getAll("task").filter(isTask); return asked.length ? asked : remembered.tasks; });
  const [focus, setFocus] = useState<Focus>(() => {
    const asked = params.get("focus");
    return asked === "weak" || asked === "starred" ? asked : params.has("task") ? "all" : remembered.focus;
  });
  const [includeRelations, setIncludeRelations] = useState(remembered.includeRelations);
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
  // Tasks these sets do not have stay chosen for sets that do; with none left, the first one stands in.
  const offeredTasks = tasks.filter((task) => available.includes(task));
  const picked = offeredTasks.length || !available.length ? offeredTasks : [available[0]];
  const pickedKey = picked.join();
  const hasRelations = useMemo(() => (loaded ? hasPractisableRelations(data) : false), [loaded, data]);
  const hasWordTask = picked.some((task) => (WORD_TASKS as readonly string[]).includes(task));
  const relations = hasRelations && includeRelations;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const capacity = useMemo(() => (loaded && picked.length ? roundCapacity({ contents: data, tasks: picked, focus, learning, includeRelations: relations }) : null), [loaded, data, pickedKey, focus, learning, relations]);
  const offered = capacity === null ? AMOUNTS : AMOUNTS.filter((value) => Number(value) < capacity);
  const wanted = amount || AMOUNTS.find((value) => Number(value) >= (prefs.data?.practiceSize ?? 20)) || "all";
  const size = offered.includes(wanted) ? wanted : "all";
  const nothing = focus === "starred" ? "選的單字集裡沒有標星的單字。" : "這些題型在選的單字集裡沒有可以出的題目。";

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
    if (!picked.includes(task)) setTasks([...picked, task]);
    else if (picked.length > 1) setTasks(picked.filter((value) => value !== task));
  };
  const open = (round: ReturnType<typeof newRound>) => {
    if (!saved) setStarting(true);
    saveRound(round);
    navigate("/app/practice/run");
  };
  const start = () => {
    const items = buildRound({ contents: data, tasks: picked, amount: size === "all" ? Infinity : Number(size), focus, learning, includeRelations: relations });
    if (!items.length) return setError(nothing);
    saveSetup({ tasks: picked, focus, includeRelations });
    open(newRound(items, ids, { check: prefs.data?.passageCheck }));
  };
  const startExam = () => {
    const items = buildExam(data);
    if (items.length) open(newRound(items, ids, { exam: { minutes: examMinutes(items), spent: 0 } }));
  };
  const listed = fromSets.length ? sets.filter((set) => fromSets.includes(set.id)) : allSets || sets.length <= SETS_SHOWN + 1 ? sets : sets.filter((set, index) => index < SETS_SHOWN || chosen.includes(set.id));
  const setList = (
    <ListGroup footer={fromSets.length || chosen.length ? undefined : "沒有選的話，會從所有單字集出題。"} title="單字集">
      {listed.map((set) => {
        const on = chosen.includes(set.id);
        const body = (
          <>
            <SetIcon className="size-9 [&_svg]:size-5" icon={set.icon} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{set.name}</span>
              <span className="block text-[0.8125rem] text-ink-muted">{set.wordCount} 個單字{set.questionCount ? ` · ${set.questionCount} 題` : ""}</span>
            </span>
          </>
        );
        if (fromSets.length) return <li className="flex min-h-14 items-center gap-3.5 px-4 py-2.5" key={set.id}>{body}</li>;
        return (
          <li key={set.id}>
            <button aria-pressed={on} className="flex min-h-14 w-full items-center gap-3.5 px-4 py-2.5 text-left outline-none transition-colors duration-[var(--motion-control)] hover:bg-surface-raised active:bg-surface-pressed focus-visible:bg-surface-raised" onClick={() => toggleSet(set.id)} type="button">
              {body}
              <span aria-hidden className={cn("grid size-6 place-items-center rounded-full border-2 transition-colors", on ? "border-contrast bg-contrast text-on-contrast" : "border-ink-faint/50")}>
                {on ? <Check className="mark-in size-3.5" weight="bold" /> : null}
              </span>
            </button>
          </li>
        );
      })}
      {listed.length < sets.length && !fromSets.length ? (
        <li><button className="flex min-h-12 w-full items-center justify-center gap-1.5 text-[0.9375rem] text-ink-muted outline-none transition-colors duration-[var(--motion-control)] hover:bg-surface-raised focus-visible:bg-surface-raised" onClick={() => setAllSets(true)} type="button">全部 {sets.length} 個<CaretDown weight="bold" /></button></li>
      ) : null}
    </ListGroup>
  );
  const problem = error || (capacity === 0 ? nothing : "");
  return (
    <Page back={back} title="練習">
      <Reveal gap="1.5rem" open={saved !== null && !starting}>
        <Panel className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{unfinished?.exam ? "模擬考還沒交卷" : "有一輪還沒做完"}</p>
            <p className="text-sm text-ink-muted">{unfinished ? `做到第 ${Math.min(unfinished.index + 1, unfinished.items.length)} / ${unfinished.items.length} 題` : null}</p>
          </div>
          <Button onClick={clearRound} variant="ghost">捨棄</Button>
          <Button asChild variant="primary"><AppLink href="/app/practice/run">繼續</AppLink></Button>
        </Panel>
      </Reveal>
      <Segmented className="justify-self-start" label="練習方式" onChange={setView} options={[{ value: "practice", label: "自選練習" }, { value: "exam", label: "模擬考" }]} size="lg" value={view} />
      <Pane className="grid grid-cols-[minmax(0,1fr)] gap-6" direction={direction} step={view}>
        {view === "exam" ? <>{setList}<ExamSetup data={data} loaded={loaded} names={listed.filter((set) => ids.includes(set.id)).map((set) => set.name)} onStart={startExam} /></> : (
          <>
            {loaded ? GROUPS.map(({ title, tasks: group }) => {
              const here = group.filter((task) => available.includes(task));
              return here.length ? (
                <section className="grid gap-2" key={title}>
                  <h2 className="px-1 text-[0.8125rem] font-medium text-ink-muted">{title}</h2>
                  <div className="flex flex-wrap gap-2">
                    {here.map((task) => {
                      const on = picked.includes(task);
                      return (
                        <button aria-pressed={on} className={cn("flex min-h-11 items-center gap-1.5 rounded-full px-4 text-[0.9375rem] font-medium outline-none transition-[background-color,color,scale] duration-[var(--motion-control)] ease-[var(--ease-move)] active:scale-[var(--motion-press-scale)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]", on ? "bg-contrast text-on-contrast" : "bg-surface hover:bg-surface-solid hover:shadow-panel")} key={task} onClick={() => toggleTask(task)} type="button">
                          {TASK_LABELS[task]}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null;
            }) : (
              <section className="grid gap-2">
                <h2 className="px-1 text-[0.8125rem] font-medium text-ink-muted">題型</h2>
                <p className="px-1 text-sm text-ink-faint">正在讀取單字集…</p>
              </section>
            )}
            <section className="grid gap-2">
              <h2 className="px-1 text-[0.8125rem] font-medium text-ink-muted">出題方式</h2>
              <Segmented label="出題方式" onChange={(next) => { setFocus(next); setError(""); }} options={[{ value: "all", label: "隨機" }, { value: "weak", label: "不熟的優先" }, { value: "starred", label: "只練標星" }]} value={focus} />
              {hasRelations && hasWordTask ? (
                <label className="flex min-h-11 items-center gap-3 px-1">
                  <span className="flex-1">連衍生字和片語一起練</span>
                  <Switch aria-label="連衍生字和片語一起練" checked={includeRelations} onCheckedChange={(on) => { setIncludeRelations(on); setError(""); }} />
                </label>
              ) : null}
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
            {setList}
            {problem ? <p className="message-in px-1 text-sm text-danger" role="alert">{problem}</p> : null}
            <BottomBar className="md:justify-self-start"><Button className="w-full shadow-[var(--elevation-glass)] md:w-auto" disabled={!capacity} onClick={start} size="lg" variant="primary"><Play weight="fill" />開始練習</Button></BottomBar>
          </>
        )}
      </Pane>
    </Page>
  );
}

/** What the paper would hold, and what the sets still lack for a full one. */
function ExamSetup({ data, loaded, names, onStart }: { data: SetContent[]; loaded: boolean; names: string[]; onStart: () => void }) {
  const parts = useMemo(() => examParts(data), [data]);
  const paper = useMemo(() => buildExam(data, () => 0), [data]);
  if (!loaded) return <p className="px-1 text-sm text-ink-faint">正在讀取單字集…</p>;
  const missing = parts.filter((part) => part.have < part.count);
  const copy = () => navigator.clipboard.writeText(missingPartsPrompt(names, missing)).then(() => toast.success("已複製，貼給 AI 助理就好"), () => toast.error("無法複製，請手動選取。"));
  return (
    <>
      <section className="grid gap-3 rounded-[1.5rem] bg-surface p-5">
        <p className="font-latin text-4xl font-bold tracking-[-0.03em]">{paper.length ? examMinutes(paper) : 0}<span className="ml-1 text-lg font-medium text-ink-muted">分鐘</span><span className="ml-5">{examScore({ items: paper, choices: [] }).points}</span><span className="ml-1 text-lg font-medium text-ink-muted">分</span></p>
        <dl className="grid gap-1.5">
          {parts.map(({ kind, count, have }) => (
            <div className={cn("flex items-baseline gap-3", !have && "text-ink-muted")} key={kind}>
              <dt className="flex-1">{TASK_LABELS[kind]}</dt>
              <dd className="font-latin tabular-nums"><span className={cn(have === count && "font-semibold")}>{have}</span><span className="text-ink-muted"> / {count}</span></dd>
            </div>
          ))}
        </dl>
        {missing.length ? <Button className="justify-self-start" onClick={() => void copy()} size="sm"><CopySimple weight="bold" />請 AI 補齊缺的題型</Button> : null}
      </section>
      <BottomBar className="md:justify-self-start"><Button className="w-full shadow-[var(--elevation-glass)] md:w-auto" disabled={!paper.length} onClick={onStart} size="lg" variant="primary"><Play weight="fill" />開始考試</Button></BottomBar>
    </>
  );
}
