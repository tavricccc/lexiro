import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { slideBack, slideNext, swapOut } from "@/components/ui/motion";
import { ProgressBar } from "@/components/ui/progress";
import { barButton, SheetHeader } from "@/components/ui/sheet-header";
import { isComplete, isCustomStep, isRight, isWritten } from "@/core/domain/custom";
import {
  acceptTyped,
  advance,
  check,
  choose,
  currentStep,
  fill,
  isPaper,
  lookBack,
  needsScore,
  openSteps,
  scoreWritten,
  type Round,
} from "@/core/domain/round";
import { usePrefs } from "@/data/queries";
import { haptics } from "@/lib/haptics";
import { colors, space } from "@/lib/theme";
import { openLabel, Paper, type Update } from "./paper";
import { StepCard } from "./step-card";
import { SelfScore } from "./step-parts";

/** How long a right answer stays before the round goes on by itself. */
const AUTO_NEXT_MS = 900;

/** The card being practised, answered and checked, with the way back to the ones before. */
export function PracticeCard({
  round: live,
  arrives,
  update,
}: {
  round: Round;
  /** Takes the results' place, instead of coming with the page. */
  arrives: boolean;
  update: Update;
}) {
  const insets = useSafeAreaInsets();
  const typing = useKeyboardState((state) => state.isVisible);
  const focused = useIsFocused();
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

  const goBack = () => {
    setBack(back + 1);
    setLooked(0);
  };
  const next = () => {
    if (back) {
      setBack(back - 1);
      setLooked(0);
    } else update(advance);
  };
  const tapped = !isCustomStep(step) || step.mode === "single";
  const complete = paper ? openSteps(round).length === 0 : isComplete(step, value);
  const scoring =
    !paper &&
    !back &&
    round.revealed &&
    isCustomStep(step) &&
    step.mode === "write" &&
    isWritten(value);
  const waiting = paper && !back && needsScore(round);
  const last =
    !back &&
    round.index + 1 === round.items.length &&
    (paper || round.step + 1 === item.steps.length);

  const goesOn = autoNext && !back && !paper && live.revealed && isRight(step, value);
  useEffect(() => {
    if (!goesOn || !focused) return;
    const timer = setTimeout(() => update(advance), AUTO_NEXT_MS);
    return () => clearTimeout(timer);
  }, [goesOn, focused, live.index, live.step, update]);

  // Looking back brings the card in from the other side.
  const [place, setPlace] = useState({ index: round.index, back: false });
  if (place.index !== round.index) {
    setPlace({ index: round.index, back: round.index < place.index });
  }

  const bottom = typing ? 8 : Math.max(insets.bottom, 14);
  // One button all along: glass fades itself, and must not be faded by a parent.
  const button = round.revealed ? (
    <Button
      label={waiting ? "先幫自己寫的答案評分" : last ? "看結果" : "下一題"}
      trailingIcon={waiting ? undefined : last ? "flag.checkered" : "arrow.right"}
      size="lg"
      disabled={waiting}
      onPress={next}
    />
  ) : (
    <Button
      label={paper ? openLabel(round) : "確認"}
      size="lg"
      haptic="none"
      disabled={!complete}
      hidden={!paper && tapped}
      onPress={() => update(check)}
    />
  );
  const footer = scoring ? (
    <View style={[styles.bar, styles.solid, { paddingBottom: bottom }]}>
      <SelfScore
        essay={item.kind === "writing"}
        value={value}
        onScore={(score) =>
          update((current) => advance(scoreWritten(current, current.index, current.step, score)))
        }
      />
    </View>
  ) : (
    <View
      pointerEvents={round.revealed || paper || !tapped ? "box-none" : "none"}
      style={[styles.bar, { paddingBottom: bottom }]}
    >
      {button}
    </View>
  );
  const covered = round.revealed || !tapped ? 60 + bottom : Math.max(insets.bottom, 20);

  return (
    <>
      <SheetHeader
        title={`${round.index + 1} / ${round.items.length}`}
        items={[
          barButton("上一題", "chevron.left", goBack, {
            disabled: round.index === 0 && (paper || round.step === 0),
          }),
        ]}
        closeLabel="離開練習（進度會保留）"
      />
      <View style={styles.top}>
        <View style={styles.flex}>
          <ProgressBar value={(round.index + (round.revealed ? 1 : 0)) / round.items.length} />
        </View>
        {/* Keeps its place once answered, so the bar does not change length. */}
        <Button
          label="看答案"
          variant="secondary"
          size="sm"
          haptic="none"
          hidden={round.revealed}
          onPress={() => update(check)}
        />
      </View>
      {/* The first question comes with the page; only later ones slide in. */}
      <LayoutAnimationConfig skipEntering={!arrives}>
        <Animated.View
          key={round.index}
          entering={place.back ? slideBack : slideNext}
          exiting={swapOut}
          style={styles.flex}
        >
          {paper ? (
            <Paper
              round={round}
              frozen={back > 0}
              update={back ? (change) => setLooked(change(round).step) : update}
              footer={footer}
            />
          ) : (
            <StepCard
              item={item}
              step={step}
              at={round.step}
              value={value}
              revealed={round.revealed}
              onPick={(choice) => update((current) => choose(current, choice))}
              onChange={(choice) => update((current) => fill(current, current.step, choice))}
              onAccept={
                back
                  ? undefined
                  : () => {
                      haptics.success();
                      update(acceptTyped);
                    }
              }
              onSubmit={() => {
                if (complete) update(check);
              }}
              footer={footer}
              footerHeight={covered}
            />
          )}
        </Animated.View>
      </LayoutAnimationConfig>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: space.gutter,
    paddingTop: 8,
    paddingBottom: 10,
  },
  bar: { paddingTop: 8 },
  solid: { backgroundColor: colors.canvas },
});
