import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { slideBack, slideNext, swapIn, swapOut } from "@/components/ui/motion";
import { PressableScale } from "@/components/ui/pressable-scale";
import { ScrollMore, useScrollMore } from "@/components/ui/scroll-more";
import { barButton, SheetHeader } from "@/components/ui/sheet-header";
import { clock } from "@/core/domain/exam";
import { TASK_LABELS } from "@/core/domain/labels";
import {
  currentStep,
  fill,
  goToCard,
  handIn,
  isOpen,
  isPaper,
  type Round,
} from "@/core/domain/round";
import { haptics } from "@/lib/haptics";
import { colors, latin, space, type } from "@/lib/theme";
import { toast } from "@/platform/toast";
import { Paper, type Update } from "./paper";
import { StepCard } from "./step-card";

/** From here on the clock is red. */
const LAST_MINUTES = 5 * 60;

/** Seconds left, counted only while the exam is on screen; time up hands it in. */
function useExamClock(round: Round, update: Update) {
  const exam = round.exam!;
  const [spent, setSpent] = useState(exam.spent);
  const now = useRef(exam.spent);
  const total = exam.minutes * 60;
  const keep = useCallback(
    (current: Round): Round =>
      current.exam
        ? { ...current, exam: { ...current.exam, spent: Math.round(now.current) } }
        : current,
    [],
  );
  useEffect(() => {
    let last = performance.now();
    let saved = now.current;
    const timer = setInterval(() => {
      const time = performance.now();
      // An app put away wakes to one long tick, which was not spent on the exam.
      now.current += Math.min(5, (time - last) / 1000);
      last = time;
      setSpent(now.current);
      if (now.current >= total) {
        clearInterval(timer);
        haptics.warning();
        toast("時間到，已經交卷了。");
        update((current) => handIn(keep(current)));
      } else if (now.current - saved >= 10) {
        saved = now.current;
        update(keep);
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      update(keep);
    };
  }, [total, update, keep]);
  return { left: total - spent, keep };
}

/** A mock exam: any card at any time, every answer changeable, nothing shown until it is handed in. */
export function ExamCard({ round, update }: { round: Round; update: Update }) {
  const insets = useSafeAreaInsets();
  const { left, keep } = useExamClock(round, update);
  const [sheet, setSheet] = useState(false);
  const item = round.items[round.index];
  const step = currentStep(round)!;
  const last = round.index + 1 === round.items.length;
  const bottom = Math.max(insets.bottom, 14);

  const [place, setPlace] = useState({ index: round.index, back: false });
  if (place.index !== round.index) {
    setPlace({ index: round.index, back: round.index < place.index });
  }

  const go = (index: number) => update((current) => goToCard(current, index));
  const finish = () => {
    const open = round.items.reduce(
      (sum, entry, card) =>
        sum + entry.steps.filter((_, at) => isOpen(round.choices[card]?.[at])).length,
      0,
    );
    haptics.warning();
    Alert.alert(
      "要交卷嗎？",
      open ? `還有 ${open} 題沒寫，交卷後不能再改。` : "交卷後不能再改。",
      [
        { text: "繼續寫", style: "cancel" },
        { text: "交卷", onPress: () => update((current) => handIn(keep(current))) },
      ],
    );
  };

  const footer = (
    <View style={[styles.nav, { paddingBottom: bottom }]}>
      <Button
        label="上一題"
        variant="secondary"
        size="lg"
        disabled={round.index === 0}
        onPress={() => go(round.index - 1)}
        style={styles.flex}
      />
      <Button
        label={last ? "交卷" : "下一題"}
        trailingIcon={last ? "flag.checkered" : "arrow.right"}
        size="lg"
        onPress={() => (last ? finish() : go(round.index + 1))}
        style={styles.next}
      />
    </View>
  );

  return (
    <>
      <SheetHeader
        title="模擬考"
        items={[
          barButton(
            sheet ? "回到題目" : "答案卡",
            sheet ? "doc.text" : "square.grid.3x3",
            () => setSheet(!sheet),
          ),
        ]}
        closeLabel="離開（時間會暫停）"
      />
      <View style={styles.top}>
        <Text
          accessibilityLabel={`剩餘時間 ${clock(left)}`}
          style={[styles.clock, left <= LAST_MINUTES && styles.late]}
        >
          {clock(left)}
        </Text>
        <Text style={styles.count}>
          {round.index + 1} / {round.items.length}
        </Text>
        <Button label="交卷" size="sm" variant="secondary" haptic="none" onPress={finish} />
      </View>
      {sheet ? (
        <AnswerSheet
          round={round}
          onPick={(card, at) => {
            haptics.select();
            setSheet(false);
            update((current) => ({ ...goToCard(current, card), step: at }));
          }}
        />
      ) : (
        <LayoutAnimationConfig skipEntering>
          <Animated.View
            key={round.index}
            entering={place.back ? slideBack : slideNext}
            exiting={swapOut}
            style={styles.flex}
          >
            {isPaper(item, true) ? (
              <Paper round={round} update={update} footer={footer} />
            ) : (
              <StepCard
                item={item}
                step={step}
                at={round.step}
                value={round.choices[round.index]?.[round.step]}
                revealed={false}
                onPick={(choice) => {
                  haptics.select();
                  update((current) => fill(current, current.step, choice));
                }}
                onChange={(choice) => update((current) => fill(current, current.step, choice))}
                footer={footer}
                footerHeight={60 + bottom}
              />
            )}
          </Animated.View>
        </LayoutAnimationConfig>
      )}
    </>
  );
}

/** Every answer of the paper, numbered through, by part. */
function AnswerSheet({
  round,
  onPick,
}: {
  round: Round;
  onPick: (card: number, at: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const padding = Math.max(insets.bottom, 20) + 12;
  const page = useScrollMore({ blank: padding });
  const cells = round.items.flatMap((entry, card) =>
    entry.steps.map((_, at) => ({
      kind: entry.kind,
      card,
      at,
      empty: isOpen(round.choices[card]?.[at]),
    })),
  );
  const parts = [...new Set(cells.map((cell) => cell.kind))];
  return (
    <View style={styles.flex}>
      <ScrollView
        {...page.scrollProps}
        contentContainerStyle={[styles.sheet, { paddingBottom: padding }]}
      >
        {parts.map((kind) => (
          <Animated.View key={kind} entering={swapIn} style={styles.part}>
            <Text style={styles.partTitle}>{TASK_LABELS[kind]}</Text>
            <View style={styles.cells}>
              {cells.map((cell, index) =>
                cell.kind === kind ? (
                  <PressableScale
                    key={index}
                    scaleTo={0.92}
                    accessibilityRole="button"
                    accessibilityLabel={`第 ${index + 1} 題${cell.empty ? "，還沒寫" : ""}`}
                    accessibilityState={{ selected: cell.card === round.index }}
                    onPress={() => onPick(cell.card, cell.at)}
                    style={[
                      styles.cell,
                      !cell.empty && styles.cellFilled,
                      cell.card === round.index && styles.cellHere,
                    ]}
                  >
                    <Text style={[styles.cellText, !cell.empty && styles.cellTextFilled]}>
                      {index + 1}
                    </Text>
                  </PressableScale>
                ) : null,
              )}
            </View>
          </Animated.View>
        ))}
      </ScrollView>
      <ScrollMore
        visible={page.more}
        onPress={page.scrollToEnd}
        bottom={Math.max(insets.bottom, 8) + 8}
      />
    </View>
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
  clock: {
    ...latin.semibold,
    flex: 1,
    fontSize: 22,
    color: colors.ink,
    fontVariant: ["tabular-nums"],
  },
  late: { color: colors.dangerInk },
  count: { ...latin.medium, fontSize: 14, color: colors.inkMuted },
  nav: { flexDirection: "row", gap: 8, paddingTop: 8 },
  next: { flex: 1.6 },
  sheet: { gap: 20, paddingHorizontal: space.gutter, paddingTop: 6 },
  part: { gap: 8 },
  partTitle: { ...type.hint, fontWeight: "600", color: colors.inkMuted, paddingHorizontal: 4 },
  cells: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  cell: {
    width: 46,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderCurve: "continuous",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: colors.surface,
  },
  cellFilled: { backgroundColor: colors.contrast },
  cellHere: { borderColor: colors.ink },
  cellText: { ...latin.semibold, fontSize: 15, color: colors.inkMuted },
  cellTextFilled: { color: colors.onContrast },
});
