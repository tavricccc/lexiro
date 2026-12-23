import { router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { ExamCard } from "@/components/practice/exam-card";
import { PracticeCard } from "@/components/practice/practice-card";
import { Results } from "@/components/practice/results";
import { MarksContext, useSetWords } from "@/components/practice/review";
import { useWide } from "@/components/practice/use-wide";
import { Button } from "@/components/ui/button";
import {
  CONTENT_MAX_WIDTH,
  EmptyState,
  PageCover,
  SPLIT_MAX_WIDTH,
} from "@/components/ui/layout";
import { SheetHeader } from "@/components/ui/sheet-header";
import { usePageReady } from "@/components/ui/use-page-ready";
import { calendarDay, normalizeWord } from "@/core/contract";
import { isRight, isWritten } from "@/core/domain/custom";
import {
  finished,
  isPaper,
  newAnswers,
  newRound,
  resume,
  type Round,
} from "@/core/domain/round";
import { recordAnswer } from "@/data/learning";
import { loadRound, saveRound } from "@/data/round-store";
import { haptics } from "@/lib/haptics";
import { colors, space } from "@/lib/theme";

const open = () => {
  const round = loadRound();
  return round && resume(round);
};

/** Tells by touch how an answer just shown turned out. */
function feel(before: Round, after: Round) {
  if (after.exam || finished(after) || before.index !== after.index) return;
  const closed = after.shown.length > before.shown.length;
  if (!closed && (before.revealed || !after.revealed)) return;
  const item = after.items[after.index];
  const card = after.choices[after.index];
  const whole = isPaper(item) && !closed;
  const steps = whole
    ? item.steps.map((_, at) => at)
    : [closed ? after.shown[after.shown.length - 1] : after.step];
  if (steps.every((at) => isRight(item.steps[at], card[at]))) haptics.success();
  else if (!whole && (card[steps[0]] === null || isWritten(card[steps[0]]))) haptics.tap();
  else haptics.error();
}

export default function SessionScreen() {
  const [round, setRound] = useState<Round | null>(open);
  const headerHeight = useHeaderHeight();
  const wide = useWide();
  const ready = usePageReady();
  const [repeated, setRepeated] = useState(false);

  // Answers are recorded from the latest round outside the state update, which must stay pure.
  const latest = useRef(round);
  useLayoutEffect(() => {
    latest.current = round;
  }, [round]);
  // A round this screen starts itself; after that, every change saves it.
  const id = round?.id;
  useEffect(() => {
    if (latest.current && !finished(latest.current)) saveRound(latest.current);
  }, [id]);
  const update = useCallback((change: (round: Round) => Round) => {
    const before = latest.current;
    if (!before) return;
    const after = change(before);
    if (after === before) return;
    const day = calendarDay(new Date());
    for (const answer of newAnswers(before, after)) recordAnswer({ ...answer, day });
    feel(before, after);
    latest.current = after;
    if (!finished(after)) saveRound(after);
    setRound(after);
  }, []);

  const words = useSetWords(round?.setIds ?? []);
  const mark = useCallback(
    (word: string, on: boolean) =>
      update((current) => {
        const rest = (current.marked ?? []).filter(
          (entry) => normalizeWord(entry) !== normalizeWord(word),
        );
        return { ...current, marked: on ? [...rest, word] : rest };
      }),
    [update],
  );
  const marks = useMemo(
    () => ({ words, marked: round?.marked ?? [], mark }),
    [words, round?.marked, mark],
  );

  if (!round) {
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
      {finished(round) ? (
        <>
          <SheetHeader title="" />
          <Results
            round={round}
            update={update}
            onAgain={(items) => {
              haptics.confirm();
              setRound(newRound(items, round.setIds, { check: round.check }));
              setRepeated(true);
            }}
          />
        </>
      ) : !ready ? (
        <View style={styles.root}>
          <SheetHeader title="" />
        </View>
      ) : (
        <KeyboardAvoidingView
          behavior="padding"
          style={[styles.root, { paddingTop: headerHeight }]}
        >
          <View style={[styles.column, { maxWidth: wide ? SPLIT_MAX_WIDTH : CONTENT_MAX_WIDTH }]}>
            {round.exam ? (
              <ExamCard key={round.id} round={round} update={update} />
            ) : (
              <PracticeCard key={round.id} round={round} arrives={repeated} update={update} />
            )}
          </View>
        </KeyboardAvoidingView>
      )}
      {ready ? <PageCover /> : null}
    </MarksContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  column: { flex: 1, width: "100%", alignSelf: "center" },
});
