import { memo, useMemo } from "react";
import { StyleSheet, Text, useWindowDimensions, View, type ViewInstance } from "react-native";

import { PressableScale } from "@/components/ui/pressable-scale";
import { Tone } from "@/components/ui/tone";
import Animated from "react-native-reanimated";
import type { Choice, CustomStep } from "@/core/domain/custom";
import { passageParts, type Step } from "@/core/domain/practice";
import { colors, latin, radius } from "@/lib/theme";
import { Draggable, useDropZone } from "./drag";

/** One step of a passage as the views around it need it. */
export interface StepState {
  at: number;
  step: Step | CustomStep;
  value: Choice | null | undefined;
  revealed: boolean;
  right: boolean;
  active: boolean;
}

/** What a drag carries: an option, and the step it came from when it was already placed. */
export interface Carried {
  option: number;
  from: number | null;
}

export const blankZone = (at: number) => `blank-${at}`;

type Token =
  /** `run` is on the first word of a stretch: all of it, for VoiceOver to read in one go. */
  | { word: string; run?: string }
  /** What touches the blank stays on its line. */
  | { blank: number; before: string; after: string };

/** The passage as paragraphs of words and blanks, so a blank can sit in the flow of the text as a view. */
function paragraphsOf(passage: string): Token[][] {
  const paragraphs: Token[][] = [[]];
  let glued = "";
  for (const part of passageParts(passage)) {
    const line = paragraphs[paragraphs.length - 1];
    if (typeof part === "number") {
      line.push({ blank: part, before: glued, after: "" });
      glued = "";
      continue;
    }
    part.split(/\s*\n\s*/).forEach((text, index, all) => {
      if (index) paragraphs.push([]);
      const words = text.split(/\s+/);
      const target = paragraphs[paragraphs.length - 1];
      const previous = target[target.length - 1];
      // Text that starts or ends without a space touches the blank beside it.
      if (previous && "blank" in previous && words[0]) previous.after = words.shift()!;
      if (index === all.length - 1 && words.length > 1 && words[words.length - 1]) glued = words.pop()!;
      const kept = words.filter(Boolean);
      kept.forEach((word, at) => target.push(at ? { word } : { word, run: kept.join(" ") }));
    });
  }
  if (glued) paragraphs[paragraphs.length - 1].push({ word: glued, run: glued });
  return paragraphs.filter((paragraph) => paragraph.length);
}

/** A passage without blanks, or one whose blanks are tapped, filled and dragged between. */
export const Passage = memo(function Passage({
  text,
  steps,
  frozen,
  onPick,
  onView,
}: {
  text: string;
  steps: StepState[];
  frozen: boolean;
  onPick: (at: number) => void;
  /** Each blank's view, for bringing it on screen. */
  onView: (at: number, view: ViewInstance | null) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const paragraphs = useMemo(() => paragraphsOf(text), [text]);
  if (!paragraphs.some((tokens) => tokens.some((token) => "blank" in token))) {
    return (
      <Text selectable style={[styles.text, styles.plain]}>
        {text}
      </Text>
    );
  }
  const gap = 4.6 * fontScale;
  return (
    <View style={styles.paragraphs}>
      {paragraphs.map((tokens, index) => (
        <View key={index} style={[styles.paragraph, { columnGap: gap }]}>
          {tokens.map((token, at) => {
            if ("word" in token) {
              return (
                <Text
                  key={at}
                  accessible={Boolean(token.run)}
                  accessibilityElementsHidden={!token.run}
                  accessibilityLabel={token.run}
                  style={styles.text}
                >
                  {token.word}
                </Text>
              );
            }
            const state = steps.find(({ step }) => "blank" in step && step.blank === token.blank);
            if (!state) return null;
            return (
              <View key={at} style={styles.blankLine}>
                {token.before ? <Text style={styles.text}>{token.before}</Text> : null}
                <Blank
                  number={token.blank}
                  state={state}
                  frozen={frozen}
                  onPick={onPick}
                  onView={onView}
                />
                {token.after ? <Text style={styles.text}>{token.after}</Text> : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
});

/** A blank: tap to pick it out, drop an option on it, or drag what it holds elsewhere. */
function Blank({
  state,
  number,
  frozen,
  onPick,
  onView,
}: {
  state: StepState;
  number: number;
  frozen: boolean;
  onPick: (at: number) => void;
  onView: (at: number, view: ViewInstance | null) => void;
}) {
  const { at, value, revealed, right, active } = state;
  const step = state.step as Step;
  const held = typeof value === "number" ? value : null;
  const still = revealed || frozen;
  const words = held === null ? null : step.options[held];
  const { ref, over } = useDropZone(blankZone(at), { disabled: still, scrolls: true });
  return (
    <View
      ref={(view) => {
        ref(view);
        onView(at, view);
      }}
      collapsable={false}
      style={styles.shrink}
    >
      <Draggable
        data={{ option: held ?? 0, from: at } satisfies Carried}
        label={words ?? ""}
        hold
        disabled={still || held === null}
      >
        <PressableScale
          scaleTo={0.96}
          accessibilityRole="button"
          accessibilityLabel={`第 ${number} 格${words ? `：${words}` : ""}`}
          accessibilityState={{ selected: active }}
          hitSlop={{ top: 5, bottom: 5, left: 3, right: 3 }}
          onPress={() => onPick(at)}
          style={styles.blank}
        >
          <Tone on={!revealed && words !== null} style={[styles.fill, styles.held]} />
          <Tone on={right} style={[styles.fill, styles.right]} />
          <Tone on={revealed && !right} style={[styles.fill, styles.wrong]} />
          <Animated.View pointerEvents="none" style={[styles.over, over]} />
          <Tone on={active} outset={2} style={styles.active} />
          {words === null || revealed ? <Text style={styles.number}>{number}</Text> : null}
          {words !== null || revealed ? (
            <Text
              style={[
                styles.answer,
                styles.shrink,
                revealed && (right ? styles.answerRight : styles.answerWrong),
              ]}
            >
              {revealed && !right && words ? (
                <Text style={styles.struck}>{words}</Text>
              ) : null}
              {revealed && !right && words ? " " : null}
              {revealed ? step.options[step.answer] : words}
            </Text>
          ) : null}
        </PressableScale>
      </Draggable>
    </View>
  );
}

const styles = StyleSheet.create({
  text: { ...latin.medium, fontSize: 17, lineHeight: 34, color: colors.ink },
  plain: { lineHeight: 30 },
  paragraphs: { gap: 10 },
  paragraph: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  blankLine: { flexDirection: "row", alignItems: "center", maxWidth: "100%" },
  shrink: { flexShrink: 1 },
  blank: {
    minWidth: 58,
    minHeight: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    marginVertical: 3,
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: radius.chip,
    borderCurve: "continuous",
    backgroundColor: colors.surfacePressed,
  },
  fill: { borderRadius: radius.chip, backgroundColor: colors.surface },
  held: { backgroundColor: colors.accentSoft },
  right: { backgroundColor: colors.positiveSoft },
  wrong: { backgroundColor: colors.dangerSoft },
  over: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.chip,
    borderCurve: "continuous",
    backgroundColor: colors.highlight,
  },
  active: { borderRadius: radius.chip + 2, borderWidth: 2, borderColor: colors.ink },
  number: { ...latin.medium, fontSize: 13, color: colors.inkMuted },
  answer: { ...latin.semibold, fontSize: 16, lineHeight: 23, color: colors.accentInk },
  answerRight: { color: colors.positiveInk },
  answerWrong: { color: colors.dangerInk },
  struck: { ...latin.medium, textDecorationLine: "line-through" },
});
