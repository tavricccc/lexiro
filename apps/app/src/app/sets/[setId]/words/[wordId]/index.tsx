import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { DescriptionPoints } from "@/components/ui/description-points";
import { Chip, EmptyState, Loaded, Panel, Screen } from "@/components/ui/layout";
import { barButton, SheetHeader } from "@/components/ui/sheet-header";
import { SpeakButton } from "@/components/ui/speak-button";
import { normalizeExample, RELATION_KINDS, type Relation, type SetContent } from "@/core/contract";
import { FAMILIARITY_LABELS, RELATION_BADGES, RELATION_LABELS } from "@/core/domain/labels";
import { errorMessage } from "@/data/api";
import { useLearning } from "@/data/learning";
import { deleteWords, starWords } from "@/data/library";
import { useOnline } from "@/data/network";
import { useSet } from "@/data/queries";
import { haptics } from "@/lib/haptics";
import { speak } from "@/lib/speech";
import { colors, latin, radius, space, type } from "@/lib/theme";
import { toast } from "@/platform/toast";

/** Native pull-down FormSheet showing one word's senses, familiarity, notes, and examples. */
export default function WordDetailSheet() {
  const { setId = "", wordId = "" } = useLocalSearchParams<{ setId: string; wordId: string }>();
  const content = useSet(setId);

  return (
    <Loaded query={content}>
      {(data) => <WordSheetBody content={data} wordId={wordId} />}
    </Loaded>
  );
}

function WordSheetBody({ content, wordId }: { content: SetContent; wordId: string }) {
  const setId = content.set.id;
  const word = content.words.find((entry) => entry.id === wordId);
  const online = useOnline();
  const { learning } = useLearning();
  const insets = useSafeAreaInsets();
  const [deleting, setDeleting] = useState(false);

  if (!word) {
    return (
      <>
        <SheetHeader title="找不到單字" />
        <Screen>
          <EmptyState icon="questionmark.circle" title="找不到這個單字" />
        </Screen>
      </>
    );
  }

  const wordSenseIds = new Set([
    ...word.senses.map((sense) => sense.id),
    ...(word.relations ?? []).map((rel) => rel.id),
  ]);
  const relatedQuestions = content.questions.filter((question) =>
    ("items" in question ? question.items.map((item) => item.senseId) : [question.senseId]).some(
      (id) => wordSenseIds.has(id),
    ),
  ).length;
  const relationGroups = RELATION_KINDS
    .map((kind) => ({ kind, items: (word.relations ?? []).filter((rel) => rel.kind === kind) }))
    .filter((group) => group.items.length > 0);

  const confirmDelete = () => {
    haptics.warning();
    Alert.alert(
      `刪除「${word.word}」？`,
      relatedQuestions ? `用到它的 ${relatedQuestions} 題也會一起刪除。` : undefined,
      [
        { text: "取消", style: "cancel" },
        {
          text: "刪除",
          style: "destructive",
          onPress: () => {
            setDeleting(true);
            deleteWords(setId, [word.id])
              .then(() => {
                haptics.success();
                router.back();
              })
              .catch((reason) => {
                haptics.error();
                toast.error(errorMessage(reason));
                setDeleting(false);
              });
          },
        },
      ],
    );
  };

  return (
    <>
      <SheetHeader
        title={word.word}
        items={[
          barButton(`朗讀 ${word.word}`, "speaker.wave.2", () => speak(word.word)),
          barButton(
            word.starred ? `取消標星 ${word.word}` : `標星 ${word.word}`,
            word.starred ? "star.fill" : "star",
            () => {
              starWords(setId, [word.id], !word.starred).catch((reason) => {
                haptics.error();
                toast.error(errorMessage(reason));
              });
            },
            { tintColor: word.starred ? colors.highlight : colors.ink },
          ),
        ]}
      />

      <Screen contentContainerStyle={{ paddingBottom: 100 + insets.bottom }}>
        {word.senses.map((sense) => {
          const progress = learning.senses[sense.id];
          return (
            <Panel key={sense.id}>
              <View style={styles.senseHead}>
                <Chip label={sense.pos} latinFont />
                <Text style={styles.meaning}>{sense.meaning}</Text>
                {sense.supplementary ? <Chip label="補充" tone="info" /> : null}
              </View>
              <Text style={styles.familiarity}>
                {progress
                  ? `${FAMILIARITY_LABELS[progress.level]} · 答對 ${progress.correct}/${progress.answered}`
                  : FAMILIARITY_LABELS[0]}
              </Text>
              <DescriptionPoints description={sense.description} />
              {sense.examples.length > 0 ? (
                <View style={styles.examples}>
                  {sense.examples.map((raw, index) => {
                    const example = normalizeExample(raw);
                    return (
                      <View key={index} style={styles.exampleBox}>
                        <View style={styles.exampleTexts}>
                          <Text style={styles.exampleText}>{example.en}</Text>
                          {example.zh ? <Text style={styles.exampleZh}>{example.zh}</Text> : null}
                        </View>
                        <SpeakButton text={example.en} compact size={16} />
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </Panel>
          );
        })}

        {relationGroups.map(({ kind, items }) => (
          <Panel key={kind}>
            <View style={styles.relHeader}>
              <View style={styles.relBadge}>
                <Text style={styles.relBadgeText}>{RELATION_BADGES[kind]}</Text>
              </View>
              <Text style={styles.relTitle}>{RELATION_LABELS[kind]}</Text>
            </View>
            {items.map((rel: Relation, index) => {
              const progress = learning.senses[rel.id];
              return (
                <View key={rel.id} style={[styles.relItem, index > 0 && styles.relDivider]}>
                  <View style={styles.relRow}>
                    <View style={styles.relBody}>
                      <Text style={styles.relLine}>
                        <Text style={styles.relWord}>{rel.word}</Text>
                        {rel.pos ? <Text style={styles.relPos}> {rel.pos}</Text> : null}
                        <Text style={styles.relMeaning}> {rel.meaning}</Text>
                      </Text>
                      {rel.note ? <Text style={styles.relNote}>{rel.note}</Text> : null}
                      {progress ? (
                        <Text style={styles.familiarity}>
                          {FAMILIARITY_LABELS[progress.level]} · 答對 {progress.correct}/{progress.answered}
                        </Text>
                      ) : null}
                    </View>
                    <SpeakButton text={rel.word} compact size={16} />
                  </View>
                  {rel.examples.length > 0 ? (
                    <View style={styles.examples}>
                      {rel.examples.map((raw, exIndex) => {
                        const example = normalizeExample(raw);
                        return (
                          <View key={exIndex} style={styles.exampleBox}>
                            <View style={styles.exampleTexts}>
                              <Text style={styles.exampleText}>{example.en}</Text>
                              {example.zh ? <Text style={styles.exampleZh}>{example.zh}</Text> : null}
                            </View>
                            <SpeakButton text={example.en} compact size={15} />
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Panel>
        ))}
      </Screen>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <Button
          label="刪除"
          icon="trash"
          variant="danger"
          disabled={!online}
          busy={deleting}
          onPress={confirmDelete}
          style={styles.deleteBtn}
        />
        <Button
          label="編輯"
          icon="pencil"
          variant="primary"
          disabled={!online}
          onPress={() => {
            router.replace({
              pathname: "/sets/[setId]/words/[wordId]/edit",
              params: { setId, wordId: word.id },
            });
          }}
          style={styles.editBtn}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  senseHead: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  meaning: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
    flexShrink: 1,
  },
  familiarity: {
    ...type.hint,
    color: colors.inkFaint,
  },
  examples: {
    gap: 8,
    marginTop: 4,
  },
  exampleBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 8,
  },
  exampleTexts: {
    flex: 1,
    gap: 2,
  },
  exampleText: {
    ...latin.medium,
    fontSize: 14,
    lineHeight: 21,
    color: colors.ink,
  },
  exampleZh: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkMuted,
  },
  relHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  relBadge: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderCurve: "continuous",
    backgroundColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  relBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.accentInk,
  },
  relTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.inkMuted,
  },
  relItem: {
    gap: 6,
    paddingTop: 6,
  },
  relDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 10,
  },
  relRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  relBody: {
    flex: 1,
    gap: 2,
  },
  relLine: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink,
  },
  relWord: {
    ...latin.semibold,
    fontSize: 16,
    color: colors.ink,
  },
  relPos: {
    ...latin.medium,
    fontSize: 13,
    color: colors.inkMuted,
  },
  relMeaning: {
    fontSize: 15,
    color: colors.ink,
  },
  relNote: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkMuted,
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: space.gutter,
    paddingTop: 10,
  },
  deleteBtn: { flex: 0.85 },
  editBtn: { flex: 1.35 },
});
