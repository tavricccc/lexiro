import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { useAnimatedRef } from "react-native-reanimated";

import { swapIn } from "@/components/ui/motion";
import { PressableScale } from "@/components/ui/pressable-scale";
import { ScrollMore, useScrollMore } from "@/components/ui/scroll-more";
import { fade, Tone } from "@/components/ui/tone";
import { isComposed } from "@/core/contract";
import {
  answeredText,
  isCustomStep,
  isRight,
  rightAnswerText,
  type Choice,
  type CustomStep,
} from "@/core/domain/custom";
import { promptWord } from "@/core/domain/marks";
import type { ComposedCard, PassageCard, PracticeItem, Step } from "@/core/domain/practice";
import {
  acceptTyped,
  bankOf,
  fill,
  goToStep,
  isOpen,
  openSteps,
  scoreWritten,
  swap,
  type Round,
} from "@/core/domain/round";
import { haptics } from "@/lib/haptics";
import { colors, hasLatin, latin, radius, type } from "@/lib/theme";
import { Answer } from "./answer";
import { Draggable, DragLayer, justDropped, useDropZone } from "./drag";
import { Passage, type Carried, type StepState } from "./passage";
import { ExplanationBlock, kindLabel, MarkStar } from "./review";
import { Reference, SelfScore, TypedVerdict } from "./step-parts";
import { useWide } from "./use-wide";

export type Update = (change: (round: Round) => Round) => void;

const BANK_ZONE = "bank";
const numberOf = ({ step, at }: StepState) => ("blank" in step && step.blank) || at + 1;

/** The one button under a passage: what it still waits for, or that it can be checked. */
export const openLabel = (round: Round) => {
  const open = openSteps(round).length;
  const first = round.items[round.index].steps[0];
  return open ? `還有 ${open} ${"blank" in first && first.blank ? "格" : "題"}` : "對答案";
};

/**
 * A passage answered as a whole. The passage scrolls by itself and what it is
 * answered with stays in view: below it on a phone, beside it on an iPad.
 * Steps go in any order; shared options are tapped or dragged into their
 * blanks, from blank to blank, and back.
 */
export function Paper({
  round,
  update,
  frozen = false,
  footer,
}: {
  round: Round;
  update: Update;
  /** A card looked back at: nothing on it changes but which step is picked out. */
  frozen?: boolean;
  /** Stays under the answers. */
  footer: ReactNode;
}) {
  const item = round.items[round.index] as PassageCard | ComposedCard;
  const wide = useWide();
  const typing = useKeyboardState((state) => state.isVisible);
  const bank = bankOf(item);
  const [folded, setFolded] = useState(false);
  const text = useScrollMore({ blank: 16 });
  const side = useScrollMore({ blank: 8 });
  const steps: StepState[] = (item.steps as (Step | CustomStep)[]).map((step, at) => {
    const value = round.choices[round.index]?.[at];
    const revealed = round.revealed || round.shown.includes(at);
    return {
      at,
      step,
      value,
      revealed,
      right: revealed && isRight(step, value),
      active: at === round.step,
    };
  });
  const active = steps[round.step] ?? steps[0];

  const go = useCallback(
    (at: number) => {
      if (justDropped()) return;
      haptics.select();
      setFolded(false);
      update((current) => goToStep(current, at));
    },
    [update],
  );
  const answer = useCallback(
    (at: number, choice: Choice | null, onward = false) => {
      if (!frozen) update((current) => fill(current, at, choice, onward));
    },
    [frozen, update],
  );
  /** The option goes into the picked blank; one already there comes out. */
  const takeOption = (option: number) => {
    if (justDropped()) return;
    haptics.select();
    if (active.value === option) answer(active.at, null);
    else answer(active.at, option, true);
  };
  const drop = useCallback(
    ({ option, from }: Carried, zone: string) => {
      if (zone === BANK_ZONE) {
        if (from !== null) answer(from, null);
        return;
      }
      const to = Number(zone.slice("blank-".length));
      if (from === null) answer(to, option, true);
      else update((current) => swap(current, from, to));
    },
    [answer, update],
  );

  // The picked blank or question is brought into view.
  const passageBody = useRef<ViewInstance>(null);
  const sideBody = useRef<ViewInstance>(null);
  const [views] = useState(() => ({
    blanks: new Map<number, ViewInstance>(),
    blocks: new Map<number, ViewInstance>(),
  }));
  const onBlank = useCallback(
    (at: number, view: ViewInstance | null) => {
      if (view) views.blanks.set(at, view);
      else views.blanks.delete(at);
    },
    [views],
  );
  const { scrollToMiddle: showText } = text;
  const { scrollToMiddle: showSide } = side;
  const seen = useRef(round.step);
  useEffect(() => {
    if (seen.current === round.step && !round.revealed) return;
    seen.current = round.step;
    // After the layout the change made has settled.
    const frame = requestAnimationFrame(() => {
      const bring = (view: ViewInstance | undefined, body: ViewInstance | null, show: typeof showText) => {
        if (view && body) view.measureLayout(body, (_x, y, _width, height) => show(y, height));
      };
      bring(views.blanks.get(round.step), passageBody.current, showText);
      bring(views.blocks.get(round.step), sideBody.current, showSide);
    });
    return () => cancelAnimationFrame(frame);
  }, [round.step, round.revealed, views, showText, showSide]);

  const textView = useAnimatedRef<Animated.ScrollView>();
  const { ref: followText, ...textProps } = text.scrollProps;
  const { position } = text;
  const scroller = useMemo(() => ({ view: textView, position }), [textView, position]);
  const attachText = useCallback(
    (node: Animated.ScrollView | null) => {
      followText(node as unknown as ScrollViewInstance | null);
      if (node) textView(node);
    },
    [followText, textView],
  );

  const rightCount = steps.filter((step) => step.right).length;
  const block = (state: StepState) => (
    <StepBlock
      item={item}
      state={state}
      onAnswer={(choice) => {
        const { step } = state;
        const tapped = !isCustomStep(step) || step.mode === "single" || step.mode === "spot";
        answer(state.at, choice, tapped);
      }}
      update={frozen ? undefined : update}
    />
  );

  const head = (
    <>
      <View style={styles.head}>
        <Text style={styles.kind}>{kindLabel(item)}</Text>
        {round.revealed ? (
          <Animated.Text entering={swapIn} style={styles.kind}>
            答對{" "}
            <Text style={styles.score}>
              {rightCount} / {steps.length}
            </Text>
          </Animated.Text>
        ) : null}
      </View>
      {item.title ? <Text style={styles.title}>{item.title}</Text> : null}
      {isComposed(item) && item.instructions ? (
        <Text style={styles.instructions}>{item.instructions}</Text>
      ) : null}
    </>
  );
  const passage = item.passage ? (
    <View style={[styles.card, styles.flex]}>
      <Animated.ScrollView
        {...textProps}
        ref={attachText}
        style={styles.flex}
        contentContainerStyle={styles.passage}
        showsVerticalScrollIndicator={false}
      >
        <View ref={passageBody} collapsable={false} style={styles.passageBody}>
          {head}
          <Passage
            text={item.passage}
            steps={steps}
            frozen={frozen}
            onPick={go}
            onView={onBlank}
          />
        </View>
      </Animated.ScrollView>
      <ScrollMore visible={text.more} onPress={text.scrollToEnd} bottom={8} />
    </View>
  ) : null;
  const options =
    bank && !round.revealed ? (
      <Bank bank={bank} steps={steps} disabled={frozen} onPick={takeOption} />
    ) : null;

  const body = wide ? (
    <View style={styles.columns}>
      {passage}
      <View style={styles.flex}>
        <View style={styles.flex}>
          <ScrollView
            {...side.scrollProps}
            contentContainerStyle={styles.sideContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View ref={sideBody} collapsable={false} style={styles.blocks}>
              {passage ? null : <View style={[styles.card, styles.padded]}>{head}</View>}
              {options ? (
                <BankSection disabled={frozen} style={[styles.card, styles.bankCard]}>
                  {options}
                </BankSection>
              ) : (
                steps.map((state) => (
                  <View
                    key={state.at}
                    ref={(view) => {
                      if (view) views.blocks.set(state.at, view);
                      else views.blocks.delete(state.at);
                    }}
                    collapsable={false}
                    onTouchStart={() => {
                      if (!state.active) update((current) => goToStep(current, state.at));
                    }}
                    style={[styles.card, styles.block]}
                  >
                    <Tone on={state.active} style={styles.blockOn} />
                    {block(state)}
                  </View>
                ))
              )}
            </View>
          </ScrollView>
          <ScrollMore visible={side.more} onPress={side.scrollToEnd} bottom={8} />
        </View>
        {footer}
      </View>
    </View>
  ) : (
    <View style={[styles.stack, typing && styles.typing]}>
      {passage ?? <View style={[styles.card, styles.padded]}>{head}</View>}
      <BankSection
        disabled={!options || frozen}
        style={[
          styles.card,
          styles.dock,
          item.passage ? { maxHeight: typing ? "76%" : "52%" } : styles.flex,
        ]}
      >
        {/* Blanks of a short word bank are picked in the passage itself. */}
        {options && item.kind === "wordBank" ? null : (
          <Pager steps={steps} folded={folded} onGo={go} onFold={() => setFolded(!folded)} />
        )}
        {folded ? null : (
          <ScrollView
            {...side.scrollProps}
            style={styles.dockScroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {options ?? (
              <Animated.View key={active.at} entering={swapIn} style={styles.dockBody}>
                {block(active)}
              </Animated.View>
            )}
          </ScrollView>
        )}
      </BankSection>
      {/* The keyboard leaves room for the question, not for this too. */}
      <View style={typing && styles.gone}>{footer}</View>
    </View>
  );
  if (!bank) return body;
  return (
    <DragLayer<Carried> onDrop={drop} scroller={scroller} style={styles.flex}>
      {body}
    </DragLayer>
  );
}

/** Where the shared options lie; one dragged out of the passage comes back here. */
function BankSection({
  disabled,
  style,
  children,
}: {
  disabled: boolean;
  style: React.ComponentProps<typeof View>["style"];
  children: ReactNode;
}) {
  const { ref } = useDropZone(BANK_ZONE, { disabled });
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
    </View>
  );
}

function Pager({
  steps,
  folded,
  onGo,
  onFold,
}: {
  steps: StepState[];
  folded: boolean;
  onGo: (at: number) => void;
  onFold: () => void;
}) {
  return (
    <View style={styles.pager}>
      <ScrollView
        horizontal
        accessibilityLabel="小題"
        contentContainerStyle={styles.numbers}
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        style={styles.flex}
      >
        {steps.map((state) => {
          const { at, value, revealed, right, active } = state;
          return (
            <PressableScale
              key={at}
              scaleTo={0.92}
              accessibilityRole="button"
              accessibilityLabel={`第 ${numberOf(state)} 題`}
              accessibilityState={{ selected: active }}
              hitSlop={2}
              onPress={() => onGo(at)}
              style={styles.number}
            >
              <Tone on={!revealed && !isOpen(value)} style={[styles.numberTone, styles.answered]} />
              <Tone on={right} style={[styles.numberTone, styles.numberRight]} />
              <Tone on={revealed && !right} style={[styles.numberTone, styles.numberWrong]} />
              <Tone on={active} style={[styles.numberTone, styles.numberOn]} />
              <Text
                style={[
                  styles.numberText,
                  !isOpen(value) && !revealed && { color: colors.accentInk },
                  revealed && { color: right ? colors.positiveInk : colors.dangerInk },
                  active && { color: colors.canvas },
                ]}
              >
                {numberOf(state)}
              </Text>
            </PressableScale>
          );
        })}
      </ScrollView>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={folded ? "展開作答區" : "收起作答區"}
        accessibilityState={{ expanded: !folded }}
        hitSlop={4}
        onPress={() => {
          haptics.select();
          onFold();
        }}
        style={styles.fold}
      >
        <SymbolView
          name={folded ? "chevron.up" : "chevron.down"}
          size={15}
          weight="bold"
          tintColor={colors.inkMuted}
        />
      </PressableScale>
    </View>
  );
}

/** The shared options. One in use stays where it was, dimmed, so nothing jumps; tapping it moves it here. */
function Bank({
  bank,
  steps,
  disabled,
  onPick,
}: {
  bank: string[];
  steps: StepState[];
  disabled: boolean;
  onPick: (option: number) => void;
}) {
  const sentences = bank.some((option) => option.length > 32);
  return (
    <View accessibilityLabel="選項" style={sentences ? styles.sentences : styles.words}>
      {bank.map((option, index) => {
        const holder = steps.find((state) => state.value === index);
        const locked = disabled || Boolean(holder?.revealed);
        const used = holder !== undefined;
        return (
          <Draggable
            key={index}
            data={{ option: index, from: null } satisfies Carried}
            label={option}
            // Words are only for dragging; sentences fill a list that scrolls.
            hold={sentences}
            disabled={locked || used}
          >
            <Animated.View style={[fade, { opacity: used ? 0.4 : 1 }]}>
              <PressableScale
                scaleTo={0.96}
                accessibilityRole="button"
                accessibilityLabel={used ? `${option}，已用在第 ${numberOf(holder)} 格` : option}
                accessibilityState={{ disabled: locked }}
                disabled={locked}
                onPress={() => onPick(index)}
                style={styles.option}
              >
                <Text style={styles.optionLetter}>
                  {used ? numberOf(holder) : String.fromCharCode(65 + index)}
                </Text>
                <Text
                  numberOfLines={sentences && used ? 1 : undefined}
                  style={[styles.optionText, sentences && styles.sentence]}
                >
                  {option}
                </Text>
              </PressableScale>
            </Animated.View>
          </Draggable>
        );
      })}
    </View>
  );
}

/** One question: what is asked, its answer, and once checked, why. */
function StepBlock({
  item,
  state,
  onAnswer,
  update,
}: {
  item: PracticeItem;
  state: StepState;
  onAnswer: (choice: Choice | null) => void;
  update?: Update;
}) {
  const { step, at, value, revealed, right } = state;
  const wide = useWide();
  const shared = Boolean(bankOf(item));
  const answer = rightAnswerText(step);
  const word = promptWord(item, step);
  const written = isCustomStep(step) && step.mode === "write" ? step : null;
  const answered = answeredText(step, value);
  return (
    <View style={styles.step}>
      {/* On a phone the row of numbers above already says which blank this is. */}
      {wide || revealed || step.prompt ? (
        <View style={styles.stepHead}>
          <View style={styles.stepMark}>
            {revealed && !written ? (
              <SymbolView
                name={right ? "checkmark" : "xmark"}
                size={15}
                weight="bold"
                tintColor={right ? colors.positiveInk : colors.dangerInk}
              />
            ) : (
              <Text style={styles.stepNumber}>{numberOf(state)}</Text>
            )}
          </View>
          <Text
            style={[
              styles.prompt,
              hasLatin(step.prompt || answer) ? latin.medium : styles.promptZh,
              !step.prompt && latin.semibold,
            ]}
          >
            {step.prompt || (revealed ? answer : "")}
          </Text>
          {revealed && word ? <MarkStar word={word} /> : null}
        </View>
      ) : null}
      {shared ? null : (
        <Answer step={step} value={value} revealed={revealed} onChange={onAnswer} />
      )}
      {revealed ? (
        <Animated.View entering={swapIn} style={styles.after}>
          {shared && !right ? (
            <Text style={styles.yours}>
              你的答案：<Text style={hasLatin(answered) && latin.semibold}>{answered}</Text>
            </Text>
          ) : null}
          <TypedVerdict
            step={step}
            value={value}
            right={right}
            onAccept={
              update
                ? () => {
                    haptics.success();
                    update((current) => acceptTyped(current, at));
                  }
                : undefined
            }
          />
          {written ? (
            <>
              <Reference step={written} />
              <SelfScore
                value={value}
                onScore={
                  update
                    ? (score) => update((current) => scoreWritten(current, current.index, at, score))
                    : undefined
                }
              />
            </>
          ) : null}
          <ExplanationBlock item={item} step={step} chosen={value} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gone: { display: "none" },
  typing: { paddingBottom: 8 },
  stack: { flex: 1, gap: 8, paddingHorizontal: 10 },
  columns: { flex: 1, flexDirection: "row", gap: 10, paddingHorizontal: 16 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.hero,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  padded: { padding: 18, gap: 8 },
  passage: { paddingHorizontal: 18, paddingVertical: 16 },
  passageBody: { gap: 8 },
  head: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  kind: { ...type.hint, fontWeight: "500", color: colors.inkMuted },
  score: { ...latin.semibold, color: colors.ink },
  title: { ...latin.bold, fontSize: 18, color: colors.ink },
  instructions: { ...type.body, color: colors.inkMuted },
  dock: { padding: 10, gap: 8 },
  dockScroll: { flexGrow: 0, flexShrink: 1 },
  dockBody: { paddingHorizontal: 4, paddingBottom: 6 },
  sideContent: { paddingBottom: 8 },
  blocks: { gap: 8 },
  bankCard: { padding: 14 },
  block: { padding: 16 },
  blockOn: { borderRadius: radius.hero, borderWidth: 1.5, borderColor: colors.ink },
  pager: { flexDirection: "row", alignItems: "center", gap: 4 },
  numbers: { gap: 5 },
  number: {
    minWidth: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: colors.surfaceRaised,
  },
  numberTone: { borderRadius: 12 },
  answered: { backgroundColor: colors.accentSoft },
  numberRight: { backgroundColor: colors.positiveSoft },
  numberWrong: { backgroundColor: colors.dangerSoft },
  numberOn: { backgroundColor: colors.ink },
  numberText: { ...latin.semibold, fontSize: 15, color: colors.inkMuted },
  fold: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  words: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  sentences: { gap: 7 },
  option: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: colors.surfaceRaised,
  },
  optionLetter: { ...latin.semibold, fontSize: 12, color: colors.inkMuted },
  optionText: { ...latin.semibold, flexShrink: 1, fontSize: 16, color: colors.ink },
  sentence: { ...latin.medium, fontSize: 15, lineHeight: 21 },
  step: { gap: 10 },
  stepHead: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  stepMark: { minWidth: 20, height: 24, alignItems: "center", justifyContent: "center" },
  stepNumber: { ...latin.semibold, fontSize: 14, color: colors.inkMuted },
  prompt: { flex: 1, fontSize: 17, lineHeight: 24, color: colors.ink },
  promptZh: { fontWeight: "600" },
  after: { gap: 9 },
  yours: { ...type.body, color: colors.dangerInk },
});
