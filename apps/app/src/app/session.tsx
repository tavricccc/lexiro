import { router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { SymbolView } from "expo-symbols";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, { LayoutAnimationConfig, useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CustomAnswer } from "@/components/practice/custom-answer";
import {
  duration,
  ExplanationBlock,
  kindLabel,
  MarksContext,
  MarkStar,
  RoundReview,
  ScoreCard,
  useSetWords,
} from "@/components/practice/review";
import { Button } from "@/components/ui/button";
import { CONTENT_MAX_WIDTH, EmptyState, SPLIT_MAX_WIDTH, PageCover } from "@/components/ui/layout";
import { usePageReady } from "@/components/ui/use-page-ready";
import {
  glide,
  pop,
  slideBack,
  slideNext,
  swapIn,
  swapOut,
  timing,
} from "@/components/ui/motion";
import { PressableScale } from "@/components/ui/pressable-scale";
import { ProgressBar } from "@/components/ui/progress";
import { ScrollMore, useScrollMore } from "@/components/ui/scroll-more";
import { barButton, SheetHeader } from "@/components/ui/sheet-header";
import { SpeakButton } from "@/components/ui/speak-button";
import { fade, Tone } from "@/components/ui/tone";
import { calendarDay, normalizeWord, type PracticeTask } from "@/core/contract";
import {
  isCustomStep,
  isRight,
  rightAnswerText,
  type Choice,
  type CustomStep,
} from "@/core/domain/custom";
import { optionWord } from "@/core/domain/marks";
import { passageParts, type PracticeItem, type Step } from "@/core/domain/practice";
import {
  acceptTyped,
  advance,
  choose,
  currentStep,
  finished,
  lookBack,
  newRound,
  result,
  toRecord,
  usedBankOptions,
  type Round,
} from "@/core/domain/round";
import { keepRound } from "@/data/history";
import { recordAnswer } from "@/data/learning";
import { clearRound, loadRound, saveRound } from "@/data/round-store";
import { haptics } from "@/lib/haptics";
import { colors, hasLatin, latin, radius, space, type } from "@/lib/theme";

/** From here up (every iPad) the question sits beside its options. */
const SPLIT_MIN_WIDTH = 700;
/** How much of the feedback card shows before scrolling to it. */
const FEEDBACK_PEEK = 76;

export default function SessionScreen() {
  const [round, setRound] = useState<Round | null>(loadRound);
  const headerHeight = useHeaderHeight();
  const ready = usePageReady();

  useEffect(() => {
    if (round && !finished(round)) saveRound(round);
  }, [round]);

  const latest = useRef(round);
  useLayoutEffect(() => {
    latest.current = round;
  }, [round]);

  const typed = (current: Round) => {
    const step = currentStep(current);
    return Boolean(step && isCustomStep(step) && step.mode === "input");
  };

  const record = (current: Round, correct: boolean) => {
    const item = current.items[current.index];
    const step = item.steps[current.step];
    recordAnswer({
      senseId: step.senseId,
      wordId: step.wordId,
      task: item.kind as PracticeTask,
      correct,
      day: calendarDay(new Date()),
    });
  };

  const pick = useCallback((option: Choice | null) => {
    const current = latest.current;
    if (!current || current.revealed || finished(current)) return;
    const step = currentStep(current)!;
    const right = isRight(step, option);
    if (right) haptics.success();
    else if (option === null) haptics.tap();
    else haptics.error();
    if (!typed(current)) record(current, right);
    const nextRound = choose(current, option);
    latest.current = nextRound;
    setRound(nextRound);
  }, []);

  const next = useCallback(() => {
    const current = latest.current;
    if (!current || !current.revealed) return;
    haptics.tap();
    if (typed(current)) {
      record(current, isRight(currentStep(current)!, current.choices[current.index][current.step]));
    }
    const advanced = advance(current);
    latest.current = advanced;
    setRound(advanced);
  }, []);

  const accept = useCallback(() => {
    haptics.success();
    setRound((current) => (current ? acceptTyped(current) : current));
  }, []);

  // Answered steps can be looked at again, as they were answered.
  const [back, setBack] = useState(0);
  const [repeated, setRepeated] = useState(false);
  const shown = round && !finished(round) ? lookBack(round, back) : round;
  const canGoBack = Boolean(shown && !finished(shown) && (shown.index > 0 || shown.step > 0));

  const words = useSetWords(round?.setIds ?? []);
  const mark = useCallback((word: string, on: boolean) => {
    setRound((current) => {
      if (!current) return current;
      const rest = (current.marked ?? []).filter(
        (entry) => normalizeWord(entry) !== normalizeWord(word),
      );
      return { ...current, marked: on ? [...rest, word] : rest };
    });
  }, []);

  const marks = useMemo(
    () => ({ words, marked: round?.marked ?? [], mark }),
    [words, round?.marked, mark],
  );

  if (!round || !shown) {
    return (
      <View style={[styles.root, { paddingTop: headerHeight, paddingHorizontal: space.gutter }]}>
        <SheetHeader title="練習" />
        <EmptyState
          icon="play.circle"
          title="沒有進行中的練習"
          action={<Button label="返回" variant="secondary" onPress={() => router.back()} />}
        />
      </View>
    );
  }

  return (
    <MarksContext.Provider value={marks}>
      <SheetHeader
        title={finished(round) ? "" : `${shown.index + 1} / ${shown.items.length}`}
        items={
          finished(round)
            ? []
            : [
                barButton("上一題", "chevron.left", () => setBack(back + 1), {
                  disabled: !canGoBack,
                }),
              ]
        }
        closeLabel="離開練習（進度會保留）"
      />
      {finished(round) ? (
        <ResultsView
          round={round}
          onAgain={(items) => {
            haptics.confirm();
            const again = newRound(items, round.setIds);
            saveRound(again);
            setRound(again);
            setRepeated(true);
          }}
        />
      ) : !ready ? (
        <View style={styles.root} />
      ) : (
        <PracticeCard
          round={shown}
          arrives={repeated}
          lookingBack={back > 0}
          pick={pick}
          next={back > 0 ? () => setBack(back - 1) : next}
          accept={back > 0 ? undefined : accept}
        />
      )}
      {ready ? <PageCover /> : null}
    </MarksContext.Provider>
  );
}

function PracticeCard({
  round,
  arrives,
  lookingBack,
  pick,
  next,
  accept,
}: {
  round: Round;
  /** Takes the results' place, instead of coming with the page. */
  arrives: boolean;
  lookingBack: boolean;
  pick: (option: Choice | null) => void;
  next: () => void;
  accept?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const split = useWindowDimensions().width >= SPLIT_MIN_WIDTH;
  const item = round.items[round.index];
  const step = currentStep(round)!;
  const chosen = round.choices[round.index][round.step];
  const used = usedBankOptions(round);
  const progress = (round.index + (round.revealed ? 1 : 0)) / round.items.length;
  const last =
    !lookingBack && round.index + 1 === round.items.length && round.step + 1 === item.steps.length;

  // The next button floats over the page, so answering does not resize it.
  const barHeight = 60 + Math.max(insets.bottom, 14);
  const padding = round.revealed ? barHeight + 12 : Math.max(insets.bottom, 20);
  const bottomPad = { paddingBottom: padding };
  // The bar lies over the answers, and over a phone's whole page.
  const main = useScrollMore({ blank: round.revealed ? 12 : padding });
  const side = useScrollMore({ blank: padding });

  // Looking back slides the other way.
  const [place, setPlace] = useState({ index: round.index, back: false });
  if (place.index !== round.index) {
    setPlace({ index: round.index, back: round.index < place.index });
  }

  const promptCard = (
    <Animated.View layout={glide} style={styles.promptCard}>
      <Text style={styles.kindBadge}>
        {kindLabel(item)}
        {item.steps.length > 1 ? ` · ${round.step + 1}/${item.steps.length}` : ""}
      </Text>
      {item.kind === "custom" ? (
        <CustomPromptView item={item} step={step as CustomStep} />
      ) : (
        <PromptView
          item={item}
          step={step as Step}
          round={round}
          chosen={chosen as number | null | undefined}
        />
      )}
    </Animated.View>
  );

  const answerBlock = (
    <Animated.View key={`${round.index}-${round.step}`} layout={glide}>
      {isCustomStep(step) && step.mode !== "single" ? (
        <View style={styles.customBox}>
          <CustomAnswer step={step} chosen={chosen} revealed={round.revealed} submit={pick} />
        </View>
      ) : (
        <OptionsGrid
          step={step as Step}
          chosen={chosen as number | null | undefined}
          revealed={round.revealed}
          used={used}
          pick={pick}
        />
      )}
    </Animated.View>
  );

  const feedback = round.revealed ? (
    <FeedbackCard item={item} step={step} chosen={chosen} accept={accept} />
  ) : null;
  // Always mounted: glass fades itself in, and must not be faded by a parent.
  const nextBar = (
    <View
      pointerEvents={round.revealed ? "box-none" : "none"}
      style={[
        styles.nextBar,
        split && styles.nextBarSplit,
        { paddingBottom: Math.max(insets.bottom, 14) },
      ]}
    >
      <Button
        label={last ? "看結果" : "下一題"}
        trailingIcon={last ? "flag.checkered" : "arrow.right"}
        variant="primary"
        size="lg"
        hidden={!round.revealed}
        onPress={next}
        style={styles.nextBtn}
      />
    </View>
  );
  const scrollMore = (
    <ScrollMore
      visible={main.more}
      onPress={main.scrollToEnd}
      bottom={round.revealed ? barHeight + 8 : Math.max(insets.bottom, 8) + 8}
    />
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.root, { paddingTop: headerHeight }]}>
      <View style={[styles.column, { maxWidth: split ? SPLIT_MAX_WIDTH : CONTENT_MAX_WIDTH }]}>
        {/* Top Progress Header */}
        <View style={styles.topBar}>
          <View style={styles.progressWrap}>
            <ProgressBar value={progress} />
          </View>
          {/* Keeps its place once answered, so the bar does not change length. */}
          <Button
            label="看答案"
            variant="secondary"
            size="sm"
            haptic="none"
            hidden={round.revealed}
            onPress={() => pick(null)}
          />
        </View>

        {/* Main Content */}
        {/* The first question comes with the page; only later ones slide in. */}
        <LayoutAnimationConfig skipEntering={!arrives}>
          <Animated.View
            key={round.index}
            entering={place.back ? slideBack : slideNext}
            exiting={swapOut}
            style={styles.stage}
          >
            {split ? (
              <View style={styles.splitRow}>
                <View style={styles.flex}>
                  <ScrollView
                    {...side.scrollProps}
                    contentContainerStyle={[styles.scrollContent, styles.paneLeft, bottomPad]}
                    alwaysBounceVertical={false}
                    showsVerticalScrollIndicator={false}
                  >
                    {promptCard}
                  </ScrollView>
                  <ScrollMore
                    visible={side.more}
                    onPress={side.scrollToEnd}
                    bottom={Math.max(insets.bottom, 8) + 8}
                  />
                </View>
                <View style={styles.flex}>
                  <View style={styles.flex}>
                    <ScrollView
                      {...main.scrollProps}
                      contentContainerStyle={[
                        styles.scrollContent,
                        styles.paneRight,
                        bottomPad,
                      ]}
                      alwaysBounceVertical={false}
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator={false}
                    >
                      {answerBlock}
                      {feedback}
                    </ScrollView>
                    {scrollMore}
                  </View>
                  {nextBar}
                </View>
              </View>
            ) : (
              <>
                <View style={styles.flex}>
                  <ScrollView
                    {...main.scrollProps}
                    contentContainerStyle={[styles.scrollContent, bottomPad]}
                    alwaysBounceVertical={false}
                    keyboardDismissMode="interactive"
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                  >
                    <View
                      style={[
                        styles.question,
                        round.revealed && {
                          flexGrow: 0,
                          minHeight: Math.max(0, main.height - FEEDBACK_PEEK - barHeight),
                        },
                      ]}
                    >
                      {promptCard}
                      {answerBlock}
                    </View>
                    {feedback}
                  </ScrollView>
                  {scrollMore}
                </View>
                {nextBar}
              </>
            )}
          </Animated.View>
        </LayoutAnimationConfig>
      </View>
    </KeyboardAvoidingView>
  );
}

function PromptView({
  item,
  step,
  round,
  chosen,
}: {
  item: PracticeItem;
  step: Step;
  round: Round;
  chosen: number | null | undefined;
}) {
  if (item.kind === "meaning" || item.kind === "reverse") {
    return (
      <View style={styles.wordPrompt}>
        <Text
          style={item.kind === "meaning" ? styles.headwordEn : styles.headwordZh}
          adjustsFontSizeToFit
          numberOfLines={3}
        >
          {item.kind === "meaning" ? item.word : item.sense.meaning}
        </Text>
        <View style={styles.wordPromptFoot}>
          <Text style={styles.posText}>{item.sense.pos}</Text>
          <View style={styles.wordPromptTools}>
            {item.kind === "meaning" ? <SpeakButton text={item.word} /> : null}
            {item.kind === "meaning" || round.revealed ? <MarkStar word={item.word} /> : null}
          </View>
        </View>
      </View>
    );
  }

  if (item.kind === "vocabulary") {
    const [before, after] = step.prompt.split("_____");
    const filled = round.revealed ? step.options[step.answer] : null;
    return (
      <Text style={styles.sentencePrompt}>
        {before}
        <Text style={filled ? styles.sentenceFilled : styles.sentenceBlank}>
          {filled ? ` ${filled} ` : "  _____  "}
        </Text>
        {after}
      </Text>
    );
  }

  if (!("passage" in item) || item.kind === "custom") return null;
  const steps = item.steps;
  const answers = round.choices[round.index];

  return (
    <View style={styles.passageBlock}>
      {item.title ? <Text style={styles.passageTitle}>{item.title}</Text> : null}
      <Text style={styles.passageText}>
        {passageParts(item.passage).map((part, index) => {
          if (typeof part === "string") return part;
          const at = steps.findIndex((entry) => entry.blank === part);
          const done = at < round.step || (at === round.step && round.revealed);
          const picked = done ? answers[at] : undefined;
          const right = done && picked === steps[at].answer;
          const active = at === round.step && !round.revealed;
          return (
            <Text
              key={index}
              style={[
                styles.passageBlank,
                active
                  ? styles.passageBlankActive
                  : done
                    ? right
                      ? styles.passageBlankRight
                      : styles.passageBlankWrong
                    : styles.passageBlankIdle,
              ]}
            >
              {done
                ? right
                  ? ` ${steps[at].options[steps[at].answer]} `
                  : ` (${part}) ${steps[at].options[steps[at].answer]} `
                : ` (${part}) `}
            </Text>
          );
        })}
      </Text>
      {item.kind === "reading" ? (
        <View style={styles.readingQuestion}>
          <Text style={styles.readingPrompt}>{step.prompt}</Text>
        </View>
      ) : null}
      {chosen === undefined && item.kind !== "reading" ? (
        <Text style={styles.blankHint}>選出第 {step.blank} 格的答案</Text>
      ) : null}
    </View>
  );
}

function CustomPromptView({
  item,
  step,
}: {
  item: Extract<PracticeItem, { kind: "custom" }>;
  step: CustomStep;
}) {
  return (
    <View style={styles.passageBlock}>
      {item.instructions ? <Text style={styles.instructions}>{item.instructions}</Text> : null}
      {item.passage ? (
        <View style={styles.customPassageBox}>
          <Text style={styles.passageText}>{item.passage}</Text>
        </View>
      ) : null}
      <Text style={[styles.sentencePrompt, !hasLatin(step.prompt) && styles.zhPrompt]}>
        {step.prompt}
      </Text>
    </View>
  );
}

function OptionsGrid({
  step,
  chosen,
  revealed,
  used,
  pick,
}: {
  step: Pick<Step, "options" | "answer" | "glosses" | "poses">;
  chosen: number | null | undefined;
  revealed: boolean;
  used: Set<number>;
  pick: (option: number) => void;
}) {
  const wide = step.options.length > 4 || step.options.some((option) => option.length > 18);

  return (
    <View style={[styles.optionsWrap, !wide && styles.optionsGrid]}>
      {step.options.map((option, index) => (
        <OptionTile
          key={index}
          index={index}
          option={option}
          wide={wide}
          right={revealed && index === step.answer}
          wrong={revealed && index === chosen && chosen !== step.answer}
          used={!revealed && used.has(index)}
          revealed={revealed}
          gloss={revealed ? step.glosses?.[index] : undefined}
          pos={revealed ? step.poses?.[index] : undefined}
          starWord={revealed ? optionWord(step as Step, index) : undefined}
          onPick={() => pick(index)}
        />
      ))}
    </View>
  );
}

function OptionTile({
  index,
  option,
  wide,
  right,
  wrong,
  used,
  revealed,
  gloss,
  pos,
  starWord,
  onPick,
}: {
  index: number;
  option: string;
  wide: boolean;
  right: boolean;
  wrong: boolean;
  used: boolean;
  revealed: boolean;
  gloss?: string;
  pos?: string;
  starWord?: string;
  onPick: () => void;
}) {
  const shake = useSharedValue(0);
  useEffect(() => {
    if (wrong) {
      shake.set(
        withSequence(
          withTiming(-7, { ...timing.press, duration: 45 }),
          withTiming(7, { duration: 55 }),
          withTiming(-4, { duration: 50 }),
          withTiming(0, { duration: 50 }),
        ),
      );
    }
  }, [wrong, shake]);

  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }],
  }));

  return (
    <Animated.View style={[wide ? styles.optionFull : styles.optionHalf, shakeStyle]}>
      <Animated.View
        style={[fade, { opacity: used ? 0.35 : revealed && !right && !wrong ? 0.7 : 1 }]}
      >
        <PressableScale
          scaleTo={0.97}
          disabled={revealed || used}
          onPress={onPick}
          style={[styles.optionTile, wide ? styles.optionTileWide : styles.optionTileSquare]}
        >
          <Tone on={right} style={[styles.optionTone, styles.optionRight]} />
          <Tone on={wrong} style={[styles.optionTone, styles.optionWrong]} />
          <View style={styles.optionTopRow}>
            <View style={[styles.optionBadge, (right || wrong) && styles.optionBadgeClear]}>
              {right ? (
                <Animated.View entering={pop}>
                  <SymbolView
                    name="checkmark"
                    size={14}
                    weight="bold"
                    tintColor={colors.positiveInk}
                  />
                </Animated.View>
              ) : wrong ? (
                <Animated.View entering={pop}>
                  <SymbolView name="xmark" size={14} weight="bold" tintColor={colors.dangerInk} />
                </Animated.View>
              ) : (
                <Text style={styles.optionNum}>{index + 1}</Text>
              )}
            </View>
            {!wide && starWord ? (
              <View style={styles.optionStarCorner}>
                <MarkStar word={starWord} />
              </View>
            ) : null}
          </View>

          <View style={[styles.optionCopy, wide && styles.optionCopyWide]}>
            <Text
              style={[
                styles.optionLabel,
                hasLatin(option) && latin.semibold,
                right && styles.optionLabelRight,
                wrong && styles.optionLabelWrong,
              ]}
            >
              {option}
            </Text>
            {gloss ? (
              <Animated.Text entering={swapIn} style={styles.glossText} numberOfLines={2}>
                {pos ? <Text style={latin.medium}>{pos} </Text> : null}
                <Text style={hasLatin(gloss) ? latin.medium : undefined}>{gloss}</Text>
              </Animated.Text>
            ) : null}
          </View>

          {wide && starWord ? <MarkStar word={starWord} /> : null}
        </PressableScale>
      </Animated.View>
    </Animated.View>
  );
}

function FeedbackCard({
  item,
  step,
  chosen,
  accept,
}: {
  item: PracticeItem;
  step: Step | CustomStep;
  chosen: Choice | null | undefined;
  accept?: () => void;
}) {
  const right = isRight(step, chosen);
  const typedWrong =
    !right && typeof chosen === "string" && isCustomStep(step) && step.mode === "input";
  const answer = rightAnswerText(step);

  return (
    <Animated.View entering={swapIn} style={styles.feedbackCard}>
      <View style={styles.feedbackHead}>
        <SymbolView
          name={right ? "checkmark" : "xmark"}
          size={18}
          weight="bold"
          tintColor={right ? colors.positiveInk : colors.dangerInk}
        />
        <Text style={styles.feedbackTitle}>
          {right ? (
            "答對了"
          ) : (
            <>
              正確答案是 <Text style={hasLatin(answer) ? latin.bold : undefined}>{answer}</Text>
            </>
          )}
        </Text>
        {typedWrong && accept ? (
          <Button label="我其實答對了" size="sm" variant="ghost" flat onPress={accept} />
        ) : null}
      </View>
      {typedWrong && isCustomStep(step) && step.mode === "input" && step.accepted.length > 1 ? (
        <Text style={styles.acceptedAlt}>{step.accepted.join(" / ")}</Text>
      ) : null}
      <ExplanationBlock item={item} step={step} chosen={chosen} />
    </Animated.View>
  );
}

// ---- Round Results & Review ----

function ResultsView({
  round,
  onAgain,
}: {
  round: Round;
  onAgain: (items: PracticeItem[]) => void;
}) {
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const padding = Math.max(insets.bottom, 24) + 16;
  const page = useScrollMore({ blank: padding });
  const outcome = useMemo(() => result(round), [round]);
  const [endedAt] = useState(() => Date.now());

  useEffect(() => {
    haptics.success();
  }, []);

  // Kept in the history as it finished, and again when a star changes here.
  useEffect(() => {
    keepRound(toRecord(round, new Date(endedAt)));
    clearRound();
  }, [round, endedAt]);

  const missed = outcome.missed.length > 0;

  return (
    <Animated.View entering={slideNext} style={styles.root}>
      <ScrollView
        {...page.scrollProps}
        style={styles.root}
        contentContainerStyle={[
          styles.resultsContent,
          {
            paddingTop: headerHeight + 16,
            paddingBottom: padding,
          },
        ]}
      >
        <View style={styles.resultsColumn}>
          <ScoreCard
            label="這一輪完成了"
            total={outcome.total}
            correct={outcome.correct}
            marked={(round.marked ?? []).length}
            time={duration(round.startedAt, endedAt)}
          >
            {missed ? (
              <Button
                label={`再練錯的 ${outcome.missed.length} 題`}
                icon="arrow.counterclockwise"
                variant="primary"
                size="lg"
                onPress={() => onAgain(outcome.missed)}
                style={styles.retryBtn}
              />
            ) : null}
            <Button
              label="完成"
              trailingIcon="arrow.right"
              variant={missed ? "heroGhost" : "primary"}
              size="lg"
              onPress={() => router.replace("/(tabs)/today")}
              style={missed ? styles.doneBtn : styles.doneFullBtn}
            />
          </ScoreCard>
          <RoundReview items={round.items} choices={round.choices} marked={round.marked ?? []} />
        </View>
      </ScrollView>
      <ScrollMore
        visible={page.more}
        onPress={page.scrollToEnd}
        bottom={Math.max(insets.bottom, 8) + 8}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  column: { flex: 1, width: "100%", alignSelf: "center" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: space.gutter,
    paddingTop: 8,
    paddingBottom: 10,
  },
  progressWrap: { flex: 1 },
  stage: { flex: 1 },
  scrollContent: {
    paddingHorizontal: space.gutter,
    paddingTop: 6,
    paddingBottom: 20,
    gap: 12,
    flexGrow: 1,
  },
  question: { flexGrow: 1, gap: 12 },
  splitRow: { flex: 1, flexDirection: "row" },
  paneLeft: { paddingRight: 6 },
  paneRight: { paddingLeft: 6 },
  promptCard: {
    flexGrow: 1,
    minHeight: 190,
    backgroundColor: colors.surface,
    borderRadius: radius.hero,
    borderCurve: "continuous",
    padding: 20,
    gap: 14,
  },
  kindBadge: {
    ...type.hint,
    fontWeight: "500",
    color: colors.inkMuted,
  },
  wordPrompt: {
    marginTop: "auto",
    gap: 12,
  },
  headwordEn: {
    ...latin.semibold,
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1.2,
    color: colors.ink,
  },
  headwordZh: {
    fontSize: 34,
    lineHeight: 42,
    fontWeight: "700",
    color: colors.ink,
  },
  wordPromptFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  posText: { ...latin.medium, fontSize: 15, color: colors.inkMuted },
  wordPromptTools: { flexDirection: "row", alignItems: "center", gap: 6 },
  sentencePrompt: {
    ...latin.medium,
    fontSize: 20,
    lineHeight: 31,
    color: colors.ink,
  },
  zhPrompt: { fontWeight: "600" },
  sentenceBlank: {
    ...latin.bold,
    color: colors.ink,
    backgroundColor: colors.surfaceRaised,
  },
  sentenceFilled: {
    ...latin.bold,
    color: colors.positiveInk,
    backgroundColor: colors.positiveSoft,
  },
  passageBlock: { gap: 12 },
  passageTitle: { ...latin.bold, fontSize: 18, color: colors.ink },
  passageText: { ...latin.medium, fontSize: 16, lineHeight: 28, color: colors.ink },
  passageBlank: { ...latin.semibold, fontSize: 15 },
  passageBlankActive: { backgroundColor: colors.heroBg, color: colors.heroText },
  passageBlankRight: { backgroundColor: colors.positiveSoft, color: colors.positiveInk },
  passageBlankWrong: { backgroundColor: colors.dangerSoft, color: colors.dangerInk },
  passageBlankIdle: { backgroundColor: colors.surfaceRaised, color: colors.inkMuted },
  readingQuestion: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 12,
  },
  readingPrompt: { ...latin.semibold, fontSize: 17, lineHeight: 25, color: colors.ink },
  blankHint: { ...type.hint, color: colors.inkMuted },
  instructions: { ...type.body, color: colors.inkMuted },
  customPassageBox: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    padding: 14,
  },
  customBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.hero,
    borderCurve: "continuous",
    padding: 14,
  },
  optionsWrap: { gap: 8 },
  optionsGrid: { flexDirection: "row", flexWrap: "wrap" },
  optionHalf: { width: "48.8%", flexGrow: 1 },
  optionFull: { width: "100%" },
  optionTile: {
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderCurve: "continuous",
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  optionTileSquare: {
    minHeight: 100,
    justifyContent: "space-between",
    gap: 10,
  },
  optionTileWide: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  optionTone: { borderRadius: 22 },
  optionRight: { backgroundColor: colors.positiveSoft },
  optionWrong: { backgroundColor: colors.dangerSoft },
  optionTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  optionBadge: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  optionBadgeClear: { borderWidth: 0 },
  optionNum: { ...latin.semibold, fontSize: 12, color: colors.inkMuted },
  optionStarCorner: { margin: -8 },
  optionCopy: { gap: 3 },
  optionCopyWide: { flex: 1 },
  optionLabel: { fontSize: 17, fontWeight: "600", lineHeight: 22, color: colors.ink },
  optionLabelRight: { color: colors.positiveInk },
  optionLabelWrong: { color: colors.dangerInk },
  glossText: { fontSize: 13, lineHeight: 18, color: colors.inkMuted },
  feedbackCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.hero,
    borderCurve: "continuous",
    padding: 18,
    gap: 10,
  },
  nextBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.gutter, paddingTop: 8 },
  nextBarSplit: { paddingLeft: 6 },
  feedbackHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  feedbackTitle: { fontSize: 16, fontWeight: "700", color: colors.ink, flex: 1 },
  acceptedAlt: { ...latin.medium, fontSize: 14, color: colors.inkMuted },
  nextBtn: { width: "100%" },

  // Results styles
  resultsContent: { paddingHorizontal: space.gutter },
  resultsColumn: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: "center",
    gap: 14,
  },
  retryBtn: { flex: 1.4 },
  doneBtn: { flex: 1 },
  doneFullBtn: { flex: 1 },
});
