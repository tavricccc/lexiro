import { useQueries } from "@tanstack/react-query";
import { SymbolView } from "expo-symbols";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { DescriptionPoints } from "@/components/ui/description-points";
import { glide, swapIn, swapOut } from "@/components/ui/motion";
import { PressableScale } from "@/components/ui/pressable-scale";
import { Segmented } from "@/components/ui/segmented";
import { SpeakButton } from "@/components/ui/speak-button";
import { StarButton } from "@/components/ui/star-button";
import { descriptionPoints, isComposed, normalizeExample, normalizeWord } from "@/core/contract";
import {
  answeredText,
  isCustomStep,
  isRight,
  isUnscored,
  isWritten,
  rightAnswerText,
  type Choice,
  type CustomStep,
} from "@/core/domain/custom";
import { TASK_LABELS } from "@/core/domain/labels";
import { isMarked, promptWord, wordIndex, type SetWord } from "@/core/domain/marks";
import { isWordItem, type PracticeItem, type Step } from "@/core/domain/practice";
import { errorMessage } from "@/data/api";
import { starWords } from "@/data/library";
import { setQuery } from "@/data/queries";
import { haptics } from "@/lib/haptics";
import { colors, hasLatin, latin, radius, type } from "@/lib/theme";
import { toast } from "@/platform/toast";

/**
 * The words a round can star: those of its sets, and the ones it marked.
 * Without `mark` (a kept round) a set word still stars in its set, and a word
 * from outside the sets shows as it was marked.
 */
interface Marks {
  words: Map<string, SetWord>;
  marked: string[];
  mark?: (word: string, on: boolean) => void;
}
export const MarksContext = createContext<Marks>({ words: new Map(), marked: [] });

export const kindLabel = (item: PracticeItem) =>
  (isComposed(item) && item.label) || TASK_LABELS[item.kind];

/** The words of a round's sets, by spelling, for starring them from the round. */
export function useSetWords(setIds: string[]) {
  const contents = useQueries({
    queries: setIds.map((id) => setQuery(id, true)),
  });
  const stamp = contents.map((query) => query.dataUpdatedAt).join();
  return useMemo(
    () => wordIndex(contents.flatMap((query) => (query.data ? [query.data] : []))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stamp],
  );
}

export function MarkStar({ word }: { word: string }) {
  const { words, marked, mark } = useContext(MarksContext);
  const entry = words.get(normalizeWord(word));
  const starred = entry ? entry.starred : isMarked(marked, word);

  if (!entry && !mark) {
    return starred ? (
      <View
        accessible
        accessibilityLabel={`已標星 ${word}`}
        accessibilityRole="image"
        style={styles.staticStar}
      >
        <SymbolView name="star.fill" size={19} weight="semibold" tintColor={colors.highlight} />
      </View>
    ) : null;
  }

  return (
    <StarButton
      word={word}
      starred={starred}
      size={19}
      onToggle={() => {
        mark?.(word, !starred);
        if (entry) {
          starWords(entry.setId, [entry.wordId], !starred).catch((reason) => {
            mark?.(word, starred);
            haptics.error();
            toast.error(errorMessage(reason));
          });
        }
      }}
    />
  );
}

/** Every option's reason for being wrong that the question carries, the picked one first. */
function reasonsFor(
  step: Step | CustomStep,
  chosen: Choice | null | undefined,
): { option: string; reason: string; picked: boolean }[] {
  if (isCustomStep(step) && step.mode !== "single" && step.mode !== "multiple") return [];
  const picked = new Set(
    typeof chosen === "number"
      ? [chosen]
      : Array.isArray(chosen) && isCustomStep(step) && step.mode === "multiple"
        ? chosen
        : [],
  );
  return step.options
    .map((option, index) => ({
      option,
      reason: step.whyWrong?.[option],
      picked: picked.has(index),
    }))
    .filter((entry): entry is { option: string; reason: string; picked: boolean } =>
      Boolean(entry.reason),
    )
    .sort((a, b) => Number(b.picked) - Number(a.picked));
}

function hasExplanation(
  item: PracticeItem,
  step: Step | CustomStep,
  chosen: Choice | null | undefined,
) {
  if (isWordItem(item)) {
    return Boolean(item.sense.examples[0]) || descriptionPoints(item.sense.description).length > 0;
  }
  return Boolean(step.explanation) || reasonsFor(step, chosen).length > 0;
}

export function ExplanationBlock({
  item,
  step,
  chosen,
}: {
  item: PracticeItem;
  step: Step | CustomStep;
  chosen: Choice | null | undefined;
}) {
  const reasons = reasonsFor(step, chosen);
  const wordTask = isWordItem(item);
  const rawExample = wordTask ? item.sense.examples[0] : undefined;
  const example = rawExample ? normalizeExample(rawExample) : undefined;
  const notes = wordTask ? descriptionPoints(item.sense.description) : [];

  return (
    <View style={styles.expBlock}>
      {example ? (
        <View style={styles.expExample}>
          <View style={styles.expExampleTexts}>
            <Text style={styles.expExampleText}>{example.en}</Text>
            {example.zh ? <Text style={styles.expExampleZh}>{example.zh}</Text> : null}
          </View>
          <SpeakButton text={example.en} compact size={15} />
        </View>
      ) : null}
      {notes.length > 0 ? <DescriptionPoints points={notes} /> : null}
      {step.explanation && !wordTask ? (
        <Text style={styles.expText}>{step.explanation}</Text>
      ) : null}
      {reasons.length > 0 ? (
        <View style={styles.reasonsList}>
          {reasons.map(({ option, reason, picked }) => (
            <Text key={option} style={styles.reasonLine}>
              <Text
                style={[
                  styles.reasonOption,
                  hasLatin(option) && latin.semibold,
                  picked && { color: colors.dangerInk },
                ]}
              >
                {option}
              </Text>
              <Text style={styles.expText}>：{reason}</Text>
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function pickedGloss(
  step: Step | CustomStep,
  choice: Choice | null | undefined,
): string | undefined {
  return typeof choice === "number" && !isCustomStep(step) ? step.glosses?.[choice] : undefined;
}

/** What an Agent said about a written answer. */
function AgentFeedback({ value }: { value: Choice | null | undefined }) {
  if (!isWritten(value) || !value.feedback) return null;
  return (
    <Text selectable style={styles.agentFeedback}>
      {value.feedback}
    </Text>
  );
}

/** How long a round took, as m:ss or h:mm:ss. */
export function duration(from: string, to: string | number) {
  const end = typeof to === "number" ? to : Date.parse(to);
  const seconds = Math.max(0, Math.round((end - Date.parse(from)) / 1000));
  if (seconds >= 3600) {
    return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A finished round's score on the dark card, with its counts and the actions that follow. */
export function ScoreCard({
  label,
  total,
  correct,
  waiting,
  marked,
  time,
  points,
  children,
}: {
  label: string;
  total: number;
  correct: number;
  /** Written answers without a score, which are not wrong. */
  waiting: number;
  marked: number;
  time: string;
  /** An exam's points, shown in place of the share answered right. */
  points?: { earned: number; points: number };
  children?: ReactNode;
}) {
  const score = total ? Math.round((correct / total) * 100) : 0;
  return (
    <View style={styles.resultHero}>
      <Text style={styles.resultLabel}>{label}</Text>
      <View style={styles.resultScoreRow}>
        {points ? (
          <>
            <Text style={styles.resultBig}>{points.earned}</Text>
            <Text style={styles.resultPercent}> / {points.points}</Text>
          </>
        ) : (
          <>
            <AnimatedNumber value={score} style={styles.resultBig} />
            <Text style={styles.resultPercent}>%</Text>
          </>
        )}
      </View>
      <View style={styles.statRow}>
        {[
          ["答對", String(correct)],
          ["答錯", String(total - correct - waiting)],
          ["標星", String(marked)],
          ["用時", time],
        ].map(([name, value]) => (
          <View key={name} style={styles.statItem}>
            <Text style={styles.statVal}>{value}</Text>
            <Text style={styles.statLbl}>{name}</Text>
          </View>
        ))}
      </View>
      {children ? <View style={styles.resultActions}>{children}</View> : null}
    </View>
  );
}

type ReviewFilter = "missed" | "starred" | "all";

/**
 * Going back over a round: what was missed, what was starred, or every step.
 * `partial` says the round kept only some of its cards (see `fitRecord`), so
 * "every step" would not be every step. Without `written`, answers scored
 * elsewhere on the page are left out.
 */
export function RoundReview({
  items,
  choices,
  marked,
  partial = false,
  written = true,
}: {
  items: PracticeItem[];
  choices: (Choice | null)[][];
  marked: string[];
  partial?: boolean;
  written?: boolean;
}) {
  const { words } = useContext(MarksContext);
  const steps = useMemo(
    () =>
      items
        .flatMap((item, index) =>
          (item.steps as (Step | CustomStep)[]).map((step, at) => ({
            item,
            step,
            key: `${index}-${at}`,
            choice: choices[index]?.[at],
          })),
        )
        .filter((entry) => written || !isWritten(entry.choice)),
    [items, choices, written],
  );
  const missed = useMemo(
    () => steps.filter((entry) => !isUnscored(entry.choice) && !isRight(entry.step, entry.choice)),
    [steps],
  );
  const [filter, setFilter] = useState<ReviewFilter>(
    missed.length ? "missed" : marked.length ? "starred" : "all",
  );
  const options = [
    ...(missed.length ? [{ value: "missed" as const, label: `答錯 ${missed.length}` }] : []),
    ...(marked.length ? [{ value: "starred" as const, label: `標星 ${marked.length}` }] : []),
    ...(partial ? [] : [{ value: "all" as const, label: `全部 ${steps.length}` }]),
  ];
  const current = options.some((option) => option.value === filter)
    ? filter
    : options[0]?.value;
  if (!current) return null;
  const shown = current === "missed" ? missed : steps;

  return (
    <>
      {options.length > 1 ? (
        <Segmented<ReviewFilter> value={current} onChange={setFilter} options={options} />
      ) : null}
      {current === "starred" ? (
        <View style={styles.starredCard}>
          {marked.map((word, index) => {
            const entry = words.get(normalizeWord(word));
            return (
              <View key={word} style={[styles.starredItem, index > 0 && styles.starredDivider]}>
                <Text style={styles.starredWord}>{entry?.word ?? word}</Text>
                <Text style={styles.starredMeaning} numberOfLines={1}>
                  {entry ? entry.meaning : "不在單字集"}
                </Text>
                <MarkStar word={word} />
              </View>
            );
          })}
        </View>
      ) : (
        <View style={styles.reviewList}>
          {shown.map(({ item, step, key, choice }) => (
            <ReviewCard key={key} item={item} step={step} choice={choice} />
          ))}
        </View>
      )}
    </>
  );
}

function ReviewCard({
  item,
  step,
  choice,
}: {
  item: PracticeItem;
  step: Step | CustomStep;
  choice: Choice | null | undefined;
}) {
  const right = isRight(step, choice);
  const answer = rightAnswerText(step);
  const word = promptWord(item, step);
  const wordTask = isWordItem(item);
  const title = wordTask
    ? item.word
    : step.prompt ||
      ("blank" in step && step.blank ? `${kindLabel(item)} 第 ${step.blank} 格` : kindLabel(item));
  const answered = answeredText(step, choice);
  const picked = pickedGloss(step, choice);
  const explained = hasExplanation(item, step, choice);
  const [open, setOpen] = useState(!right);
  const written = isWritten(choice);
  const waiting = isUnscored(choice);

  return (
    <Animated.View layout={glide} style={styles.reviewCard}>
      <View style={styles.reviewTop}>
        <SymbolView
          accessibilityLabel={waiting ? "還沒評分" : right ? "答對" : "答錯"}
          name={waiting ? "circle" : right ? "checkmark" : "xmark"}
          size={16}
          weight="bold"
          tintColor={waiting ? colors.inkFaint : right ? colors.positiveInk : colors.dangerInk}
          style={styles.reviewMark}
        />
        <PressableScale
          scaleTo={0.98}
          disabled={!explained}
          onPress={() => {
            haptics.tap();
            setOpen((v) => !v);
          }}
          style={styles.reviewTitleBtn}
        >
          <Text style={[styles.reviewTitle, (wordTask || hasLatin(title)) && latin.semibold]}>
            {title.replace("_____", "＿＿")}
            {wordTask ? <Text style={styles.reviewPos}> {item.sense.pos}</Text> : null}
          </Text>
        </PressableScale>
        {word ? <MarkStar word={word} /> : null}
      </View>

      <View style={styles.reviewDetail}>
        <Text
          style={[
            styles.reviewAnswer,
            !wordTask && styles.reviewAnswerRight,
            !wordTask && hasLatin(answer) && latin.semibold,
          ]}
        >
          {wordTask ? item.sense.meaning : answer}
        </Text>
        {written ? (
          <>
            <Text style={[styles.reviewWritten, hasLatin(answered) && latin.medium]}>{answered}</Text>
            <AgentFeedback value={choice} />
          </>
        ) : !right ? (
          <Text style={styles.reviewWrong}>
            你的答案：
            <Text style={hasLatin(answered) ? latin.semibold : undefined}>{answered}</Text>
            {picked ? (
              <Text style={styles.reviewGloss}>
                {" — 那是 "}
                <Text style={hasLatin(picked) ? latin.medium : undefined}>{picked}</Text>
              </Text>
            ) : null}
          </Text>
        ) : null}
        {open && explained ? (
          <Animated.View entering={swapIn} exiting={swapOut} style={styles.reviewExpWrap}>
            <ExplanationBlock item={item} step={step} chosen={choice} />
          </Animated.View>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  staticStar: { padding: 4 },
  expBlock: { gap: 8 },
  expExample: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 8,
  },
  expExampleTexts: { flex: 1, gap: 2 },
  expExampleText: { ...latin.medium, fontSize: 14, lineHeight: 20, color: colors.ink },
  expExampleZh: { fontSize: 13, lineHeight: 19, color: colors.inkMuted },
  expText: { ...type.body, color: colors.inkMuted },
  reasonsList: { gap: 6 },
  reasonLine: { ...type.body },
  reasonOption: { fontWeight: "600", color: colors.ink },
  resultHero: {
    backgroundColor: colors.heroBg,
    borderRadius: radius.hero,
    borderCurve: "continuous",
    padding: 20,
    gap: 14,
  },
  resultLabel: { fontSize: 14, fontWeight: "500", color: colors.heroMuted },
  resultScoreRow: { flexDirection: "row", alignItems: "baseline" },
  resultBig: { ...type.heroNumber, color: colors.heroText },
  resultPercent: { ...latin.bold, fontSize: 30, color: colors.heroFaint, marginLeft: 2 },
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 18 },
  statItem: { flexDirection: "row", alignItems: "baseline", gap: 5 },
  statVal: { ...latin.bold, fontSize: 16, color: colors.heroText },
  statLbl: { fontSize: 13, color: colors.heroMuted },
  resultActions: { flexDirection: "row", gap: 10, marginTop: 4 },
  starredCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderCurve: "continuous",
    paddingHorizontal: 14,
  },
  starredItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
  },
  starredDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  starredWord: { ...latin.semibold, fontSize: 16, color: colors.ink },
  starredMeaning: { ...type.hint, color: colors.inkMuted, flex: 1, textAlign: "right" },
  reviewList: { gap: 8 },
  reviewCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderCurve: "continuous",
    padding: 15,
    gap: 6,
  },
  reviewTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  reviewMark: { marginTop: 3 },
  reviewTitleBtn: { flex: 1 },
  reviewTitle: { fontSize: 16, lineHeight: 22, color: colors.ink },
  reviewPos: { ...latin.medium, fontSize: 13, color: colors.inkMuted },
  reviewDetail: { paddingLeft: 26, gap: 4 },
  reviewAnswer: { fontSize: 15, fontWeight: "500", color: colors.ink },
  reviewAnswerRight: { color: colors.positiveInk, fontWeight: "600" },
  reviewWritten: { ...type.body, color: colors.inkMuted },
  agentFeedback: {
    ...type.body,
    color: colors.ink,
    padding: 12,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: colors.accentSoft,
  },
  reviewWrong: { ...type.hint, color: colors.dangerInk },
  reviewGloss: { color: colors.inkMuted },
  reviewExpWrap: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
});
