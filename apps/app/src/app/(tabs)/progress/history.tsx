import { router } from "expo-router";
import { useMemo } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { RoundRow, dayLabel, useSetNames } from "@/components/practice/round-row";
import { SyncRefreshControl } from "@/components/sync-refresh-control";
import { Button } from "@/components/ui/button";
import { EmptyState, Screen } from "@/components/ui/layout";
import { ListGroup } from "@/components/ui/list";
import type { RoundSummary } from "@/core/contract";
import { errorMessage } from "@/data/api";
import { useRounds } from "@/data/history";
import { colors } from "@/lib/theme";

/** Every finished round, newest first, by day: the way back to what was missed and starred. */
export default function HistoryScreen() {
  const { rounds, loading, error, more, loadMore, loadingMore, refetch } = useRounds();
  const names = useSetNames();
  const days = useMemo(() => {
    const groups: { label: string; rounds: RoundSummary[] }[] = [];
    for (const round of rounds) {
      const label = dayLabel(round.endedAt);
      const last = groups.at(-1);
      if (last?.label === label) last.rounds.push(round);
      else groups.push({ label, rounds: [round] });
    }
    return groups;
  }, [rounds]);

  return (
    <Screen refreshControl={<SyncRefreshControl />}>
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="small" color={colors.inkMuted as string} />
        </View>
      ) : error && !rounds.length ? (
        <EmptyState
          icon="wifi.exclamationmark"
          title="讀取失敗"
          description={errorMessage(error)}
          action={
            <Button
              label="重試"
              icon="arrow.clockwise"
              variant="secondary"
              onPress={() => void refetch()}
            />
          }
        />
      ) : !rounds.length ? (
        <EmptyState
          icon="clock.arrow.circlepath"
          title="還沒有練習紀錄"
          description="每練完一輪都會留在這裡，可以回頭看錯的題目和標星的字。"
          action={
            <Button label="開始練習" icon="play.fill" onPress={() => router.push("/practice")} />
          }
        />
      ) : (
        <>
          {days.map((day) => (
            <ListGroup key={day.label} title={day.label}>
              {day.rounds.map((round) => (
                <RoundRow key={round.id} names={names} round={round} />
              ))}
            </ListGroup>
          ))}
          {more ? (
            <Button
              label="載入更早的紀錄"
              variant="ghost"
              busy={loadingMore}
              onPress={() => void loadMore()}
              style={styles.more}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 48, alignItems: "center" },
  more: { alignSelf: "center" },
});
