import { Fragment } from "react";
import { StyleSheet, View } from "react-native";

import { ActionRow, InputRow, ListGroup, PickerRow, TextBlockRow } from "@/components/ui/list";
import { normalizeExample, PARTS_OF_SPEECH, RELATION_KINDS, type RelationKind, type Word, type WordInput } from "@/core/contract";
import { RELATION_LABELS } from "@/core/domain/labels";

export interface ExampleDraft {
  en: string;
  zh: string;
}

export interface SenseDraft {
  key: string;
  id?: string;
  pos: string;
  meaning: string;
  description: string;
  examples: ExampleDraft[];
  supplementary: boolean;
}

export interface RelationDraft {
  key: string;
  id?: string;
  kind: RelationKind;
  word: string;
  pos: string;
  meaning: string;
  note: string;
  examples: ExampleDraft[];
}

export interface WordDraft {
  id?: string;
  word: string;
  starred: boolean;
  senses: SenseDraft[];
  relations: RelationDraft[];
}

let keySeed = 0;
const nextKey = () => `draft-${++keySeed}`;

export const emptyExample = (): ExampleDraft => ({ en: "", zh: "" });

export const emptySense = (): SenseDraft => ({
  key: nextKey(),
  pos: "n.",
  meaning: "",
  description: "",
  examples: [],
  supplementary: false,
});

export const emptyRelation = (kind: RelationKind = "derivative"): RelationDraft => ({
  key: nextKey(),
  kind,
  word: "",
  pos: "",
  meaning: "",
  note: "",
  examples: [],
});

export const emptyWord = (): WordDraft => ({
  word: "",
  starred: false,
  senses: [emptySense()],
  relations: [],
});

export const draftOf = (word: Word): WordDraft => ({
  id: word.id,
  word: word.word,
  starred: word.starred,
  senses: word.senses.map((sense) => ({
    key: sense.id,
    id: sense.id,
    pos: sense.pos,
    meaning: sense.meaning,
    description: sense.description ?? "",
    examples: sense.examples.map((ex) => {
      const normalized = normalizeExample(ex);
      return { en: normalized.en, zh: normalized.zh ?? "" };
    }),
    supplementary: sense.supplementary,
  })),
  relations: (word.relations ?? []).map((rel) => ({
    key: rel.id,
    id: rel.id,
    kind: rel.kind,
    word: rel.word,
    pos: rel.pos ?? "",
    meaning: rel.meaning,
    note: rel.note ?? "",
    examples: (rel.examples ?? []).map((ex) => {
      const normalized = normalizeExample(ex);
      return { en: normalized.en, zh: normalized.zh ?? "" };
    }),
  })),
});

export function draftProblem(draft: WordDraft): string | null {
  if (!draft.word.trim()) return "請輸入單字";
  if (!draft.senses.length) return "至少要有一個意思";
  if (draft.senses.some((sense) => !sense.meaning.trim())) return "每個意思都要填中文";
  if (draft.relations.some((rel) => !rel.word.trim() || !rel.meaning.trim())) {
    return "每個相關詞條都要填英文和中文";
  }
  return null;
}

function cleanExamples(examples: ExampleDraft[]) {
  return examples
    .map((ex) => ({ en: ex.en.trim(), zh: ex.zh.trim() || undefined }))
    .filter((ex) => ex.en);
}

export function draftInput(draft: WordDraft): WordInput {
  return {
    ...(draft.id ? { id: draft.id } : {}),
    word: draft.word.trim(),
    starred: draft.starred,
    senses: draft.senses.map((sense) => ({
      ...(sense.id ? { id: sense.id } : {}),
      pos: sense.pos,
      meaning: sense.meaning.trim(),
      description: sense.description.trim() || undefined,
      examples: cleanExamples(sense.examples),
      supplementary: sense.supplementary,
    })),
    relations: draft.relations.map((rel) => ({
      ...(rel.id ? { id: rel.id } : {}),
      kind: rel.kind,
      word: rel.word.trim(),
      ...(rel.pos ? { pos: rel.pos } : {}),
      meaning: rel.meaning.trim(),
      note: rel.note.trim() || undefined,
      examples: cleanExamples(rel.examples),
    })),
  };
}

const POS_OPTIONS = PARTS_OF_SPEECH.map((pos) => ({ value: pos, label: pos }));
const OPTIONAL_POS_OPTIONS = [{ value: "", label: "無" }, ...POS_OPTIONS];
const RELATION_KIND_OPTIONS = RELATION_KINDS.map((kind) => ({
  value: kind,
  label: RELATION_LABELS[kind],
}));

export function WordEditor({
  draft,
  onChange,
  autoFocus = false,
}: {
  draft: WordDraft;
  onChange: (next: WordDraft) => void;
  autoFocus?: boolean;
}) {
  const updateSense = (index: number, change: Partial<SenseDraft>) =>
    onChange({
      ...draft,
      senses: draft.senses.map((sense, at) => (at === index ? { ...sense, ...change } : sense)),
    });
  const updateRelation = (index: number, change: Partial<RelationDraft>) =>
    onChange({
      ...draft,
      relations: draft.relations.map((rel, at) => (at === index ? { ...rel, ...change } : rel)),
    });

  return (
    <View style={styles.root}>
      <ListGroup title="英文單字">
        <InputRow
          label="單字"
          value={draft.word}
          onChangeText={(word) => onChange({ ...draft, word })}
          placeholder="例如：mercy"
          latinValue
          maxLength={200}
          autoFocus={autoFocus}
        />
      </ListGroup>

      {draft.senses.map((sense, index) => (
        <ListGroup key={sense.key} title={`意思 ${index + 1}`}>
          <PickerRow
            title="詞性"
            value={sense.pos}
            options={POS_OPTIONS}
            onChange={(pos) => updateSense(index, { pos })}
          />
          <InputRow
            label="中文意思"
            value={sense.meaning}
            onChangeText={(meaning) => updateSense(index, { meaning })}
            placeholder="簡短，會當作選項"
            maxLength={200}
          />
          <TextBlockRow
            label="說明（選填）"
            value={sense.description}
            onChangeText={(description) => updateSense(index, { description })}
            placeholder="一行一點，例如用法、搭配詞"
            hint="作答後才會顯示。"
            maxLength={2000}
          />
          {sense.examples.map((example, at) => (
            <Fragment key={at}>
              <TextBlockRow
                label={`例句 ${at + 1}（英文）`}
                value={example.en}
                latinValue
                maxLength={500}
                placeholder="輸入英文例句"
                onChangeText={(en) =>
                  updateSense(index, {
                    examples: sense.examples.map((value, i) => (i === at ? { ...value, en } : value)),
                  })
                }
                onRemove={() =>
                  updateSense(index, {
                    examples: sense.examples.filter((_, i) => i !== at),
                  })
                }
                removeLabel={`移除例句 ${at + 1}`}
              />
              <InputRow
                label={`例句 ${at + 1} 翻譯`}
                value={example.zh}
                maxLength={500}
                placeholder="中文翻譯（選填）"
                onChangeText={(zh) =>
                  updateSense(index, {
                    examples: sense.examples.map((value, i) => (i === at ? { ...value, zh } : value)),
                  })
                }
              />
            </Fragment>
          ))}
          <ActionRow
            title="新增例句"
            icon="plus.circle"
            onPress={() => updateSense(index, { examples: [...sense.examples, emptyExample()] })}
          />
          {draft.senses.length > 1 ? (
            <ActionRow
              title="刪除此意思"
              icon="trash"
              destructive
              onPress={() =>
                onChange({
                  ...draft,
                  senses: draft.senses.filter((_, at) => at !== index),
                })
              }
            />
          ) : null}
        </ListGroup>
      ))}

      <ListGroup>
        <ActionRow
          title="再加一個意思"
          icon="plus.circle.fill"
          onPress={() => onChange({ ...draft, senses: [...draft.senses, emptySense()] })}
        />
      </ListGroup>

      {draft.relations.map((rel, index) => (
        <ListGroup key={rel.key} title={`${RELATION_LABELS[rel.kind]} ${index + 1}`}>
          <PickerRow
            title="分類"
            value={rel.kind}
            options={RELATION_KIND_OPTIONS}
            onChange={(kind) => updateRelation(index, { kind: kind as RelationKind })}
          />
          <PickerRow
            title="詞性"
            value={rel.pos}
            options={OPTIONAL_POS_OPTIONS}
            onChange={(pos) => updateRelation(index, { pos })}
          />
          <InputRow
            label="英文"
            value={rel.word}
            onChangeText={(word) => updateRelation(index, { word })}
            placeholder="例如：merciful"
            latinValue
            maxLength={200}
          />
          <InputRow
            label="中文意思"
            value={rel.meaning}
            onChangeText={(meaning) => updateRelation(index, { meaning })}
            placeholder="簡短中文"
            maxLength={200}
          />
          <InputRow
            label="補充（選填）"
            value={rel.note}
            onChangeText={(note) => updateRelation(index, { note })}
            placeholder="例如：= have pity on sb"
            maxLength={500}
          />
          {rel.examples.map((example, at) => (
            <Fragment key={at}>
              <TextBlockRow
                label={`例句 ${at + 1}（英文）`}
                value={example.en}
                latinValue
                maxLength={500}
                placeholder="輸入英文例句"
                onChangeText={(en) =>
                  updateRelation(index, {
                    examples: rel.examples.map((value, i) => (i === at ? { ...value, en } : value)),
                  })
                }
                onRemove={() =>
                  updateRelation(index, {
                    examples: rel.examples.filter((_, i) => i !== at),
                  })
                }
                removeLabel={`移除例句 ${at + 1}`}
              />
              <InputRow
                label={`例句 ${at + 1} 翻譯`}
                value={example.zh}
                maxLength={500}
                placeholder="中文翻譯（選填）"
                onChangeText={(zh) =>
                  updateRelation(index, {
                    examples: rel.examples.map((value, i) => (i === at ? { ...value, zh } : value)),
                  })
                }
              />
            </Fragment>
          ))}
          <ActionRow
            title="新增例句"
            icon="plus.circle"
            onPress={() => updateRelation(index, { examples: [...rel.examples, emptyExample()] })}
          />
          <ActionRow
            title="刪除此相關詞條"
            icon="trash"
            destructive
            onPress={() =>
              onChange({
                ...draft,
                relations: draft.relations.filter((_, at) => at !== index),
              })
            }
          />
        </ListGroup>
      ))}

      <ListGroup title="相關詞條（片語／衍生／同義／反義）">
        <ActionRow
          title="新增相關詞條"
          icon="plus.circle.fill"
          onPress={() => onChange({ ...draft, relations: [...draft.relations, emptyRelation()] })}
        />
      </ListGroup>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
});
