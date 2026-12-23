import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { CONTENT_MAX_WIDTH } from "@/components/ui/layout";
import { slideNext } from "@/components/ui/motion";
import { ScrollMore, useScrollMore } from "@/components/ui/scroll-more";
import { gradingPrompt } from "@/core/domain/agent-examples";
import { isCustomStep, isWritten } from "@/core/domain/custom";
import { clock, examScore } from "@/core/domain/exam";
import type { PracticeItem } from "@/core/domain/practice";
import { result, scoreWritten, toRecord, type Round } from "@/core/domain/round";
import { keepRound } from "@/data/history";
import { clearRound } from "@/data/round-store";
import { haptics } from "@/lib/haptics";
import { colors, hasLatin, latin, radius, space, type } from "@/lib/theme";
import { toast } from "@/platform/toast";
import type { Update } from "./paper";
import { duration, kindLabel, RoundReview, ScoreCard } from "./review";
import { Reference, SelfScore } from "./step-parts";

/** A finished round: its score, what was written, and what was missed. */
export function Results({
  round,
  update,
  onAgain,
}: {
  round: Round;
  update: Update;
  onAgain: (items: PracticeItem[]) => void;
}) {
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const padding = Math.max(insets.bottom, 24) + 16;
  const page = useScrollMore({ blank: padding });
  const outcome = useMemo(() => result(round), [round]);
  const exam = useMemo(() => (round.exam ? examScore(round) : null), [round]);
  const [endedAt] = useState(() => Date.now());

  useEffect(() => {
    haptics.success();
  }, []);

  // Kept in the history as it finished, and again when a star or a score changes here.
  useEffect(() => {
    keepRound(toRecord(round, new Date(endedAt)));
    clearRound();
  }, [round, endedAt]);

  const written = round.items.flatMap((item, card) =>
    item.steps.flatMap((step, at) => {
      const choice = round.choices[card]?.[at];
      return isCustomStep(step) && step.mode === "write" && isWritten(choice)
        ? [{ item, step, card, at, choice }]
        : [];
    }),
  );
  const copy = (text: string) => {
    void Clipboard.setStringAsync(text).then(() => {
      haptics.success();
      toast.success("已複製，貼給 AI 就會幫你改");
    });
  };
  const missed = outcome.missed.length > 0;

  return (
    <Animated.View entering={slideNext} style={styles.root}>
      <ScrollView
        {...page.scrollProps}
        style={styles.root}
        contentContainerStyle={[
          styles.content,
          { paddingTop: headerHeight + 16, paddingBottom: padding },
        ]}
      >
        <View style={styles.column}>
          <ScoreCard
            label={
              outcome.waiting
                ? `還有 ${outcome.waiting} 題要自己評分`
                : exam
                  ? "模擬考"
                  : "這一輪完成了"
            }
            total={outcome.total}
            correct={outcome.correct}
            waiting={outcome.waiting}
            marked={(round.marked ?? []).length}
            points={exam ?? undefined}
            time={round.exam ? clock(round.exam.spent) : duration(round.startedAt, endedAt)}
          >
            {missed ? (
              <Button
                label={`再練錯的 ${outcome.missed.length} 題`}
                icon="arrow.counterclockwise"
                variant="primary"
                size="lg"
                onPress={() => onAgain(outcome.missed)}
                style={styles.retry}
              />
            ) : null}
            <Button
              label="完成"
              trailingIcon="arrow.right"
              variant={missed ? "heroGhost" : "primary"}
              size="lg"
              onPress={() => router.replace("/(tabs)/today")}
              style={styles.done}
            />
          </ScoreCard>
          {written.map(({ item, step, card, at, choice }) => (
            <View key={`${card}-${at}`} style={styles.written}>
              <View style={styles.writtenHead}>
                <Text style={styles.kind}>{kindLabel(item)}</Text>
                <Button
                  label="請 AI 改"
                  icon="doc.on.doc"
                  size="sm"
                  variant="ghost"
                  haptic="none"
                  onPress={() => copy(gradingPrompt(item, step, choice.text))}
                />
              </View>
              <Text style={styles.prompt}>{step.prompt}</Text>
              <Text selectable style={[styles.answer, hasLatin(choice.text) && latin.medium]}>
                {choice.text}
              </Text>
              <Reference step={step} />
              <SelfScore
                essay={item.kind === "writing"}
                value={choice}
                onScore={(score) => update((current) => scoreWritten(current, card, at, score))}
              />
            </View>
          ))}
          <RoundReview
            items={round.items}
            choices={round.choices}
            marked={round.marked ?? []}
            written={false}
          />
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
  content: { paddingHorizontal: space.gutter },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center", gap: 14 },
  retry: { flex: 1.4 },
  done: { flex: 1 },
  written: {
    gap: 12,
    padding: 16,
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  writtenHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  kind: { ...type.hint, fontWeight: "500", color: colors.inkMuted },
  prompt: { fontSize: 16, lineHeight: 24, fontWeight: "600", color: colors.ink },
  answer: { fontSize: 16, lineHeight: 25, color: colors.ink },
});
