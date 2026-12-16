import { Plus, Trash, X } from "@phosphor-icons/react";
import { normalizeExample, PARTS_OF_SPEECH, RELATION_KINDS, type RelationKind, type Word, type WordInput } from "@lexiro/contract";
import { AnimatePresence } from "motion/react";
import { Button, Field, Input, Panel, RevealItem, Textarea } from "design-kit";
import { RELATION_LABELS } from "@/domain/labels";
import { LabeledSelect } from "@/ui/labeled-select";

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
const key = () => `draft-${++keySeed}`;
export const emptyExample = (): ExampleDraft => ({ en: "", zh: "" });
export const emptySense = (): SenseDraft => ({ key: key(), pos: "n.", meaning: "", description: "", examples: [], supplementary: false });
export const emptyRelation = (kind: RelationKind = "derivative"): RelationDraft => ({ key: key(), kind, word: "", pos: "", meaning: "", note: "", examples: [] });
export const emptyWord = (): WordDraft => ({ word: "", starred: false, senses: [emptySense()], relations: [] });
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

/** The first problem with a draft, or null when it can be saved. */
export function draftProblem(draft: WordDraft): string | null {
  if (!draft.word.trim()) return "請輸入單字";
  if (!draft.senses.length) return "至少要有一個意思";
  if (draft.senses.some((sense) => !sense.meaning.trim())) return "每個意思都要填中文";
  if (draft.relations.some((rel) => !rel.word.trim() || !rel.meaning.trim())) return "每個相關詞條都要填英文和中文";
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
const RELATION_KIND_OPTIONS = RELATION_KINDS.map((kind) => ({ value: kind, label: RELATION_LABELS[kind] }));

/** A word and its meanings: part of speech, Chinese meaning, notes, examples and textbook relations. */
export function WordEditor({ draft, onChange, autoFocus }: { draft: WordDraft; onChange: (draft: WordDraft) => void; autoFocus?: boolean }) {
  const updateSense = (index: number, change: Partial<SenseDraft>) =>
    onChange({ ...draft, senses: draft.senses.map((sense, at) => (at === index ? { ...sense, ...change } : sense)) });
  const updateRelation = (index: number, change: Partial<RelationDraft>) =>
    onChange({ ...draft, relations: draft.relations.map((rel, at) => (at === index ? { ...rel, ...change } : rel)) });
  return (
    <div className="grid gap-5">
      <Field label="單字">
        {({ id }) => (
          <Input autoCapitalize="none" autoComplete="off" autoFocus={autoFocus} className="font-latin text-lg" id={id} lang="en" maxLength={200} onChange={(event) => onChange({ ...draft, word: event.target.value })} placeholder="例如：mercy" spellCheck={false} value={draft.word} />
        )}
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)]">
      <AnimatePresence initial={false}>
      {draft.senses.map((sense, index) => (
        <RevealItem className="[&:not(:first-child)]:pt-5" key={sense.key}>
        <Panel className="grid gap-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-ink-muted">意思 {index + 1}</h3>
            {draft.senses.length > 1 ? (
              <Button aria-label={`移除意思 ${index + 1}`} onClick={() => onChange({ ...draft, senses: draft.senses.filter((_, at) => at !== index) })} size="icon-sm" variant="ghost"><Trash /></Button>
            ) : null}
          </div>
          <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
            <LabeledSelect label="詞性" onChange={(pos) => updateSense(index, { pos })} options={POS_OPTIONS} value={sense.pos} />
            <Field label="中文意思">
              {({ id }) => <Input id={id} maxLength={200} onChange={(event) => updateSense(index, { meaning: event.target.value })} placeholder="簡短，會當作選項" value={sense.meaning} />}
            </Field>
          </div>
          <Field hint="一行一點，例如用法、搭配詞。作答後才會顯示。" label="說明（選填）">
            {({ id, describedBy }) => <Textarea aria-describedby={describedBy} className="min-h-24" id={id} maxLength={2000} onChange={(event) => updateSense(index, { description: event.target.value })} value={sense.description} />}
          </Field>
          <div className="grid gap-2">
            <span className="px-1 text-sm font-medium text-ink-muted">例句（選填）</span>
            {sense.examples.map((example, at) => (
              <div className="flex items-start gap-2" key={at}>
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <Input aria-label={`例句 ${at + 1} 英文`} className="font-latin" lang="en" maxLength={500} onChange={(event) => updateSense(index, { examples: sense.examples.map((value, i) => (i === at ? { ...value, en: event.target.value } : value)) })} placeholder="英文例句" value={example.en} />
                  <Input aria-label={`例句 ${at + 1} 中文翻譯`} maxLength={500} onChange={(event) => updateSense(index, { examples: sense.examples.map((value, i) => (i === at ? { ...value, zh: event.target.value } : value)) })} placeholder="中文翻譯（選填）" value={example.zh} />
                </div>
                <Button aria-label={`移除例句 ${at + 1}`} onClick={() => updateSense(index, { examples: sense.examples.filter((_, i) => i !== at) })} size="icon" variant="ghost"><X /></Button>
              </div>
            ))}
            <Button className="justify-self-start" onClick={() => updateSense(index, { examples: [...sense.examples, emptyExample()] })} size="sm" variant="ghost"><Plus />加例句</Button>
          </div>
        </Panel>
        </RevealItem>
      ))}
      </AnimatePresence>
      </div>
      <Button className="justify-self-start" onClick={() => onChange({ ...draft, senses: [...draft.senses, emptySense()] })}><Plus weight="bold" />再加一個意思</Button>

      <div className="grid gap-3 border-t border-line pt-5">
        <span className="px-1 text-sm font-semibold text-ink-muted">相關詞條（片語／衍生／同義／反義）</span>
        <div className="grid grid-cols-[minmax(0,1fr)]">
        <AnimatePresence initial={false}>
        {draft.relations.map((rel, index) => (
          <RevealItem className="[&:not(:first-child)]:pt-4" key={rel.key}>
          <Panel className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-ink-muted">{RELATION_LABELS[rel.kind]}</h3>
              <Button aria-label={`移除相關詞條 ${index + 1}`} onClick={() => onChange({ ...draft, relations: draft.relations.filter((_, at) => at !== index) })} size="icon-sm" variant="ghost"><Trash /></Button>
            </div>
            <div className="grid grid-cols-[7rem_6rem_minmax(0,1fr)] gap-3">
              <LabeledSelect label="分類" onChange={(kind) => updateRelation(index, { kind: kind as RelationKind })} options={RELATION_KIND_OPTIONS} value={rel.kind} />
              <LabeledSelect label="詞性" onChange={(pos) => updateRelation(index, { pos })} options={OPTIONAL_POS_OPTIONS} value={rel.pos} />
              <Field label="英文">
                {({ id }) => <Input autoCapitalize="none" className="font-latin" id={id} lang="en" maxLength={200} onChange={(event) => updateRelation(index, { word: event.target.value })} placeholder="例如：merciful" spellCheck={false} value={rel.word} />}
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="中文意思">
                {({ id }) => <Input id={id} maxLength={200} onChange={(event) => updateRelation(index, { meaning: event.target.value })} placeholder="簡短中文" value={rel.meaning} />}
              </Field>
              <Field label="補充（選填）">
                {({ id }) => <Input id={id} maxLength={500} onChange={(event) => updateRelation(index, { note: event.target.value })} placeholder="例如：= have pity on sb" value={rel.note} />}
              </Field>
            </div>
            <div className="grid gap-2">
              {rel.examples.map((example, at) => (
                <div className="flex items-start gap-2" key={at}>
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <Input aria-label={`相關詞條例句 ${at + 1} 英文`} className="font-latin" lang="en" maxLength={500} onChange={(event) => updateRelation(index, { examples: rel.examples.map((value, i) => (i === at ? { ...value, en: event.target.value } : value)) })} placeholder="英文例句" value={example.en} />
                    <Input aria-label={`相關詞條例句 ${at + 1} 中文翻譯`} maxLength={500} onChange={(event) => updateRelation(index, { examples: rel.examples.map((value, i) => (i === at ? { ...value, zh: event.target.value } : value)) })} placeholder="中文翻譯（選填）" value={example.zh} />
                  </div>
                  <Button aria-label={`移除相關詞條例句 ${at + 1}`} onClick={() => updateRelation(index, { examples: rel.examples.filter((_, i) => i !== at) })} size="icon" variant="ghost"><X /></Button>
                </div>
              ))}
              <Button className="justify-self-start" onClick={() => updateRelation(index, { examples: [...rel.examples, emptyExample()] })} size="sm" variant="ghost"><Plus />加例句</Button>
            </div>
          </Panel>
          </RevealItem>
        ))}
        </AnimatePresence>
        </div>
        <Button className="justify-self-start" onClick={() => onChange({ ...draft, relations: [...draft.relations, emptyRelation()] })} variant="secondary"><Plus weight="bold" />新增相關詞條</Button>
      </div>
    </div>
  );
}
