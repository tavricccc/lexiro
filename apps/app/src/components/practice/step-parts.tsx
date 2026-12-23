import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { StyleSheet, Text, View, type ColorValue } from "react-native";

import { Button } from "@/components/ui/button";
import { DescriptionPoints } from "@/components/ui/description-points";
import { PressableScale } from "@/components/ui/pressable-scale";
import { Tone } from "@/components/ui/tone";
import { isCustomStep, isWritten, type Choice, type CustomStep } from "@/core/domain/custom";
import type { Step } from "@/core/domain/practice";
import { haptics } from "@/lib/haptics";
import { colors, hasLatin, latin, radius, type } from "@/lib/theme";

/** A typed answer that was not accepted: what is, and a way to say it was right after all. */
export function TypedVerdict({
  step,
  value,
  right,
  onAccept,
}: {
  step: Step | CustomStep;
  value: Choice | null | undefined;
  right: boolean;
  onAccept?: () => void;
}) {
  if (!isCustomStep(step) || step.mode !== "input" || right) return null;
  return (
    <View style={styles.verdict}>
      <Text style={styles.verdictText}>
        正確答案是 <Text style={styles.verdictAnswer}>{step.accepted.join(" / ")}</Text>
      </Text>
      {typeof value === "string" && onAccept ? (
        <Button label="我其實答對了" size="sm" variant="ghost" flat haptic="none" onPress={onAccept} />
      ) : null}
    </View>
  );
}

/** What a written answer is compared with. */
export function Reference({ step }: { step: Extract<CustomStep, { mode: "write" }> }) {
  return (
    <View style={styles.reference}>
      {step.reference.map((text, index) => (
        <Text key={index} selectable style={[styles.referenceText, hasLatin(text) && latin.medium]}>
          {text}
        </Text>
      ))}
      {step.rubric?.length ? <DescriptionPoints points={step.rubric} /> : null}
    </View>
  );
}

const SCORES: { score: number; label: string; icon: SymbolViewProps["name"]; tint: ColorValue }[] = [
  { score: 0, label: "不對", icon: "xmark", tint: colors.dangerInk },
  { score: 0.5, label: "差一點", icon: "circle", tint: colors.inkMuted },
  { score: 1, label: "寫對了", icon: "checkmark", tint: colors.positiveInk },
];

/** The bands an official 英文作文 is marked in, each scored at its middle. */
const BANDS = [
  { label: "劣", range: "0–4", score: 0.1 },
  { label: "差", range: "5–9", score: 0.35 },
  { label: "可", range: "10–14", score: 0.6 },
  { label: "優", range: "15–18", score: 0.825 },
  { label: "特優", range: "19–20", score: 0.975 },
];

/** The learner's own score for a written answer; an essay is scored in the official bands. */
export function SelfScore({
  value,
  onScore,
  essay = false,
}: {
  value: Choice | null | undefined;
  onScore?: (score: number) => void;
  essay?: boolean;
}) {
  if (!isWritten(value)) return null;
  const tiles = essay
    ? BANDS.map((band) => ({ ...band, spoken: `${band.label}，${band.range} 分` }))
    : SCORES.map((entry) => ({ ...entry, spoken: entry.label }));
  return (
    <View accessibilityLabel="幫自己的答案評分" style={styles.scores}>
      {tiles.map((tile) => (
        <PressableScale
          key={tile.score}
          scaleTo={0.95}
          accessibilityRole="button"
          accessibilityLabel={tile.spoken}
          accessibilityState={{ selected: value.score === tile.score, disabled: !onScore }}
          disabled={!onScore}
          onPress={() => {
            haptics.confirm();
            onScore?.(tile.score);
          }}
          style={styles.score}
        >
          <Tone on={value.score === tile.score} outset={1.5} style={styles.scoreOn} />
          {"icon" in tile ? (
            <SymbolView name={tile.icon} size={14} weight="bold" tintColor={tile.tint} />
          ) : null}
          <Text style={styles.scoreLabel}>{tile.label}</Text>
          {"range" in tile ? <Text style={styles.scoreRange}>{tile.range}</Text> : null}
        </PressableScale>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  verdict: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  verdictText: { ...type.body, color: colors.ink, flexShrink: 1 },
  verdictAnswer: { ...latin.semibold, color: colors.positiveInk },
  reference: {
    gap: 10,
    padding: 14,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    backgroundColor: colors.surfaceRaised,
  },
  referenceText: { fontSize: 16, lineHeight: 24, color: colors.ink },
  scores: { flexDirection: "row", gap: 7 },
  score: {
    flex: 1,
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  scoreOn: {
    borderRadius: radius.tile,
    borderWidth: 1.5,
    borderColor: colors.contrast,
    backgroundColor: colors.accentSoft,
  },
  scoreLabel: { fontSize: 14, fontWeight: "600", color: colors.ink },
  scoreRange: { ...latin.medium, fontSize: 12, color: colors.inkMuted },
});
