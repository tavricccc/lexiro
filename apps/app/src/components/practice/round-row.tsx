import { router } from "expo-router";
import { memo, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { PressableRow } from "@/components/ui/pressable-row";
import { calendarDay, shiftDay, type RoundSummary } from "@/core/contract";
import { TASK_LABELS } from "@/core/domain/labels";
import { useLibrary } from "@/data/queries";
import { haptics } from "@/lib/haptics";
import { colors, latin, space, type } from "@/lib/theme";

const pad = (value: number) => String(value).padStart(2, "0");
export const clock = (iso: string) => {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** 今天, 昨天, or the date, with the year only when it is not this one. */
export function dayLabel(iso: string, now = new Date()) {
  const date = new Date(iso);
  const day = calendarDay(date);
  const today = calendarDay(now);
  if (day === today) return "今天";
  if (day === shiftDay(today, -1)) return "昨天";
  const md = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === now.getFullYear() ? md : `${date.getFullYear()}年${md}`;
}

/** The names of a round's sets, as the library has them now. */
export function useSetNames() {
  const library = useLibrary();
  return useMemo(
    () => new Map((library.data?.sets ?? []).map((set) => [set.id, set.name])),
    [library.data?.sets],
  );
}

export function roundTitle(round: RoundSummary, names: Map<string, string>) {
  const known = round.setIds
    .map((id) => names.get(id))
    .filter((name): name is string => Boolean(name));
  if (!known.length) return round.tasks.map((task) => TASK_LABELS[task]).join("、");
  return known.length > 2
    ? `${known.slice(0, 2).join("、")} 等 ${known.length} 個單字集`
    : known.join("、");
}

/** One finished round in a list: its sets, when and how much, and its score. */
export const RoundRow = memo(function RoundRow({
  round,
  names,
}: {
  round: RoundSummary;
  names: Map<string, string>;
}) {
  const wrong = round.total - round.correct;
  const score = Math.round((round.correct / round.total) * 100);
  const facts = [
    clock(round.endedAt),
    `${round.total} 題`,
    ...(round.marked.length ? [`標星 ${round.marked.length}`] : []),
  ].join(" · ");
  return (
    <PressableRow
      accessibilityRole="button"
      onPress={() => {
        haptics.select();
        router.push({
          pathname: "/progress/round/[roundId]",
          params: { roundId: round.id },
        });
      }}
      style={styles.row}
    >
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {roundTitle(round, names)}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {facts}
        </Text>
      </View>
      <View style={styles.score}>
        <Text style={[styles.percent, score === 100 && styles.perfect]}>{score}%</Text>
        {wrong ? <Text style={styles.wrong}>錯 {wrong}</Text> : null}
      </View>
    </PressableRow>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: space.row,
    paddingVertical: 10,
  },
  text: { flex: 1, gap: 2 },
  title: { ...type.row, color: colors.ink },
  subtitle: { ...type.hint, color: colors.inkMuted, fontVariant: ["tabular-nums"] },
  score: { alignItems: "flex-end" },
  percent: {
    ...latin.semibold,
    fontSize: 18,
    color: colors.ink,
    fontVariant: ["tabular-nums"],
  },
  perfect: { color: colors.positiveInk },
  wrong: { fontSize: 12, color: colors.dangerInk },
});
