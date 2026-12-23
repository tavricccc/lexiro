import { router, Stack, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { memo, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { IconButton } from "@/components/ui/button";
import { DescriptionPoints } from "@/components/ui/description-points";
import { CONTENT_MAX_WIDTH, EmptyState, Loaded, Screen } from "@/components/ui/layout";
import { barButton, barMenu } from "@/components/ui/sheet-header";
import { SpeakButton } from "@/components/ui/speak-button";
import { SwipePages } from "@/components/ui/swipe-pages";
import { usePageReady } from "@/components/ui/use-page-ready";
import {
  normalizeExample,
  RELATION_KINDS,
  type ExampleInput,
  type Relation,
  type SetContent,
  type Word,
} from "@/core/contract";
import { FAMILIARITY_LABELS, RELATION_LABELS } from "@/core/domain/labels";
import { errorMessage } from "@/data/api";
import { useLearning } from "@/data/learning";
import { deleteWords, starWords } from "@/data/library";
import { useOnline } from "@/data/network";
import { useSet } from "@/data/queries";
import { haptics } from "@/lib/haptics";
import { colors, latin, space, type } from "@/lib/theme";
import { searchWords, splitAtWord, starredOnTop } from "@/lib/word-list";
import { toast } from "@/platform/toast";

const TURN = 56;
/** The space the buttons take at the end of a page. */
const FOOT = 96;

/** A word a page, turned in the order of the list it was opened from. */
export default function WordPagesScreen() {
  const { setId = "" } = useLocalSearchParams<{ setId: string }>();
  const content = useSet(setId);
  return <Loaded query={content}>{(data) => <Pages content={data} />}</Loaded>;
}

function Pages({ content }: { content: SetContent }) {
  const { wordId, query, order } = useLocalSearchParams<{
    wordId: string;
    /** The search the list was narrowed by. */
    query?: string;
    /** `top` has the starred words first, `starred` has only them. */
    order?: "top" | "starred";
  }>();
  const setId = content.set.id;
  const insets = useSafeAreaInsets();
  const ready = usePageReady();
  const online = useOnline();
  // Fixed on opening, so a star given here does not move the page away.
  const [ids] = useState(() => {
    const found = searchWords(content.words, query ?? "");
    const listed =
      order === "starred"
        ? found.filter((word) => word.starred)
        : order === "top"
          ? starredOnTop(found)
          : found;
    const all = listed.some((word) => word.id === wordId) ? listed : content.words;
    return all.map((word) => word.id);
  });
  const [index, setIndex] = useState(() => Math.max(0, ids.indexOf(wordId)));
  const header = useHeaderHeight();
  const { height } = useWindowDimensions();
  /** How far the page is scrolled down. */
  const scrolled = useRef(0);
  /** Where the pages beside this one start, and the one just left, so both stand still while the scroll view goes to its top. */
  const [beside, setBeside] = useState({ top: 0, left: -1, leftTop: 0 });

  const words = useMemo(() => {
    const byId = new Map(content.words.map((word) => [word.id, word]));
    return ids.map((id) => byId.get(id)).filter((word): word is Word => !!word);
  }, [content.words, ids]);
  const at = Math.min(index, words.length - 1);
  const word = words.at(at);

  const turnTo = (to: number) => {
    haptics.select();
    setBeside({ top: 0, left: at, leftTop: -scrolled.current });
    scrolled.current = 0;
    setIndex(to);
  };

  if (!word || !ids.includes(wordId)) {
    return (
      <Screen>
        <EmptyState icon="questionmark.circle" title="找不到這個單字" />
      </Screen>
    );
  }

  const star = () => {
    starWords(setId, [word.id], !word.starred).catch((reason) => {
      haptics.error();
      toast.error(errorMessage(reason));
    });
  };

  const confirmDelete = () => {
    const senses = new Set([...word.senses, ...(word.relations ?? [])].map((sense) => sense.id));
    const questions = content.questions.filter((question) =>
      ("items" in question ? question.items : [question]).some((item) => senses.has(item.senseId)),
    ).length;
    haptics.warning();
    Alert.alert(
      `刪除「${word.word}」？`,
      questions ? `用到它的 ${questions} 題也會一起刪除。` : undefined,
      [
        { text: "取消", style: "cancel" },
        {
          text: "刪除",
          style: "destructive",
          onPress: () => {
            deleteWords(setId, [word.id])
              .then(() => {
                haptics.success();
                if (words.length === 1) router.back();
              })
              .catch((reason) => {
                haptics.error();
                toast.error(errorMessage(reason));
              });
          },
        },
      ],
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: `${at + 1} / ${words.length}`,
          unstable_headerRightItems: () => [
            barButton(
              word.starred ? `取消標星 ${word.word}` : `標星 ${word.word}`,
              word.starred ? "star.fill" : "star",
              star,
              { tintColor: word.starred ? colors.highlight : colors.ink },
            ),
            barMenu("更多動作", "ellipsis", [
              {
                label: "編輯",
                symbol: "pencil",
                disabled: !online,
                onPress: () =>
                  router.push({
                    pathname: "/sets/[setId]/words/[wordId]/edit",
                    params: { setId, wordId: word.id },
                  }),
              },
              {
                label: "刪除",
                symbol: "trash",
                destructive: true,
                disabled: !online,
                onPress: confirmDelete,
              },
            ]),
          ],
        }}
      />
      <Screen
        subject={word.id}
        contentContainerStyle={styles.content}
        onScroll={({ nativeEvent }) => {
          scrolled.current = Math.max(0, nativeEvent.contentOffset.y + header);
        }}
      >
        <SwipePages
          at={at}
          count={words.length}
          minHeight={height - header - insets.bottom - FOOT - space.gutter}
          onGrab={() => setBeside({ top: scrolled.current, left: -1, leftTop: 0 })}
          onTurn={turnTo}
          topOf={(page) => (page === beside.left ? beside.leftTop : beside.top)}
          keyOf={(page) => words[page].id}
        >
          {(page) => <WordPage word={words[page]} />}
        </SwipePages>
      </Screen>
      {ready && words.length > 1 ? (
        <View
          pointerEvents="box-none"
          style={[styles.turns, { bottom: Math.max(insets.bottom, 8) + 8 }]}
        >
          <IconButton
            size={TURN}
            icon="chevron.left"
            label="上一個單字"
            disabled={at === 0}
            haptic={false}
            onPress={() => turnTo(at - 1)}
          />
          <IconButton
            size={TURN}
            icon="chevron.right"
            label="下一個單字"
            disabled={at === words.length - 1}
            haptic={false}
            onPress={() => turnTo(at + 1)}
          />
        </View>
      ) : null}
    </>
  );
}

const WordPage = memo(function WordPage({ word }: { word: Word }) {
  const { learning } = useLearning();
  const relations = RELATION_KINDS.map((kind) => ({
    kind,
    items: (word.relations ?? []).filter((rel) => rel.kind === kind),
  })).filter((group) => group.items.length);

  /** How well a meaning is known; one never practised says nothing. */
  const progressOf = (id: string) => {
    const progress = learning.senses[id];
    return progress
      ? `${FAMILIARITY_LABELS[progress.level]}，答對 ${progress.correct} / ${progress.answered}`
      : "";
  };

  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <Text style={styles.word} accessibilityRole="header" selectable>
          {word.word}
        </Text>
        <View style={styles.headSpeak}>
          <SpeakButton text={word.word} compact size={24} />
        </View>
      </View>

      {word.senses.map((sense, index) => {
        const facts = [sense.supplementary ? "補充" : "", progressOf(sense.id)].filter(Boolean);
        return (
          <View key={sense.id} style={[styles.sense, index > 0 && styles.divided]}>
            <Text style={styles.meaning} selectable>
              <Text style={styles.pos}>{sense.pos}　</Text>
              {sense.meaning}
            </Text>
            {facts.length ? <Text style={styles.facts}>{facts.join(" · ")}</Text> : null}
            <DescriptionPoints description={sense.description} style={styles.notes} />
            <Examples word={word.word} examples={sense.examples} />
          </View>
        );
      })}

      {relations.map(({ kind, items }) => (
        <View key={kind} style={[styles.sense, styles.divided]}>
          <Text style={styles.facts}>{RELATION_LABELS[kind]}</Text>
          {items.map((rel) => (
            <RelationBlock key={rel.id} relation={rel} progress={progressOf(rel.id)} />
          ))}
        </View>
      ))}
    </View>
  );
});

function RelationBlock({ relation, progress }: { relation: Relation; progress: string }) {
  return (
    <View style={styles.relation}>
      <Spoken text={relation.word}>
        <Text style={styles.relWord} selectable>
          {relation.word}
          {relation.pos ? <Text style={styles.relPos}>　{relation.pos}</Text> : null}
          <Text style={styles.relMeaning}>　{relation.meaning}</Text>
        </Text>
        {relation.note ? <Text style={styles.zh}>{relation.note}</Text> : null}
        {progress ? <Text style={styles.facts}>{progress}</Text> : null}
      </Spoken>
      <Examples word={relation.word} examples={relation.examples} />
    </View>
  );
}

function Examples({ word, examples }: { word: string; examples: ExampleInput[] }) {
  if (!examples.length) return null;
  return (
    <View style={styles.examples}>
      {examples.map((raw, index) => {
        const { en, zh } = normalizeExample(raw);
        return (
          <Spoken key={index} text={en}>
            <Text style={styles.en} selectable>
              {splitAtWord(en, word).map((piece, i) =>
                i % 2 ? (
                  <Text key={i} style={styles.hit}>
                    {piece}
                  </Text>
                ) : (
                  piece
                ),
              )}
            </Text>
            {zh ? (
              <Text style={styles.zh} selectable>
                {zh}
              </Text>
            ) : null}
          </Spoken>
        );
      })}
    </View>
  );
}

/** Text with the button that reads it aloud, level with its first line. */
function Spoken({ text, children }: { text: string; children: ReactNode }) {
  return (
    <View style={styles.spoken}>
      <View style={styles.spokenText}>{children}</View>
      <View style={styles.spokenButton}>
        <SpeakButton text={text} compact size={16} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Clears the buttons, and stays under what `Screen` takes for a footer, so its arrow sits between them.
  content: { paddingBottom: FOOT },
  turns: {
    position: "absolute",
    left: 24,
    right: 24,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  page: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: "center",
    paddingHorizontal: 8,
    paddingTop: 8,
    gap: space.section,
  },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  word: {
    ...latin.bold,
    flex: 1,
    fontSize: 42,
    lineHeight: 48,
    letterSpacing: -1,
    color: colors.ink,
  },
  // Level with the first line of the word, its edge with the buttons below.
  headSpeak: { height: 48, justifyContent: "center", marginRight: -6 },
  sense: { gap: 8 },
  divided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: space.section,
  },
  meaning: { fontSize: 21, lineHeight: 30, fontWeight: "600", color: colors.ink },
  pos: { ...latin.semibold, fontSize: 16, color: colors.inkMuted },
  facts: { ...type.hint, color: colors.inkMuted },
  notes: { marginTop: 2 },
  examples: { gap: 18, marginTop: 10 },
  spoken: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  spokenText: { flex: 1, gap: 4 },
  spokenButton: { height: 27, justifyContent: "center", marginRight: -6 },
  en: { ...latin.medium, fontSize: 18, lineHeight: 27, color: colors.ink },
  hit: { ...latin.bold, color: colors.contrast },
  zh: { fontSize: 15, lineHeight: 23, color: colors.inkMuted },
  relation: { marginTop: 6 },
  relWord: { ...latin.semibold, fontSize: 18, lineHeight: 27, color: colors.ink },
  relPos: { ...latin.medium, fontSize: 14, color: colors.inkMuted },
  relMeaning: { fontSize: 16, color: colors.ink },
});
