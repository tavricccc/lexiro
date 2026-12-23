import { SymbolView } from "expo-symbols";
import { useEffect, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { glide, pop, swapIn, timing } from "@/components/ui/motion";
import { PressableScale } from "@/components/ui/pressable-scale";
import { ScrollMore, useScrollMore } from "@/components/ui/scroll-more";
import { SpeakButton } from "@/components/ui/speak-button";
import { fade, Tone } from "@/components/ui/tone";
import { isComposed } from "@/core/contract";
import {
  isCustomStep,
  isRight,
  rightAnswerText,
  type Choice,
  type CustomStep,
} from "@/core/domain/custom";
import { optionWord } from "@/core/domain/marks";
import { isWordItem, type PracticeItem, type Step, type WordItem } from "@/core/domain/practice";
import { haptics } from "@/lib/haptics";
import { speak } from "@/lib/speech";
import { colors, hasLatin, latin, radius, space, type } from "@/lib/theme";
import { Answer } from "./answer";
import { ExplanationBlock, kindLabel, MarkStar } from "./review";
import { Reference, TypedVerdict } from "./step-parts";
import { useWide } from "./use-wide";

/** How much of the feedback card shows before scrolling to it. */
const FEEDBACK_PEEK = 76;

/** One question with its answers, one step at a time; `footer` floats over the end of them. */
export function StepCard({
  item,
  step,
  at,
  value,
  revealed,
  onPick,
  onChange,
  onAccept,
  onSubmit,
  footer,
  footerHeight,
}: {
  item: PracticeItem;
  step: Step | CustomStep;
  at: number;
  value: Choice | null | undefined;
  revealed: boolean;
  /** A tap on an option, which answers at once in practice. */
  onPick: (choice: Choice) => void;
  /** An answer being put together. */
  onChange: (choice: Choice | null) => void;
  onAccept?: () => void;
  onSubmit?: () => void;
  footer: ReactNode;
  /** What the footer covers, so the page scrolls clear of it. */
  footerHeight: number;
}) {
  const split = useWide();
  const main = useScrollMore({ blank: revealed && !split ? 12 : footerHeight });
  const side = useScrollMore({ blank: footerHeight });
  const padding = { paddingBottom: footerHeight + (revealed ? 12 : 0) };
  // The keyboard would leave only the question in view.
  const typing = useKeyboardState((state) => state.isVisible);
  const { scrollToMiddle } = main;
  useEffect(() => {
    if (typing && !split) scrollToMiddle(Number.MAX_SAFE_INTEGER, 0);
  }, [typing, split, scrollToMiddle]);
  // Pairs are the whole question; there is nothing to show beside them.
  const alone = item.kind === "match";
  // Written work is read against its reference, so that follows closely.
  const compare = revealed && isCustomStep(step) && step.mode === "write";

  const question = alone ? null : (
    <Animated.View layout={glide} style={[styles.prompt, compare && styles.promptCompact]}>
      <Text style={styles.kind}>
        {kindLabel(item)}
        {item.steps.length > 1 ? ` · ${at + 1}/${item.steps.length}` : ""}
      </Text>
      <Prompt item={item} step={step} revealed={revealed} />
    </Animated.View>
  );
  const answers = (
    <Animated.View key={at} layout={glide}>
      {isCustomStep(step) && step.mode !== "single" ? (
        <View style={styles.answerBox}>
          <Answer
            autoFocus
            step={step}
            value={value}
            revealed={revealed}
            onChange={onChange}
            onSubmit={onSubmit}
          />
        </View>
      ) : (
        <OptionsGrid
          step={step as Step}
          chosen={value as number | null | undefined}
          revealed={revealed}
          pick={onPick}
        />
      )}
    </Animated.View>
  );
  const feedback = revealed ? (
    <Feedback item={item} step={step} value={value} onAccept={onAccept} />
  ) : null;
  const more = (
    <ScrollMore visible={main.more} onPress={main.scrollToEnd} bottom={footerHeight + 8} />
  );
  const scrolling = {
    alwaysBounceVertical: false,
    keyboardDismissMode: "interactive",
    keyboardShouldPersistTaps: "handled",
    showsVerticalScrollIndicator: false,
  } as const;

  if (split && !alone) {
    return (
      <View style={styles.columns}>
        <View style={styles.flex}>
          <ScrollView
            {...scrolling}
            {...side.scrollProps}
            contentContainerStyle={[styles.content, styles.paneLeft, padding]}
          >
            {question}
          </ScrollView>
          <ScrollMore visible={side.more} onPress={side.scrollToEnd} bottom={footerHeight + 8} />
        </View>
        <View style={styles.flex}>
          <ScrollView
            {...scrolling}
            {...main.scrollProps}
            contentContainerStyle={[styles.content, styles.paneRight, padding]}
          >
            {answers}
            {feedback}
          </ScrollView>
          {more}
          <View pointerEvents="box-none" style={[styles.footer, styles.paneRight]}>
            {footer}
          </View>
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.flex, split && styles.narrow]}>
      <ScrollView
        {...scrolling}
        {...main.scrollProps}
        contentContainerStyle={[styles.content, padding]}
      >
        <View
          style={[
            styles.question,
            alone && styles.centred,
            // Once answered, the top of the feedback shows below the question.
            revealed && {
              flexGrow: 0,
              minHeight: compare ? 0 : Math.max(0, main.height - FEEDBACK_PEEK - footerHeight),
            },
          ]}
        >
          {question}
          {answers}
        </View>
        {feedback}
      </ScrollView>
      {more}
      <View pointerEvents="box-none" style={styles.footer}>
        {footer}
      </View>
    </View>
  );
}

/** A sentence with its blank, filled in once answered. */
function Sentence({ text, filled }: { text: string; filled: string | null }) {
  const [before, after] = text.split("_____");
  return (
    <Text style={styles.sentence}>
      {before}
      <Text style={filled ? styles.sentenceFilled : styles.sentenceBlank}>
        {`\u00a0${filled ?? "_____"}\u00a0`}
      </Text>
      {after}
    </Text>
  );
}

function WordPrompt({
  item,
  step,
  revealed,
}: {
  item: WordItem;
  step: Step | CustomStep;
  revealed: boolean;
}) {
  const listening = item.kind === "listening" && !revealed;
  const english = item.kind === "meaning" || item.kind === "listening";
  const letters = [...item.word].map((char, index) =>
    index === 0 || !/[A-Za-z]/.test(char) ? char : "_",
  );
  return (
    <View style={styles.wordPrompt}>
      {item.kind === "context" ? (
        <>
          <Sentence text={step.prompt} filled={revealed ? item.word : null} />
          {"hint" in step && step.hint ? <Text style={styles.muted}>{step.hint}</Text> : null}
        </>
      ) : listening ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="播放"
          onPress={() => {
            haptics.tap();
            speak(item.word);
          }}
          style={styles.play}
        >
          <SymbolView
            name="speaker.wave.2.fill"
            size={38}
            weight="semibold"
            tintColor={colors.canvas}
          />
        </PressableScale>
      ) : (
        <Text
          adjustsFontSizeToFit
          numberOfLines={3}
          style={english ? styles.headwordEn : styles.headwordZh}
        >
          {english ? item.word : item.sense.meaning}
        </Text>
      )}
      {item.kind === "spelling" && !revealed ? (
        <Text
          accessibilityLabel={`${item.word[0]} 開頭，${item.word.length} 個字母`}
          style={styles.letters}
        >
          {letters.join("")}
        </Text>
      ) : null}
      <View style={styles.wordFoot}>
        <Text style={styles.pos}>{listening ? "" : item.sense.pos}</Text>
        <View style={styles.tools}>
          {item.kind === "meaning" || (revealed && item.kind !== "context") ? (
            <SpeakButton text={item.word} />
          ) : null}
          {item.kind === "meaning" || revealed ? <MarkStar word={item.word} /> : null}
        </View>
      </View>
    </View>
  );
}

function Prompt({
  item,
  step,
  revealed,
}: {
  item: PracticeItem;
  step: Step | CustomStep;
  revealed: boolean;
}) {
  if (isWordItem(item)) return <WordPrompt item={item} step={step} revealed={revealed} />;
  if (!isCustomStep(step)) {
    return <Sentence text={step.prompt} filled={revealed ? step.options[step.answer] : null} />;
  }
  if (!isComposed(item)) return null;
  return (
    <View style={styles.composed}>
      {item.title ? <Text style={styles.title}>{item.title}</Text> : null}
      {item.instructions ? <Text style={styles.muted}>{item.instructions}</Text> : null}
      {item.passage ? (
        <View style={styles.passage}>
          <Text selectable style={styles.passageText}>
            {item.passage}
          </Text>
        </View>
      ) : null}
      <Text style={[styles.sentence, !hasLatin(step.prompt) && styles.promptZh]}>
        {step.prompt}
      </Text>
    </View>
  );
}

function OptionsGrid({
  step,
  chosen,
  revealed,
  pick,
}: {
  step: Pick<Step, "options" | "answer" | "glosses" | "poses">;
  chosen: number | null | undefined;
  revealed: boolean;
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
          picked={!revealed && index === chosen}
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
  picked,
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
  /** Chosen in an exam, which shows nothing more. */
  picked: boolean;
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
        style={[fade, { opacity: revealed && !right && !wrong ? 0.7 : 1 }]}
      >
        <PressableScale
          scaleTo={0.97}
          // Once answered, its star is reached on its own.
          accessible={!starWord}
          accessibilityRole={starWord ? undefined : "button"}
          accessibilityState={{ selected: picked, disabled: revealed }}
          disabled={revealed}
          onPress={onPick}
          style={[styles.optionTile, wide ? styles.optionTileWide : styles.optionTileSquare]}
        >
          <Tone on={picked} style={[styles.optionTone, styles.optionPicked]} />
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

function Feedback({
  item,
  step,
  value,
  onAccept,
}: {
  item: PracticeItem;
  step: Step | CustomStep;
  value: Choice | null | undefined;
  onAccept?: () => void;
}) {
  const right = isRight(step, value);
  if (isCustomStep(step) && step.mode === "write") {
    return (
      <Animated.View entering={swapIn} style={styles.feedback}>
        <Reference step={step} />
        <ExplanationBlock item={item} step={step} chosen={value} />
      </Animated.View>
    );
  }
  const typed = isCustomStep(step) && step.mode === "input";
  // Entries and pairs already show where they belong.
  const shown = isCustomStep(step) && (step.mode === "sort" || step.mode === "match");
  const answer = rightAnswerText(step);
  return (
    <Animated.View entering={swapIn} style={styles.feedback}>
      {typed && !right ? (
        <TypedVerdict step={step} value={value} right={right} onAccept={onAccept} />
      ) : (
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
            ) : shown ? (
              "有幾個放錯了"
            ) : (
              <>
                正確答案是 <Text style={hasLatin(answer) && latin.bold}>{answer}</Text>
              </>
            )}
          </Text>
        </View>
      )}
      <ExplanationBlock item={item} step={step} chosen={value} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  narrow: { width: "100%", maxWidth: 640, alignSelf: "center" },
  columns: { flex: 1, flexDirection: "row" },
  content: { flexGrow: 1, gap: 12, paddingHorizontal: space.gutter, paddingTop: 6 },
  paneLeft: { paddingRight: 6 },
  paneRight: { paddingLeft: 6 },
  question: { flexGrow: 1, gap: 12 },
  centred: { justifyContent: "center" },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.gutter,
  },
  prompt: {
    flexGrow: 1,
    minHeight: 190,
    backgroundColor: colors.surface,
    borderRadius: radius.hero,
    borderCurve: "continuous",
    padding: 20,
    gap: 14,
  },
  promptCompact: { flexGrow: 0, minHeight: 0 },
  kind: { ...type.hint, fontWeight: "500", color: colors.inkMuted },
  wordPrompt: { marginTop: "auto", gap: 12 },
  headwordEn: {
    ...latin.semibold,
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1.2,
    color: colors.ink,
  },
  headwordZh: { fontSize: 34, lineHeight: 42, fontWeight: "700", color: colors.ink },
  letters: { ...latin.medium, fontSize: 22, letterSpacing: 5, color: colors.inkMuted },
  play: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.ink,
  },
  wordFoot: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pos: { ...latin.medium, fontSize: 15, color: colors.inkMuted },
  tools: { flexDirection: "row", alignItems: "center", gap: 6 },
  sentence: { ...latin.medium, fontSize: 20, lineHeight: 31, color: colors.ink },
  promptZh: { fontFamily: undefined, fontWeight: "600" },
  sentenceBlank: { ...latin.bold, color: colors.ink, backgroundColor: colors.surfaceRaised },
  sentenceFilled: {
    ...latin.bold,
    color: colors.positiveInk,
    backgroundColor: colors.positiveSoft,
  },
  muted: { ...type.body, color: colors.inkMuted },
  composed: { gap: 12 },
  title: { ...latin.bold, fontSize: 18, color: colors.ink },
  passage: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    padding: 14,
  },
  passageText: { ...latin.medium, fontSize: 16, lineHeight: 28, color: colors.ink },
  answerBox: {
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
  optionTileSquare: { minHeight: 100, justifyContent: "space-between", gap: 10 },
  optionTileWide: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 12 },
  optionTone: { borderRadius: 22 },
  optionPicked: {
    borderWidth: 1.5,
    borderColor: colors.contrast,
    backgroundColor: colors.accentSoft,
  },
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
  feedback: {
    backgroundColor: colors.surface,
    borderRadius: radius.hero,
    borderCurve: "continuous",
    padding: 18,
    gap: 10,
  },
  feedbackHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  feedbackTitle: { fontSize: 16, fontWeight: "700", color: colors.ink, flex: 1 },
});
