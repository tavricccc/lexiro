import { router, Stack, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";

import {
  duration,
  MarksContext,
  RoundReview,
  ScoreCard,
  useSetWords,
} from "@/components/practice/review";
import { clock, dayLabel, roundTitle, useSetNames } from "@/components/practice/round-row";
import { Button } from "@/components/ui/button";
import { EmptyState, Screen } from "@/components/ui/layout";
import { barMenu } from "@/components/ui/sheet-header";
import { TASK_LABELS } from "@/core/domain/labels";
import { newRound, recordSteps, result } from "@/core/domain/round";
import { errorMessage } from "@/data/api";
import { deleteRound, useRound } from "@/data/history";
import { saveRound } from "@/data/round-store";
import { haptics } from "@/lib/haptics";
import { colors, type } from "@/lib/theme";
import { toast } from "@/platform/toast";

/** One finished round, as it was answered: its score, what was missed and starred, and another go at the misses. */
export default function RoundScreen() {
  const { roundId = "" } = useLocalSearchParams<{ roundId: string }>();
  const { record, loading, error, retry } = useRound(roundId);
  const names = useSetNames();
  const words = useSetWords(record?.setIds ?? []);
  const { missed, waiting } = useMemo(
    () => result(record ?? { items: [], choices: [] }),
    [record],
  );
  // Starring here stars the word in its set; a word from outside the sets shows as it was marked.
  const marks = useMemo(
    () => ({ words, marked: record?.marked ?? [] }),
    [words, record?.marked],
  );

  if (!record) {
    return (
      <>
        <Stack.Screen options={{ title: "練習紀錄" }} />
        <Screen>
          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" color={colors.inkMuted as string} />
            </View>
          ) : (
            <EmptyState
              icon="wifi.exclamationmark"
              title="讀取失敗"
              description={errorMessage(error)}
              action={
                <Button label="重試" icon="arrow.clockwise" variant="secondary" onPress={retry} />
              }
            />
          )}
        </Screen>
      </>
    );
  }

  const again = () => {
    haptics.confirm();
    saveRound(newRound(missed, record.setIds));
    router.push("/session");
  };

  const remove = () => {
    haptics.warning();
    Alert.alert("刪除這輪紀錄？", "這輪的作答已算進進度，刪除紀錄不會改變進度。", [
      { text: "取消", style: "cancel" },
      {
        text: "刪除",
        style: "destructive",
        onPress: () => {
          deleteRound(record.id)
            .then(() => {
              haptics.success();
              router.back();
            })
            .catch((reason) => {
              haptics.error();
              toast.error(errorMessage(reason));
            });
        },
      },
    ]);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: `${dayLabel(record.endedAt)} ${clock(record.endedAt)}`,
          unstable_headerRightItems: () => [
            barMenu("更多動作", "ellipsis", [
              { label: "刪除這輪紀錄", symbol: "trash", destructive: true, onPress: remove },
            ]),
          ],
        }}
      />
      <Screen>
        <MarksContext.Provider value={marks}>
          <Text style={styles.sets} numberOfLines={2}>
            {roundTitle(record, names)}
          </Text>
          <ScoreCard
            label={record.tasks.map((task) => TASK_LABELS[task]).join("、")}
            total={record.total}
            correct={record.correct}
            waiting={waiting}
            marked={record.marked.length}
            time={duration(record.startedAt, record.endedAt)}
          >
            {missed.length ? (
              <Button
                label={`再練錯的 ${missed.length} 題`}
                icon="arrow.counterclockwise"
                variant="primary"
                size="lg"
                haptic="none"
                onPress={again}
                style={styles.again}
              />
            ) : null}
          </ScoreCard>
          <RoundReview
            items={record.items}
            choices={record.choices}
            marked={record.marked}
            partial={recordSteps(record) < record.total}
          />
        </MarksContext.Provider>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 48, alignItems: "center" },
  sets: { ...type.hint, color: colors.inkMuted, paddingHorizontal: 4 },
  again: { flex: 1 },
});
