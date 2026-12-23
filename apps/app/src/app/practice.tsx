import { useQueries } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { EmptyState, Panel, Screen } from "@/components/ui/layout";
import { CheckRow, ListGroup, ListRow, SwitchRow } from "@/components/ui/list";
import { PressableScale } from "@/components/ui/pressable-scale";
import { Segmented } from "@/components/ui/segmented";
import { SetIcon } from "@/components/ui/set-icon";
import { Tone } from "@/components/ui/tone";
import { usePageReady } from "@/components/ui/use-page-ready";
import {
  COMPOSED_KINDS,
  PRACTICE_TASKS,
  QUESTION_KINDS,
  WORD_TASKS,
  type PracticeTask,
  type SetContent,
} from "@/core/contract";
import { missingPartsPrompt } from "@/core/domain/agent-examples";
import { buildExam, examMinutes, examParts, examScore } from "@/core/domain/exam";
import { TASK_LABELS } from "@/core/domain/labels";
import {
  availableTasks,
  buildRound,
  hasPractisableRelations,
  roundCapacity,
  type Focus,
} from "@/core/domain/practice";
import { newRound, type Round } from "@/core/domain/round";
import { useLearning } from "@/data/learning";
import { orderedSets, setQuery, useLibrary, usePrefs } from "@/data/queries";
import { clearRound, loadRound, saveRound } from "@/data/round-store";
import { loadSetup, saveSetup } from "@/data/setup-store";
import { haptics } from "@/lib/haptics";
import { colors, latin, radius, space, type } from "@/lib/theme";
import { toast } from "@/platform/toast";

const AMOUNTS: readonly string[] = ["10", "20", "30", "50"];
/** Sets listed before the rest are folded away. */
const SETS_SHOWN = 5;
const GROUPS: { title: string; tasks: readonly PracticeTask[] }[] = [
  { title: "單字", tasks: WORD_TASKS },
  {
    title: "學測題型",
    tasks: [...QUESTION_KINDS, ...COMPOSED_KINDS.filter((kind) => kind !== "custom")],
  },
  { title: "自訂", tasks: ["custom"] },
];
const isTask = (value: string): value is PracticeTask =>
  (PRACTICE_TASKS as readonly string[]).includes(value);
const isWordTask = (task: PracticeTask) => (WORD_TASKS as readonly string[]).includes(task);
type Mode = "practice" | "exam";

export default function PracticeSetupScreen() {
  const params = useLocalSearchParams<{
    set?: string;
    focus?: string;
    amount?: string;
    task?: string;
    mode?: string;
  }>();
  const library = useLibrary();
  const prefs = usePrefs();
  const { learning } = useLearning();
  const insets = useSafeAreaInsets();
  const [saved, setSaved] = useState(loadRound);

  useFocusEffect(
    useCallback(() => {
      setSaved(loadRound());
    }, []),
  );

  const fromSets = useMemo(
    () => (params.set ? params.set.split(",").filter(Boolean) : []),
    [params.set],
  );
  const [mode, setMode] = useState<Mode>(params.mode === "exam" ? "exam" : "practice");
  // What was chosen last time on this device, under what the link asks for.
  const [remembered] = useState(loadSetup);
  const [chosen, setChosen] = useState<string[]>(fromSets);
  const [allSets, setAllSets] = useState(false);
  const [tasks, setTasks] = useState<PracticeTask[]>(() => {
    const asked = (params.task ?? "").split(",").filter(isTask);
    return asked.length ? asked : remembered.tasks;
  });
  const [focus, setFocus] = useState<Focus>(() =>
    params.focus === "weak" || params.focus === "starred"
      ? params.focus
      : params.task
        ? "all"
        : remembered.focus,
  );
  const [includeRelations, setIncludeRelations] = useState(remembered.includeRelations);
  // "all" is every card the round can hold; a number past that is not offered.
  const [amount, setAmount] = useState(() =>
    params.amount === "all" ? "all" : "",
  );
  const [error, setError] = useState("");

  const sets = useMemo(
    () => orderedSets(library.data?.sets ?? []).filter((set) => set.wordCount > 0),
    [library.data?.sets],
  );

  const ids = useMemo(
    () => (chosen.length ? chosen : sets.map((set) => set.id)),
    [chosen, sets],
  );

  const contents = useQueries({
    queries: ids.map((id) => setQuery(id, true)),
  });

  const ready = usePageReady();
  const loaded = ready && contents.length > 0 && contents.every((query) => query.data);
  const stamp = contents.map((query) => query.dataUpdatedAt).join();
  const data = useMemo(
    () => contents.flatMap((query) => (query.data ? [query.data] : [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stamp],
  );

  const available = useMemo(() => (loaded ? availableTasks(data) : []), [loaded, data]);

  const activeTasks = useMemo(() => {
    if (!available.length) return [];
    const kept = tasks.filter((task) => available.includes(task));
    return kept.length ? kept : [available[0]];
  }, [available, tasks]);

  const hasRelations = useMemo(() => (loaded ? hasPractisableRelations(data) : false), [loaded, data]);
  const hasWordTask = activeTasks.some(isWordTask);

  const examReady = useMemo(
    () => mode === "exam" && loaded && examParts(data).some((part) => part.have),
    [mode, loaded, data],
  );

  const capacity = useMemo(
    () =>
      loaded && activeTasks.length
        ? roundCapacity({
            contents: data,
            tasks: activeTasks,
            focus,
            learning,
            includeRelations: hasRelations && includeRelations,
          })
        : null,
    [loaded, data, activeTasks, focus, learning, hasRelations, includeRelations],
  );
  const offered =
    capacity === null
      ? AMOUNTS
      : AMOUNTS.filter((value) => Number(value) < capacity);
  const wanted =
    amount ||
    AMOUNTS.find((value) => Number(value) >= (prefs.data?.practiceSize ?? 20)) ||
    "all";
  const size = offered.includes(wanted) ? wanted : "all";
  const empty =
    capacity === 0
      ? focus === "starred"
        ? "選的單字集裡沒有標星的單字。"
        : "這些題型在選的單字集裡沒有可以出的題目。"
      : "";

  if (library.data && !sets.length) {
    return (
      <Screen>
        <EmptyState
          icon="books.vertical"
          title="還沒有可以練習的單字"
          description="先在單字集裡加一些單字，就能開始練習。"
          action={
            <Button
              label="去加單字"
              icon="plus"
              onPress={() => router.push("/(tabs)/library")}
            />
          }
        />
      </Screen>
    );
  }

  const toggleSet = (id: string) => {
    setError("");
    setChosen((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  };

  const toggleTask = (task: PracticeTask) => {
    setError("");
    setTasks(() =>
      activeTasks.includes(task)
        ? activeTasks.length > 1
          ? activeTasks.filter((value) => value !== task)
          : activeTasks
        : [...activeTasks, task],
    );
  };

  const start = () => {
    const items = buildRound({
      contents: data,
      tasks: activeTasks,
      amount: size === "all" ? Infinity : Number(size),
      focus,
      learning,
      includeRelations: hasRelations && includeRelations,
    });
    if (!items.length) {
      haptics.error();
      setError(
        focus === "starred"
          ? "選的單字集裡沒有標星的單字。"
          : "這些題型在選的單字集裡沒有可以出的題目。",
      );
      return;
    }
    saveSetup({ tasks: activeTasks, focus, includeRelations });
    openRound(newRound(items, ids, { check: prefs.data?.passageCheck }));
  };

  const startExam = () => {
    const items = buildExam(data);
    if (!items.length) return;
    openRound(newRound(items, ids, { exam: { minutes: examMinutes(items), spent: 0 } }));
  };

  const listed = fromSets.length
    ? sets.filter((set) => fromSets.includes(set.id))
    : allSets || sets.length <= SETS_SHOWN + 1
      ? sets
      : sets.filter((set, index) => index < SETS_SHOWN || chosen.includes(set.id));
  const countOf = (set: (typeof sets)[number]) =>
    `${set.wordCount} 個單字${set.questionCount ? ` · ${set.questionCount} 題` : ""}`;
  const setList = (
    <ListGroup
      title="單字集"
      footer={
        fromSets.length || chosen.length ? undefined : "沒有選的話，會從所有單字集出題。"
      }
    >
      {listed.map((set) =>
        fromSets.length ? (
          <ListRow
            key={set.id}
            title={set.name}
            subtitle={countOf(set)}
            leading={<SetIcon icon={set.icon} size={36} />}
          />
        ) : (
          <CheckRow
            key={set.id}
            title={set.name}
            subtitle={countOf(set)}
            leading={<SetIcon icon={set.icon} size={36} />}
            checked={chosen.includes(set.id)}
            onPress={() => toggleSet(set.id)}
          />
        ),
      )}
      {listed.length < sets.length && !fromSets.length ? (
        <ListRow title={`全部 ${sets.length} 個`} chevron onPress={() => setAllSets(true)} />
      ) : null}
    </ListGroup>
  );

  return (
    <View style={styles.root}>
      <Screen contentContainerStyle={{ paddingBottom: 112 }}>
        {saved ? (
          <Panel style={styles.resumeCard}>
            <View style={styles.resumeText}>
              <Text style={styles.resumeTitle}>
                {saved.exam ? "模擬考還沒交卷" : "有一輪還沒做完"}
              </Text>
              <Text style={styles.resumeSub}>
                做到第 {Math.min(saved.index + 1, saved.items.length)} / {saved.items.length} 題
              </Text>
            </View>
            <View style={styles.resumeActions}>
              <Button
                label="捨棄"
                size="sm"
                variant="ghost"
                onPress={() => {
                  clearRound();
                  setSaved(null);
                }}
              />
              <Button
                label="繼續"
                icon="play.fill"
                size="sm"
                haptic="confirm"
                onPress={() => router.push("/session")}
              />
            </View>
          </Panel>
        ) : null}

        <Segmented<Mode>
          value={mode}
          onChange={setMode}
          options={[
            { value: "practice", label: "自選練習" },
            { value: "exam", label: "模擬考" },
          ]}
        />

        {mode === "exam" ? (
          <>
            {setList}
            {loaded ? (
              <ExamSetup
                data={data}
                names={sets.filter((set) => ids.includes(set.id)).map((set) => set.name)}
              />
            ) : (
              <Text style={styles.loadingText}>正在讀取單字集…</Text>
            )}
          </>
        ) : (
          <>
            {loaded ? (
              GROUPS.map(({ title, tasks: group }) => {
                const here = group.filter((task) => available.includes(task));
                return here.length ? (
                  <View key={title} style={styles.section}>
                    <Text style={styles.sectionLabel}>{title}</Text>
                    <View style={styles.chips}>
                      {here.map((task) => (
                        <TaskChip
                          key={task}
                          task={task}
                          on={activeTasks.includes(task)}
                          onPress={() => toggleTask(task)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null;
              })
            ) : (
              <Text style={styles.loadingText}>正在讀取單字集…</Text>
            )}

            <View style={styles.section}>
              <Text style={styles.sectionLabel}>出題方式</Text>
              <Segmented<Focus>
                value={focus}
                onChange={(next) => {
                  setFocus(next);
                  setError("");
                }}
                options={[
                  { value: "all", label: "隨機" },
                  { value: "weak", label: "不熟的優先" },
                  { value: "starred", label: "只練標星" },
                ]}
              />
            </View>

            {hasRelations && hasWordTask ? (
              <ListGroup>
                <SwitchRow
                  title="連衍生字和片語一起練"
                  value={includeRelations}
                  onValueChange={(on) => {
                    setIncludeRelations(on);
                    setError("");
                  }}
                />
              </ListGroup>
            ) : null}

            <View style={styles.section}>
              <Text style={styles.sectionLabel}>題數</Text>
              <Segmented
                value={size}
                onChange={setAmount}
                disabled={!capacity}
                options={[
                  ...offered.map((value) => ({ value, label: value })),
                  { value: "all", label: capacity ? `全部 ${capacity}` : "全部" },
                ]}
              />
            </View>

            {setList}
          </>
        )}

        {mode === "practice" && (error || empty) ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error || empty}
          </Text>
        ) : null}
      </Screen>

      {ready ? (
        <View
          style={[styles.floatingWrap, { bottom: Math.max(insets.bottom, 12) + 8 }]}
          pointerEvents="box-none"
        >
          <View style={styles.dock}>
            <Button
              label={mode === "exam" ? "開始考試" : "開始練習"}
              icon="play.fill"
              size="lg"
              disabled={mode === "exam" ? !examReady : !capacity}
              haptic="confirm"
              onPress={mode === "exam" ? startExam : start}
              style={styles.startBtn}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The button's own haptic already played. */
function openRound(round: Round) {
  saveRound(round);
  router.push("/session");
}

function TaskChip({
  task,
  on,
  onPress,
}: {
  task: PracticeTask;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      style={styles.chip}
    >
      <Tone on={on} style={styles.chipOn} />
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{TASK_LABELS[task]}</Text>
    </PressableScale>
  );
}

/** What the paper would hold, and what the sets still lack for a full one. */
function ExamSetup({ data, names }: { data: SetContent[]; names: string[] }) {
  const parts = useMemo(() => examParts(data), [data]);
  const paper = useMemo(() => buildExam(data, () => 0), [data]);
  const missing = parts.filter((part) => part.have < part.count);
  const copy = () => {
    void Clipboard.setStringAsync(missingPartsPrompt(names, missing)).then(() => {
      haptics.success();
      toast.success("已複製，貼給 AI 助理就好");
    });
  };
  return (
    <Panel style={styles.exam}>
      <Text style={styles.examBig}>
        {paper.length ? examMinutes(paper) : 0}
        <Text style={styles.examUnit}> 分鐘　</Text>
        {examScore({ items: paper, choices: [] }).points}
        <Text style={styles.examUnit}> 分</Text>
      </Text>
      <View style={styles.parts}>
        {parts.map(({ kind, count, have }) => (
          <View key={kind} style={styles.part}>
            <Text style={[styles.partName, !have && styles.partNone]}>{TASK_LABELS[kind]}</Text>
            <Text style={[styles.partCount, have === count && styles.partFull]}>
              {have} / {count}
            </Text>
          </View>
        ))}
      </View>
      {missing.length ? (
        <Button
          label="請 AI 補齊缺的題型"
          icon="doc.on.doc"
          size="sm"
          variant="ghost"
          haptic="none"
          onPress={copy}
          style={styles.examCopy}
        />
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  chipOn: { borderRadius: radius.pill, backgroundColor: colors.contrast },
  chipText: { fontSize: 15, fontWeight: "500", color: colors.ink },
  chipTextOn: { color: colors.onContrast },
  exam: { gap: 14 },
  examBig: { ...latin.bold, fontSize: 36, letterSpacing: -1, color: colors.ink },
  examUnit: { fontFamily: undefined, fontSize: 16, fontWeight: "500", letterSpacing: 0, color: colors.inkMuted },
  parts: { gap: 8 },
  part: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  partName: { fontSize: 16, color: colors.ink },
  partNone: { color: colors.inkMuted },
  partCount: { ...latin.medium, fontSize: 15, color: colors.inkMuted },
  partFull: { ...latin.semibold, color: colors.ink },
  examCopy: { alignSelf: "flex-start" },

  root: { flex: 1, backgroundColor: colors.canvas },
  resumeCard: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  resumeText: { flex: 1, minWidth: 160, gap: 2 },
  resumeTitle: { fontSize: 16, fontWeight: "600", color: colors.ink },
  resumeSub: { ...type.hint, color: colors.inkMuted },
  resumeActions: { flexDirection: "row", gap: 8 },
  section: { gap: 8 },
  sectionLabel: {
    ...type.hint,
    fontWeight: "600",
    color: colors.inkMuted,
    paddingHorizontal: 4,
  },
  loadingText: {
    ...type.hint,
    color: colors.inkFaint,
    paddingHorizontal: 4,
  },
  error: {
    ...type.hint,
    color: colors.dangerInk,
    paddingHorizontal: 6,
  },
  floatingWrap: {
    position: "absolute",
    left: space.gutter,
    right: space.gutter,
    alignItems: "center",
  },
  dock: {
    width: "100%",
    maxWidth: 420,
  },
  startBtn: { width: "100%" },
});
