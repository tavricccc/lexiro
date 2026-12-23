// Turns what an Agent wrote (prose with the answers left in) into stored questions: finds each answer
// span, checks word forms with `compromise`, and cuts the blanks. See ../generation.ts.
import nlp from "compromise";
import { z as z3 } from "zod";
import { z } from "zod";
import { z as z2 } from "zod";
import { z as z6 } from "zod";
import { z as z4 } from "zod";
import { z as z5 } from "zod";
function createSourceRef(index3, childIndex) {
  const sourceRef2 = `source-${index3 + 1}`;
  return childIndex === void 0 ? sourceRef2 : `${sourceRef2}-${childIndex + 1}`;
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var lenientReads = 0;
function assertKnownKeys(value, allowed, field) {
  if (lenientReads) return;
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length)
    throw new Error(`${field} 包含不支援欄位：${unknown.join("、")}`);
}
function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`缺少 ${field}`);
  return value.trim();
}
var PART_OF_SPEECH_ALIASES = {
  n: "n.",
  "n.": "n.",
  noun: "n.",
  v: "v.",
  "v.": "v.",
  verb: "v.",
  adj: "adj.",
  "adj.": "adj.",
  adjective: "adj.",
  adv: "adv.",
  "adv.": "adv.",
  adverb: "adv.",
  pron: "pron.",
  "pron.": "pron.",
  pronoun: "pron.",
  prep: "prep.",
  "prep.": "prep.",
  preposition: "prep.",
  conj: "conj.",
  "conj.": "conj.",
  conjunction: "conj.",
  interj: "interj.",
  "interj.": "interj.",
  interjection: "interj.",
  det: "det.",
  "det.": "det.",
  determiner: "det.",
  aux: "aux.",
  "aux.": "aux.",
  auxiliary: "aux.",
  "modal v": "modal v.",
  "modal v.": "modal v.",
  "modal verb": "modal v.",
  "phr v": "phr. v.",
  "phr. v.": "phr. v.",
  "phrasal verb": "phr. v.",
  phr: "phr.",
  "phr.": "phr.",
  phrase: "phr."
};
var SUPPORTED_PARTS_OF_SPEECH = [
  ...new Set(Object.values(PART_OF_SPEECH_ALIASES))
];
function normalizePartOfSpeech(pos) {
  const normalized2 = pos.trim().toLocaleLowerCase().replace(/\s+/g, " ");
  return PART_OF_SPEECH_ALIASES[normalized2] ?? "";
}
var PASSAGE_FORMATS = {
  reading: {
    format: "reading",
    blanks: 0,
    optionCount: 4,
    sharedBank: false,
    sentenceOptions: false
  },
  cloze: {
    format: "cloze",
    blanks: 5,
    optionCount: 4,
    sharedBank: false,
    sentenceOptions: false
  },
  wordBank: {
    format: "wordBank",
    blanks: 10,
    optionCount: 10,
    sharedBank: true,
    sentenceOptions: false
  },
  discourse: {
    format: "discourse",
    blanks: 4,
    optionCount: 5,
    sharedBank: true,
    sentenceOptions: true
  }
};
var PASSAGE_KINDS = [
  "cloze",
  "wordBank",
  "discourse",
  "reading"
];
function isPassageKind(kind) {
  return PASSAGE_KINDS.includes(kind);
}
function blankToken(index3) {
  return `__${index3 + 1}__`;
}
var BLANK_TOKEN_PATTERN = /__(\d+)__/g;
function countBlankTokens(passage) {
  return [...passage.matchAll(BLANK_TOKEN_PATTERN)].length;
}
function blankTokenNumbers(passage) {
  return [...passage.matchAll(BLANK_TOKEN_PATTERN)].map(
    (match2) => Number(match2[1])
  );
}
var QUESTION_LENGTHS = {
  vocabulary: {
    1: { min: 18, max: 32 },
    2: { min: 24, max: 40 },
    3: { min: 28, max: 48 }
  },
  cloze: {
    1: { min: 180, max: 220 },
    2: { min: 200, max: 260 },
    3: { min: 230, max: 300 }
  },
  wordBank: {
    1: { min: 200, max: 260 },
    2: { min: 240, max: 320 },
    3: { min: 280, max: 360 }
  },
  discourse: {
    1: { min: 220, max: 280 },
    2: { min: 260, max: 340 },
    3: { min: 300, max: 400 }
  },
  reading: {
    1: { min: 180, max: 240 },
    2: { min: 240, max: 320 },
    3: { min: 300, max: 400 }
  }
};
function questionLengthRange(kind, difficulty) {
  return QUESTION_LENGTHS[kind][difficulty];
}
function countEnglishWords(value) {
  return (value.replace(/__\d+__|_____/g, "").match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) ?? []).length;
}
var AI_MODELS = ["gpt-5.6-luna", "gpt-6-luna"];
var PRO_AI_MODEL = "gpt-6.1-sol";
var LONG_CONTEXT_MODELS = [...AI_MODELS, PRO_AI_MODEL];
var QUESTION_KINDS = [
  "vocabulary",
  "cloze",
  "wordBank",
  "discourse",
  "reading"
];
function seededOrder(length2, seed) {
  let state = 2166136261;
  for (let index3 = 0; index3 < seed.length; index3 += 1) {
    state ^= seed.charCodeAt(index3);
    state = Math.imul(state, 16777619);
  }
  const next = () => {
    state = Math.imul(state ^ state >>> 15, state | 1);
    state ^= state + Math.imul(state ^ state >>> 7, state | 61);
    return ((state ^ state >>> 14) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: length2 }, (_, index3) => index3);
  for (let index3 = order.length - 1; index3 > 0; index3 -= 1) {
    const swap2 = Math.floor(next() * (index3 + 1));
    [order[index3], order[swap2]] = [order[swap2], order[index3]];
  }
  return order;
}
function placeAnswer(answer, distractors, seed) {
  const pool = [answer, ...distractors];
  const order = seededOrder(pool.length, seed);
  const options = order.map((index3) => pool[index3]);
  return { answerIndex: order.indexOf(0), options };
}
function containsHan(value) {
  return /[\u3400-\u9FFF]/u.test(value);
}
var agentTeaching = z.object({
  explanation: z.string().optional(),
  whyWrong: z.union([
    z.array(z.object({ option: z.string(), reason: z.string() })),
    z.record(z.string(), z.string())
  ]).optional()
});
function assembleAgentTeaching(item) {
  const parsed = agentTeaching.parse(item);
  return {
    ...parsed.explanation !== void 0 ? { explanation: parsed.explanation } : {},
    ...parsed.whyWrong !== void 0 ? {
      whyWrong: Array.isArray(parsed.whyWrong) ? Object.fromEntries(
        parsed.whyWrong.map(({ option, reason: reason2 }) => [option, reason2])
      ) : parsed.whyWrong
    } : {}
  };
}
function optionTeachingIssue(item, distractors) {
  if (typeof item.explanation !== "string" || !item.explanation.trim())
    return "缺少作答解說";
  if (!containsHan(item.explanation)) return "作答解說必須以中文說明";
  if (!Array.isArray(item.whyWrong) || item.whyWrong.length !== distractors.length)
    return `必須逐一說明 ${distractors.length} 個干擾選項為何不成立`;
  const expected = new Set(distractors);
  const explained = /* @__PURE__ */ new Set();
  for (const reason2 of item.whyWrong) {
    if (!isRecord(reason2) || typeof reason2.option !== "string" || typeof reason2.reason !== "string" || !reason2.reason.trim())
      return "錯項解說必須包含實際選項 option 與理由 reason";
    const option = reason2.option.trim();
    if (!containsHan(reason2.reason))
      return `錯項「${option}」必須以中文說明理由`;
    if (!expected.has(option))
      return `錯項解說引用了不屬於本題干擾選項的「${option}」`;
    if (explained.has(option)) return `錯項「${option}」的解說重複`;
    explained.add(option);
  }
  return null;
}
function assembleSharedBankTeaching(item, value, kind, answer, answers) {
  const explanation = typeof item.explanation === "string" && item.explanation.trim() ? { explanation: item.explanation.trim() } : {};
  if (kind === "wordBank") {
    if (!Array.isArray(value.optionMeanings)) return explanation;
    const meanings = value.optionMeanings.filter(isRecord).flatMap(
      (entry) => typeof entry.option === "string" && typeof entry.meaning === "string" && entry.option.trim() !== answer && entry.meaning.trim() ? [[entry.option.trim(), entry.meaning.trim()]] : []
    );
    return { ...explanation, whyWrong: Object.fromEntries(meanings) };
  }
  const unused = value.options.map((option) => option.trim()).filter((option) => !answers.includes(option));
  if (typeof value.unusedReason !== "string" || !value.unusedReason.trim() || !unused.length)
    return explanation;
  const reason2 = value.unusedReason.trim();
  return {
    ...explanation,
    whyWrong: Object.fromEntries(unused.map((option) => [option, reason2]))
  };
}
function assembleOptionTeaching(item, distractors) {
  if (!item || item.explanation === void 0 && item.whyWrong === void 0)
    return {};
  const issue = optionTeachingIssue(item, distractors);
  if (issue) throw new Error(issue);
  return {
    explanation: item.explanation.trim(),
    whyWrong: Object.fromEntries(
      item.whyWrong.map(
        ({ option, reason: reason2 }) => [option.trim(), reason2.trim()]
      )
    )
  };
}
var VERB_VARIANTS = {
  am: ["be"],
  is: ["be"],
  are: ["be"],
  was: ["be"],
  were: ["be"],
  been: ["be"],
  being: ["be"],
  could: ["can"],
  might: ["may"],
  should: ["shall"],
  would: ["will"],
  lay: ["lie"],
  lain: ["lie"],
  abode: ["abide"],
  bidden: ["bid"],
  born: ["bear"],
  borne: ["bear"],
  dwelt: ["dwell"],
  shrunken: ["shrink"],
  woke: ["wake"],
  burnt: ["burn"],
  dreamt: ["dream"],
  leant: ["lean"],
  leapt: ["leap"],
  learnt: ["learn"],
  smelt: ["smell"],
  spelt: ["spell"],
  spilt: ["spill"],
  spoilt: ["spoil"],
  focussed: ["focus"],
  focussing: ["focus"],
  panicking: ["panic"]
};
var SPELLING_VARIANTS = {
  analyse: "analyze",
  organise: "organize",
  recognise: "recognize",
  realise: "realize",
  specialise: "specialize",
  apologise: "apologize",
  prioritise: "prioritize",
  colour: "color",
  colourful: "colorful",
  labour: "labor",
  favour: "favor",
  favourite: "favorite",
  honour: "honor",
  neighbour: "neighbor",
  centre: "center",
  fulfil: "fulfill"
};
var spelling = (word) => (SPELLING_VARIANTS[word] ?? word).normalize("NFD").replace(/\p{M}/gu, "");
var normalized = (text6) => text6.trim().toLocaleLowerCase().replaceAll("’", "'");
var tokens = (text6) => normalized(text6).match(/\p{L}+(?:['-]\p{L}+)*/gu) ?? [];
var placeholder = (word) => /^(?:sb|sth|somebody|someone|something)(?:'s)?$/.test(word) || /^(?:one's|v|v-ing|ving|v-ed|ved|n|adj|adv)$/.test(word);
var REFLEXIVES = /* @__PURE__ */ new Set([
  "myself",
  "yourself",
  "himself",
  "herself",
  "itself",
  "ourselves",
  "yourselves",
  "themselves"
]);
function hasWordForm(source2, surface, posHint = "") {
  const word = spelling(normalized(source2));
  const candidate = spelling(normalized(surface));
  if (candidate === word) return true;
  if (word === "oneself") return REFLEXIVES.has(candidate);
  if (!/\s/.test(candidate)) {
    if (VERB_VARIANTS[candidate]?.includes(word)) return true;
    const verb = nlp(candidate);
    verb.tag("Verb");
    if (spelling(verb.verbs().toInfinitive().text()) === word) return true;
    const noun3 = nlp(candidate.replace(/'s$|(?<=s)'$/, ""));
    noun3.tag("Noun");
    if (spelling(noun3.nouns().toSingular().text()) === word) return true;
    const sourceVerb = nlp(word);
    sourceVerb.tag("Verb");
    if (sourceVerb.verbs().conjugate().some((forms6) => {
      const inflections = forms6;
      return spelling(inflections.Infinitive) === word && Object.values(inflections).some(
        (form) => spelling(form) === candidate
      );
    }))
      return true;
  }
  const adjective = nlp(word);
  if (!["adj.", "adv."].includes(posHint) && !adjective.has("#Adjective") && !adjective.has("#Adverb"))
    return false;
  adjective.tag("Adjective");
  return candidate === `more ${word}` || candidate === `most ${word}` || candidate === adjective.adjectives().toComparative().text() || candidate === adjective.adjectives().toSuperlative().text();
}
function hasPhraseUsage(source2, usage) {
  const fixed = source2.filter((word) => !placeholder(word));
  if (source2.some(placeholder)) {
    return usage.some((word) => hasWordForm(fixed[0], word));
  }
  let cursor = 0;
  for (const expected of fixed) {
    const next = usage.findIndex(
      (word, index3) => index3 >= cursor && hasWordForm(expected, word)
    );
    if (next < 0) return false;
    cursor = next + 1;
  }
  return true;
}
function entryReadings(source2) {
  const bare = source2.replace(/\([^)]*\)/gu, " ").trim() || source2;
  let readings = [""];
  for (const part of bare.split(/\s+/u)) {
    const choices2 = part.includes("/") ? part.split("/").filter(Boolean) : [part];
    readings = readings.flatMap((reading) => choices2.map((choice) => `${reading} ${choice}`)).slice(0, 16);
  }
  return readings.map((reading) => reading.trim());
}
function sourceWordFormIssue(source2, pos, answer, usage, language = "zh") {
  let first = null;
  for (const reading of entryReadings(source2)) {
    const issue = readingIssue(source2, reading, pos, answer, usage, language);
    if (!issue) return null;
    first ??= issue;
  }
  return first;
}
function readingIssue(source2, reading, pos, answer, usage, language) {
  const sourceWords = tokens(reading);
  const candidate = normalized(answer);
  const answerWords = tokens(candidate);
  const fixedSource = sourceWords.filter((word) => !placeholder(word));
  const related = sourceWords.length === 1 ? hasWordForm(sourceWords[0], candidate, normalizePartOfSpeech(pos)) || answerWords.length > 1 && answerWords.some(
    (part) => hasWordForm(sourceWords[0], part, normalizePartOfSpeech(pos))
  ) : usage ? fixedSource.some(
    (word) => answerWords.some((part) => hasWordForm(word, part))
  ) : fixedSource.some(
    (word, index3) => index3 === 0 && answerWords.some((part) => hasWordForm(word, part))
  ) || answerWords.length > 0 && answerWords.every(
    (part) => fixedSource.some((word) => hasWordForm(word, part))
  );
  if (!related)
    return language === "en" ? `"${answer}" is not a form of the source "${source2}"; use an inflection of the source itself, not a synonym or derived word` : `「${answer}」不是指定單字「${source2}」的合法詞形；請保留來源單字，不要換成同義詞或衍生詞`;
  if (usage && sourceWords.length > 1 && !hasPhraseUsage(sourceWords, tokens(usage)))
    return language === "en" ? `usage "${usage}" does not contain the words of the source phrase "${source2}"; keep every fixed word of the phrase (inflected forms are fine)` : `「${usage}」沒有保留來源片語「${source2}」的組成；請使用實際詞形並保留片語中的字詞`;
  return null;
}
var WORD_CHAR = /[A-Za-z0-9]/;
function wordOccurrences(haystack, needle) {
  if (!needle) return [];
  const found = [];
  const lowerHay = haystack.toLocaleLowerCase();
  const lowerNeedle = needle.toLocaleLowerCase();
  let from = 0;
  for (; ; ) {
    const at = lowerHay.indexOf(lowerNeedle, from);
    if (at === -1) return found;
    const before2 = at === 0 ? "" : haystack[at - 1];
    const after2 = haystack[at + needle.length] ?? "";
    if (!WORD_CHAR.test(before2) && !WORD_CHAR.test(after2)) found.push(at);
    from = at + 1;
  }
}
function locateUsageAnswer(prose, usage, answer, language = "zh") {
  const en = language === "en";
  if (!usage.trim())
    return { issue: en ? "usage is empty" : "缺少目標用法 usage" };
  const usages = wordOccurrences(prose, usage);
  if (usages.length !== 1)
    return {
      issue: en ? `"${usage}" occurs ${usages.length} times in the text; ${usages.length ? "give a longer usage that occurs exactly once" : "answer and usage must be copied exactly from the text"}` : "目標用法必須在原文恰好出現一次"
    };
  const answers = wordOccurrences(usage, answer);
  if (answers.length !== 1)
    return {
      issue: answers.length ? en ? `answer "${answer}" occurs ${answers.length} times inside usage "${usage}"; it must occur exactly once` : `答案在目標用法中出現 ${answers.length} 次，必須恰好一次` : en ? `answer "${answer}" is not inside usage "${usage}" as whole words` : "答案必須位於目標用法內且不超出範圍"
    };
  return { at: usages[0] + answers[0] };
}
function teaching(source2, distractors, mode) {
  return mode === "agent" ? assembleAgentTeaching(source2) : assembleOptionTeaching(source2, distractors);
}
function text(value) {
  return typeof value === "string" ? value.trim() : "";
}
function stringArray(value) {
  return Array.isArray(value) ? value.map((item) => text(item)).filter(Boolean) : [];
}
function usableDistractors(answer, candidates, count, allowPhrases = false) {
  const answerKey = answer.toLocaleLowerCase();
  const singleToken = !/\s/.test(answer);
  const seen = /* @__PURE__ */ new Set([answerKey]);
  const kept = [];
  for (const candidate of candidates) {
    const key = candidate.toLocaleLowerCase();
    if (seen.has(key)) continue;
    if (!allowPhrases && singleToken && /\s/.test(candidate)) continue;
    seen.add(key);
    kept.push(candidate);
    if (kept.length === count) return kept;
  }
  return null;
}
function buildSlots(words) {
  const slots = [];
  words.forEach((word, wordIndex) => {
    word.senses.forEach((_, senseIndex) => {
      slots.push({
        ref: `s${slots.length + 1}`,
        senseIndex,
        sourceRef: createSourceRef(wordIndex, senseIndex),
        word
      });
    });
  });
  return slots;
}
function wordBankSourceSlots(words, blanks, mode = "generated") {
  const slots = new Map(buildSlots(words).map((slot) => [slot.ref, slot]));
  const seen = /* @__PURE__ */ new Set();
  blanks.forEach((blank2, index3) => {
    const ref = isRecord(blank2) ? text(blank2.ref) : "";
    if (!ref) throw new Error(`文意選填第 ${index3 + 1} 格缺少來源 ref`);
    if (!slots.has(ref))
      throw new Error(`文意選填第 ${index3 + 1} 格有未知的來源 ref「${ref}」`);
    if (mode === "generated" && seen.has(ref))
      throw new Error(`文意選填來源 ref「${ref}」重複`);
    seen.add(ref);
  });
  if (mode === "generated" && seen.size !== slots.size)
    throw new Error("文意選填必須將本批每個來源 ref 各配置一次");
  return slots;
}
function resolveSlot(slots, ref, position, mode = "generated") {
  if (!slots.length) return null;
  if (mode === "agent") {
    if (ref) return slots.find((slot) => slot.ref === ref) ?? null;
    return slots.length === 1 ? slots[0] : null;
  }
  return slots.find((slot) => slot.ref === ref) ?? slots[position % slots.length];
}
function multipleChoiceItem(slot, style, prompt, answer, distractors, difficulty, source2, mode) {
  const { answerIndex, options } = placeAnswer(
    answer,
    distractors,
    `${mode === "agent" ? slot.word.senses[slot.senseIndex].id : slot.sourceRef}:${prompt}`
  );
  return {
    answerIndex,
    difficulty,
    kind: "multipleChoice",
    options,
    prompt,
    questionStyle: style,
    sourceRef: slot.sourceRef,
    ...teaching(source2, distractors, mode)
  };
}
function assembleSentences(value, kind, difficulty, words, mode) {
  const slots = buildSlots(words);
  const items = Array.isArray(value.items) ? value.items : [];
  if (!items.length) throw new Error("AI 回覆沒有 items");
  const dropped = [];
  const questions = [];
  items.forEach((raw, position) => {
    if (!isRecord(raw)) return dropped.push(`第 ${position + 1} 筆格式錯誤`);
    const slot = resolveSlot(slots, text(raw.ref), position, mode);
    if (!slot) return dropped.push(`第 ${position + 1} 筆對不到輸入詞義`);
    const sentence = text(raw.sentence);
    const answer = text(raw.answer);
    const usage = text(raw.usage) || (mode === "agent" ? answer : "");
    if (!sentence || !answer || !usage)
      return dropped.push(`${slot.word.word}：缺少句子、目標用法或答案`);
    const location = locateUsageAnswer(sentence, usage, answer);
    if ("issue" in location)
      return dropped.push(`${slot.word.word}：${location.issue}`);
    if (mode === "generated") {
      const wordFormIssue = sourceWordFormIssue(
        slot.word.word,
        slot.word.senses[slot.senseIndex].pos,
        answer,
        usage
      );
      if (wordFormIssue) return dropped.push(wordFormIssue);
    }
    const answerAt = location.at;
    const prompt = `${sentence.slice(0, answerAt)}_____${sentence.slice(answerAt + answer.length)}`;
    const distractors = usableDistractors(
      answer,
      stringArray(raw.distractors),
      3,
      true
    );
    if (!distractors)
      return dropped.push(`${slot.word.word}：干擾選項不足或重複`);
    questions.push(
      multipleChoiceItem(
        slot,
        kind,
        prompt,
        answer,
        distractors,
        difficulty,
        raw,
        mode
      )
    );
  });
  if (!questions.length) throw new Error(dropped[0] ?? "AI 回覆沒有可用的題目");
  return { dropped, payload: { kind: "questions", questions } };
}
function cutBlanks(passage, blanks) {
  const ordered = [...blanks].sort((first, second) => first.at - second.at);
  let result = "";
  let cursor = 0;
  ordered.forEach((blank2, index3) => {
    result += passage.slice(cursor, blank2.at) + blankToken(index3);
    cursor = blank2.at + blank2.answer.length;
  });
  return { children: ordered, passage: result + passage.slice(cursor) };
}
function assemblePassage(value, format2, difficulty, words, mode) {
  const spec = PASSAGE_FORMATS[format2];
  const slots = buildSlots(words);
  const title = text(value.title);
  const rawPassage = text(value.passage);
  if (!title || !rawPassage) throw new Error("AI 回覆缺少標題或文章");
  const wordKeys = words.map((_, wordIndex) => createSourceRef(wordIndex));
  const dropped = [];
  if (format2 === "reading") {
    const items = Array.isArray(value.items) ? value.items : [];
    const children2 = items.flatMap((raw2, position) => {
      if (!isRecord(raw2)) return [];
      const slot = resolveSlot(
        slots,
        text(raw2.ref),
        position,
        text(raw2.ref) ? mode : "generated"
      );
      const question2 = text(raw2.question);
      const answer = text(raw2.answer);
      const distractors = usableDistractors(
        answer,
        stringArray(raw2.distractors),
        3,
        mode === "agent"
      );
      if (!slot || !question2 || !answer || !distractors) {
        dropped.push(`閱讀題第 ${position + 1} 題資料不完整`);
        return [];
      }
      const { answerIndex, options } = placeAnswer(
        answer,
        distractors,
        `${mode === "agent" ? slot.word.senses[slot.senseIndex].id : slot.sourceRef}:${question2}`
      );
      return [
        {
          answerIndex,
          kind: "multipleChoice",
          options,
          prompt: question2,
          sourceRef: slot.sourceRef,
          ...teaching(raw2, distractors, mode)
        }
      ];
    });
    if (!children2.length) throw new Error("AI 回覆沒有可用的閱讀子題");
    return {
      dropped,
      payload: {
        kind: "questions",
        questions: [
          {
            difficulty,
            format: format2,
            kind: "reading",
            passage: rawPassage,
            questions: children2,
            title,
            wordKeys
          }
        ]
      }
    };
  }
  const bankSlots = format2 === "wordBank" ? wordBankSourceSlots(
    words,
    Array.isArray(value.blanks) ? value.blanks : [],
    mode
  ) : null;
  const raw = format2 === "discourse" ? (Array.isArray(value.removals) ? value.removals : []).filter(isRecord).map((item) => ({
    answer: text(item.sentence),
    usage: "",
    ref: "",
    source: item
  })) : (Array.isArray(value.blanks) ? value.blanks : []).flatMap(
    (item) => isRecord(item) ? [
      {
        answer: text(item.answer),
        usage: text(item.usage) || (mode === "agent" ? text(item.answer) : ""),
        ref: text(item.ref),
        source: item
      }
    ] : []
  );
  const located = [];
  raw.forEach((item, position) => {
    const slot = bankSlots ? bankSlots.get(item.ref) : resolveSlot(
      slots,
      item.ref,
      position,
      format2 === "discourse" ? "generated" : mode
    );
    if (mode === "agent" && !slot) {
      dropped.push(`第 ${position + 1} 格缺少有效來源 ref；請指定 sources.ref`);
      return;
    }
    let at;
    if (format2 === "discourse") {
      const hits = wordOccurrences(rawPassage, item.answer);
      if (hits.length !== 1) {
        dropped.push(
          `「${item.answer.slice(0, 24)}」在文章中出現 ${hits.length} 次，必須恰好一次`
        );
        return;
      }
      at = hits[0];
    } else {
      const location = locateUsageAnswer(rawPassage, item.usage, item.answer);
      if ("issue" in location) {
        dropped.push(`第 ${position + 1} 格：${location.issue}`);
        return;
      }
      at = location.at;
    }
    if (mode === "generated" && format2 === "wordBank" && slot) {
      const wordFormIssue = sourceWordFormIssue(
        slot.word.word,
        slot.word.senses[slot.senseIndex].pos,
        item.answer,
        item.usage
      );
      if (wordFormIssue) {
        dropped.push(wordFormIssue);
        return;
      }
    }
    if (located.some(
      (existing) => at < existing.at + existing.answer.length && existing.at < at + item.answer.length
    )) {
      dropped.push(`「${item.answer.slice(0, 24)}」與其他空格重疊`);
      return;
    }
    located.push({
      answer: item.answer,
      at,
      slot,
      source: item.source
    });
  });
  if (!located.length)
    throw new Error(dropped[0] ?? "文章中找不到可用的空格位置");
  const { children, passage } = cutBlanks(rawPassage, located);
  const answers = children.map((child) => child.answer);
  if (spec.sharedBank) {
    const candidates = stringArray(value.options);
    if (candidates.length !== spec.optionCount || new Set(candidates.map((option) => option.toLocaleLowerCase())).size !== candidates.length || answers.some((answer) => !candidates.includes(answer)))
      throw new Error(
        `共用選項必須有 ${spec.optionCount} 個不重複選項並包含每格答案`
      );
    if (new Set(answers.map((answer) => answer.toLocaleLowerCase())).size !== answers.length)
      throw new Error("共用選項的每個答案只能配置到一個空格");
    const sharedTeaching = (child, used) => {
      const own = mode === "agent" ? assembleAgentTeaching(child.source) : {};
      if (own.whyWrong) return own;
      return {
        ...own,
        ...assembleSharedBankTeaching(
          child.source,
          value,
          format2,
          child.answer,
          used
        )
      };
    };
    const bank = placeAnswer(
      candidates[0],
      candidates.slice(1),
      `${title}:bank`
    ).options;
    return {
      dropped,
      payload: {
        kind: "questions",
        questions: [
          {
            difficulty,
            format: format2,
            kind: "reading",
            optionBank: bank,
            passage,
            questions: children.map((child, index3) => ({
              answerIndex: bank.indexOf(child.answer),
              blank: index3 + 1,
              kind: "multipleChoice",
              options: bank,
              prompt: `Blank ${index3 + 1}`,
              sourceRef: format2 === "wordBank" ? child.slot.sourceRef : (child.slot ?? slots[index3 % slots.length]).sourceRef,
              ...sharedTeaching(child, answers)
            })),
            title,
            wordKeys
          }
        ]
      }
    };
  }
  const questions = children.flatMap((child, index3) => {
    const source2 = child.source;
    const distractors = usableDistractors(
      child.answer,
      stringArray(source2?.distractors),
      3,
      true
    );
    if (!distractors) {
      dropped.push(`第 ${index3 + 1} 格干擾選項不足`);
      return [];
    }
    const { answerIndex, options } = placeAnswer(
      child.answer,
      distractors,
      `${title}:${index3}`
    );
    return [
      {
        answerIndex,
        blank: index3 + 1,
        kind: "multipleChoice",
        options,
        prompt: `Blank ${index3 + 1}`,
        sourceRef: (child.slot ?? slots[index3 % slots.length]).sourceRef,
        ...teaching(source2, distractors, mode)
      }
    ];
  });
  if (!questions.length) throw new Error(dropped[0] ?? "AI 回覆沒有可用的空格");
  const kept = new Set(questions.map((question2) => question2.blank));
  let renumbered = passage;
  let next = 1;
  for (let index3 = 1; index3 <= children.length; index3 += 1) {
    renumbered = kept.has(index3) ? renumbered.replace(blankToken(index3 - 1), blankToken(next++ - 1)) : renumbered.replace(blankToken(index3 - 1), children[index3 - 1].answer);
  }
  questions.forEach((question2, index3) => {
    question2.blank = index3 + 1;
    question2.prompt = `Blank ${index3 + 1}`;
  });
  return {
    dropped,
    payload: {
      kind: "questions",
      questions: [
        {
          difficulty,
          format: format2,
          kind: "reading",
          passage: renumbered,
          questions,
          title,
          wordKeys
        }
      ]
    }
  };
}
function assembleGeneratedQuestions(value, kind, difficulty, words, mode = "generated") {
  if (!isRecord(value)) throw new Error("AI 回覆必須是 JSON object");
  return isPassageKind(kind) ? assemblePassage(value, kind, difficulty, words, mode) : assembleSentences(value, kind, difficulty, words, mode);
}
var ROUND_CONSTANTS = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var encoder = new TextEncoder();
var schedule = new Uint32Array(64);
function rotateRight(value, bits) {
  return value >>> bits | value << 32 - bits;
}
function sha256(bytes) {
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const block = new Uint8Array(paddedLength);
  block.set(bytes);
  block[bytes.length] = 128;
  const view = new DataView(block.buffer);
  const bitLength = bytes.length * 8;
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 4294967296));
  view.setUint32(paddedLength - 4, bitLength % 4294967296);
  let h0 = 1779033703;
  let h1 = 3144134277;
  let h2 = 1013904242;
  let h3 = 2773480762;
  let h4 = 1359893119;
  let h5 = 2600822924;
  let h6 = 528734635;
  let h7 = 1541459225;
  for (let offset2 = 0; offset2 < paddedLength; offset2 += 64) {
    for (let index3 = 0; index3 < 16; index3 += 1)
      schedule[index3] = view.getUint32(offset2 + index3 * 4);
    for (let index3 = 16; index3 < 64; index3 += 1) {
      const previous = schedule[index3 - 15];
      const recent = schedule[index3 - 2];
      const s0 = rotateRight(previous, 7) ^ rotateRight(previous, 18) ^ previous >>> 3;
      const s1 = rotateRight(recent, 17) ^ rotateRight(recent, 19) ^ recent >>> 10;
      schedule[index3] = schedule[index3 - 16] + s0 + schedule[index3 - 7] + s1 >>> 0;
    }
    let a2 = h0;
    let b = h1;
    let c2 = h2;
    let d2 = h3;
    let e2 = h4;
    let f3 = h5;
    let g4 = h6;
    let h8 = h7;
    for (let index3 = 0; index3 < 64; index3 += 1) {
      const s1 = rotateRight(e2, 6) ^ rotateRight(e2, 11) ^ rotateRight(e2, 25);
      const choice = e2 & f3 ^ ~e2 & g4;
      const temp1 = h8 + s1 + choice + ROUND_CONSTANTS[index3] + schedule[index3] >>> 0;
      const s0 = rotateRight(a2, 2) ^ rotateRight(a2, 13) ^ rotateRight(a2, 22);
      const majority = a2 & b ^ a2 & c2 ^ b & c2;
      const temp2 = s0 + majority >>> 0;
      h8 = g4;
      g4 = f3;
      f3 = e2;
      e2 = d2 + temp1 >>> 0;
      d2 = c2;
      c2 = b;
      b = a2;
      a2 = temp1 + temp2 >>> 0;
    }
    h0 = h0 + a2 >>> 0;
    h1 = h1 + b >>> 0;
    h2 = h2 + c2 >>> 0;
    h3 = h3 + d2 >>> 0;
    h4 = h4 + e2 >>> 0;
    h5 = h5 + f3 >>> 0;
    h6 = h6 + g4 >>> 0;
    h7 = h7 + h8 >>> 0;
  }
  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  for (const [index3, word] of [h0, h1, h2, h3, h4, h5, h6, h7].entries())
    digestView.setUint32(index3 * 4, word);
  return digest;
}
var HASH_BYTE_LENGTH = 16;
var HASH_HEX_LENGTH = HASH_BYTE_LENGTH * 2;
function toHex(bytes, byteLength) {
  let hex = "";
  for (let index3 = 0; index3 < byteLength; index3 += 1)
    hex += bytes[index3].toString(16).padStart(2, "0");
  return hex;
}
function hashText(text6) {
  return toHex(sha256(encoder.encode(text6)), HASH_BYTE_LENGTH);
}
function canonicalize(value, inArray = false) {
  if (value === void 0 || typeof value === "function" || typeof value === "symbol")
    return inArray ? null : void 0;
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint")
    throw new TypeError("Cannot hash a BigInt value");
  if (Array.isArray(value))
    return value.map((item) => canonicalize(item, true));
  if (typeof value === "object") {
    const normalized2 = {};
    for (const key of Object.keys(value).sort()) {
      const item = canonicalize(value[key]);
      if (item !== void 0) normalized2[key] = item;
    }
    return normalized2;
  }
  return value;
}
function canonicalHash(value) {
  return hashText(JSON.stringify(canonicalize(value)) ?? "undefined");
}
function randomUUID() {
  const webCrypto = globalThis.crypto;
  if (typeof webCrypto?.randomUUID === "function")
    return webCrypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof webCrypto?.getRandomValues === "function") {
    webCrypto.getRandomValues(bytes);
  } else {
    for (let index3 = 0; index3 < bytes.length; index3 += 1)
      bytes[index3] = Math.floor(Math.random() * 256);
  }
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join("")
  ].join("-");
}
function normalizeWordKey(word) {
  return word.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}
var wordCollator = new Intl.Collator("en", {
  sensitivity: "base",
  numeric: true
});
function isSetWordKey(wordKey) {
  return /^word-[0-9a-f]{32}$/u.test(wordKey);
}
function asSenseId(value) {
  return value;
}
function buildSenseId(wordKey, pos, meaningZh) {
  return `sense-${canonicalHash({ wordKey, pos: normalizePartOfSpeech(pos) || pos.trim().toLocaleLowerCase(), meaningZh: meaningZh.trim() })}`;
}
function buildQuestionFingerprint(question2) {
  const content = question2.kind === "reading" ? {
    ...question2,
    questions: question2.questions.map(({ id: _id, ...child }) => child)
  } : question2;
  return `fingerprint-${canonicalHash(content)}`;
}
function buildQuestionId(sourceId) {
  const normalized2 = sourceId?.trim();
  if (normalized2) return normalized2;
  return `question-${randomUUID()}`;
}
function canonicalizeQuestion(question2) {
  const {
    id: rawId,
    fingerprint: _rawFingerprint,
    createdAt: rawCreatedAt,
    updatedAt: rawUpdatedAt,
    ...rawContent
  } = question2;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const createdAt = rawCreatedAt || now;
  const updatedAt = rawUpdatedAt || createdAt;
  const content = rawContent;
  return {
    ...content,
    id: buildQuestionId(rawId),
    fingerprint: buildQuestionFingerprint(content),
    createdAt,
    updatedAt
  };
}
function senseDescription(value) {
  const description = value?.trim();
  return description ? { description } : {};
}
function getQuestionSourceRefs(words) {
  return Object.fromEntries(
    words.flatMap((word, wordIndex) => [
      [
        createSourceRef(wordIndex),
        { wordKey: word.wordKey, senseId: word.senses[0].id }
      ],
      ...word.senses.map((sense2, senseIndex) => [
        createSourceRef(wordIndex, senseIndex),
        { wordKey: word.wordKey, senseId: sense2.id }
      ])
    ])
  );
}
function isValidAnswerIndex(optionCount, answerIndex) {
  return Number.isInteger(answerIndex) && answerIndex >= 0 && answerIndex < optionCount;
}
function questionPromptIssue(_questionStyle, prompt) {
  const blankRuns = prompt.match(/_+/gu) ?? [];
  return blankRuns.length === 1 && blankRuns[0] === "_____" ? null : "blank";
}
function passageBlankIssue(format2, passage, childCount) {
  const spec = PASSAGE_FORMATS[format2];
  if (format2 === "reading")
    return countBlankTokens(passage) === 0 ? null : "閱讀測驗的文章不可有空格";
  const numbers = blankTokenNumbers(passage);
  if (numbers.length !== childCount)
    return `文章的空格數（${numbers.length}）與題數（${childCount}）不一致`;
  const expected = Array.from({ length: childCount }, (_, index3) => index3 + 1);
  if (numbers.some((value, index3) => value !== expected[index3]))
    return "文章的空格必須從 __1__ 依序編號且不重複";
  if (spec.sharedBank && childCount > spec.optionCount)
    return `${format2} 的空格數不可超過選項數`;
  return null;
}
function text2(value) {
  return typeof value === "string" ? value.trim() : "";
}
function optionalText(value, field) {
  if (value === void 0) return void 0;
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${field} 格式錯誤`);
  return value.trim();
}
function stringList(value, field) {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item.trim()))
    throw new Error(`${field} 必須是非空字串陣列`);
  return value.map((item) => item.trim());
}
function assertSchemaEnvelope(value, required = true) {
  if (required && value.schemaVersion !== 1)
    throw new Error("匯入資料缺少 schemaVersion 1");
  if (value.schemaVersion !== void 0 && value.schemaVersion !== 1)
    throw new Error("只支援 schemaVersion 1");
  if (value.batch !== void 0 && (typeof value.batch !== "number" || !Number.isInteger(value.batch) || value.batch < 1))
    throw new Error("batch 必須是正整數");
}
function questionDifficulty(value, index3, allowedDifficulty) {
  if (value === 1 || value === 2 || value === 3) {
    if (allowedDifficulty === void 0 || value === allowedDifficulty)
      return value;
  }
  if (allowedDifficulty !== void 0)
    throw new Error(
      `第 ${index3 + 1} 題 difficulty 必須是 ${allowedDifficulty}`
    );
  throw new Error(`第 ${index3 + 1} 題缺少有效 difficulty`);
}
function childQuestionId(question2) {
  return `child-${canonicalHash(question2)}`;
}
function normalizeSense(value, wordKey, index3) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`第 ${index3 + 1} 個詞義格式錯誤`);
  const source2 = value;
  assertKnownKeys(
    source2,
    ["id", "pos", "meaningZh", "examples", "supplementary", "description"],
    `senses[${index3}]`
  );
  const rawPos = requiredText(source2.pos, `senses[${index3}].pos`);
  const pos = normalizePartOfSpeech(rawPos);
  if (!pos) throw new Error(`senses[${index3}].pos 不是支援的詞性`);
  const meaningZh = requiredText(
    source2.meaningZh,
    `senses[${index3}].meaningZh`
  );
  const examples = source2.examples;
  if (!Array.isArray(examples))
    throw new Error(`senses[${index3}].examples 格式錯誤`);
  if (!examples.every((example) => typeof example === "string"))
    throw new Error(`senses[${index3}].examples 格式錯誤`);
  if (typeof source2.supplementary !== "boolean")
    throw new Error(`senses[${index3}].supplementary 格式錯誤`);
  if (source2.description !== void 0 && typeof source2.description !== "string")
    throw new Error(`senses[${index3}].description 格式錯誤`);
  const id = requiredText(source2.id, `senses[${index3}].id`);
  const expectedId = buildSenseId(wordKey, pos, meaningZh);
  if (id !== expectedId)
    throw new Error(`senses[${index3}].id 與 wordKey、pos、meaningZh 不一致`);
  return {
    id: expectedId,
    pos,
    meaningZh,
    examples: examples.map((example) => example.trim()).filter(Boolean),
    supplementary: source2.supplementary,
    ...senseDescription(source2.description)
  };
}
function normalizeWord(value, index3) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`第 ${index3 + 1} 個單字格式錯誤`);
  const source2 = value;
  assertKnownKeys(
    source2,
    ["wordKey", "word", "senses", "starred", "updatedAt"],
    `words[${index3}]`
  );
  const word = requiredText(source2.word, `words[${index3}].word`);
  const rawWordKey = requiredText(source2.wordKey, `words[${index3}].wordKey`);
  const wordKey = normalizeWordKey(rawWordKey);
  if (!isSetWordKey(wordKey) && wordKey !== normalizeWordKey(word))
    throw new Error(`words[${index3}].wordKey 必須與 word 相符`);
  const rawSenses = source2.senses;
  if (!Array.isArray(rawSenses))
    throw new Error(`第 ${index3 + 1} 個單字的 senses 格式錯誤`);
  if (!rawSenses.length) throw new Error(`第 ${index3 + 1} 個單字缺少 senses`);
  if (source2.starred !== void 0 && typeof source2.starred !== "boolean")
    throw new Error(`words[${index3}].starred 格式錯誤`);
  const senses = rawSenses.map(
    (sense2, senseIndex) => normalizeSense(sense2, wordKey, senseIndex)
  );
  if (new Set(senses.map((sense2) => sense2.id)).size !== senses.length)
    throw new Error(`第 ${index3 + 1} 個單字包含重複 sense`);
  return {
    wordKey,
    word,
    senses,
    ...source2.starred ? { starred: true } : {},
    updatedAt: requiredText(source2.updatedAt, `words[${index3}].updatedAt`)
  };
}
function sourceRef(value, index3, refs) {
  if (!refs) {
    if (value.sourceRef !== void 0)
      throw new Error(`第 ${index3 + 1} 題不應包含 sourceRef`);
    return null;
  }
  const key = text2(value.sourceRef);
  if (!key || !refs[key])
    throw new Error(`第 ${index3 + 1} 題缺少有效 sourceRef`);
  return refs[key];
}
function assertEnglish(value, field, requireEnglish = false) {
  if (requireEnglish && containsHan(value))
    throw new Error(`${field} 必須使用英文`);
}
function readQuestionStyle(value, index3) {
  if (value === "vocabulary" || value === "grammar") return value;
  throw new Error(`第 ${index3 + 1} 題缺少題型`);
}
function readPassageFormat(value, index3) {
  if (value === "reading" || value === "cloze" || value === "wordBank" || value === "discourse")
    return value;
  throw new Error(`第 ${index3 + 1} 題的題組格式無效`);
}
function assertGeneratedIdentity(value, index3) {
  const generatedOnlyKeys = [
    "id",
    "fingerprint",
    "createdAt",
    "updatedAt",
    "wordKey",
    "senseId"
  ];
  const present2 = generatedOnlyKeys.filter((key) => value[key] !== void 0);
  if (present2.length)
    throw new Error(
      `第 ${index3 + 1} 題 AI 回覆不可包含正式身份欄位：${present2.join("、")}`
    );
}
function generatedQuestionId(value, refs) {
  return refs ? buildQuestionId() : buildQuestionId(requiredText(value, "question.id"));
}
function generatedTimestamp(value, generatedAt, refs) {
  return refs ? generatedAt : requiredText(value, "question.timestamp");
}
function normalizeMultipleChoice(value, index3, refs, allowedDifficulty, expectedQuestionStyle, requireEnglish = false) {
  assertKnownKeys(
    value,
    [
      "id",
      "fingerprint",
      "wordKey",
      "senseId",
      "sourceRef",
      "difficulty",
      "explanation",
      "createdAt",
      "updatedAt",
      "kind",
      "questionStyle",
      "prompt",
      "options",
      "answerIndex",
      "trap",
      "whyWrong"
    ],
    `questions[${index3}]`
  );
  if (refs) assertGeneratedIdentity(value, index3);
  const prompt = requiredText(value.prompt, `questions[${index3}].prompt`);
  const options = stringList(value.options, `questions[${index3}].options`);
  const answerIndex = typeof value.answerIndex === "number" ? value.answerIndex : Number.NaN;
  if (options.length !== 4 || !isValidAnswerIndex(options.length, answerIndex))
    throw new Error(`第 ${index3 + 1} 題選擇題資料不完整`);
  const questionStyle = readQuestionStyle(value.questionStyle, index3);
  if (expectedQuestionStyle && questionStyle !== expectedQuestionStyle)
    throw new Error(`第 ${index3 + 1} 題題型必須是 ${expectedQuestionStyle}`);
  if (questionPromptIssue(questionStyle, prompt))
    throw new Error(`第 ${index3 + 1} 題題幹必須且只能包含一個 _____`);
  assertEnglish(prompt, `第 ${index3 + 1} 題題幹`, requireEnglish);
  for (const [optionIndex, option] of options.entries())
    assertEnglish(
      option,
      `第 ${index3 + 1} 題選項 ${optionIndex + 1}`,
      requireEnglish
    );
  const resolvedSource = sourceRef(value, index3, refs);
  const wordKey = resolvedSource?.wordKey ?? normalizeWordKey(
    value.wordKey === void 0 ? "" : requiredText(value.wordKey, `questions[${index3}].wordKey`)
  );
  const senseId = asSenseId(
    resolvedSource?.senseId ?? (value.senseId === void 0 ? "" : requiredText(value.senseId, `questions[${index3}].senseId`))
  );
  if (!wordKey || !senseId)
    throw new Error(`第 ${index3 + 1} 題必須綁定 wordKey 與 senseId`);
  const trap = optionalText(value.trap, `questions[${index3}].trap`);
  const explanation = optionalText(
    value.explanation,
    `questions[${index3}].explanation`
  );
  const whyWrong = readWhyWrong(value.whyWrong, `questions[${index3}].whyWrong`);
  const content = {
    kind: "multipleChoice",
    wordKey,
    senseId,
    difficulty: questionDifficulty(value.difficulty, index3, allowedDifficulty),
    questionStyle,
    prompt,
    options,
    answerIndex,
    explanation,
    trap,
    whyWrong
  };
  const fingerprint = buildQuestionFingerprint(content);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    ...content,
    id: generatedQuestionId(value.id, refs),
    fingerprint,
    createdAt: generatedTimestamp(value.createdAt, now, refs),
    updatedAt: generatedTimestamp(value.updatedAt, now, refs)
  };
}
function readWhyWrong(value, field) {
  if (value === void 0) return void 0;
  if (!isRecord(value) || !Object.values(value).every((item) => typeof item === "string"))
    throw new Error(`${field} 格式錯誤`);
  return value;
}
function normalizeReading(value, index3, refs, allowedDifficulty, requireEnglish = false) {
  assertKnownKeys(
    value,
    [
      "id",
      "fingerprint",
      "difficulty",
      "explanation",
      "createdAt",
      "updatedAt",
      "kind",
      "format",
      "title",
      "passage",
      "wordKeys",
      "questions",
      "optionBank"
    ],
    `questions[${index3}]`
  );
  if (refs) assertGeneratedIdentity(value, index3);
  const format2 = readPassageFormat(value.format, index3);
  const spec = PASSAGE_FORMATS[format2];
  const optionBank = value.optionBank === void 0 ? void 0 : stringList(value.optionBank, `questions[${index3}].optionBank`);
  if (spec.sharedBank && (!optionBank || optionBank.length !== spec.optionCount))
    throw new Error(
      `第 ${index3 + 1} 題必須提供 ${spec.optionCount} 個共用選項`
    );
  if (!spec.sharedBank && optionBank)
    throw new Error(`第 ${index3 + 1} 題不該有共用選項`);
  const title = requiredText(value.title, `questions[${index3}].title`);
  const passage = requiredText(value.passage, `questions[${index3}].passage`);
  assertEnglish(title, `第 ${index3 + 1} 題標題`, requireEnglish);
  assertEnglish(passage, `第 ${index3 + 1} 題文章`, requireEnglish);
  const rawWordKeys = stringList(
    value.wordKeys,
    `questions[${index3}].wordKeys`
  );
  const wordKeys = rawWordKeys.map((wordKey) => {
    if (!refs) return normalizeWordKey(wordKey);
    const source2 = refs[wordKey];
    if (!source2) throw new Error(`第 ${index3 + 1} 題包含未知 sourceRef`);
    return source2.wordKey;
  });
  if (new Set(wordKeys).size !== wordKeys.length)
    throw new Error(`第 ${index3 + 1} 題 wordKeys 不可重複`);
  const rawQuestions = value.questions;
  if (!Array.isArray(rawQuestions))
    throw new Error(`第 ${index3 + 1} 題 questions 格式錯誤`);
  if (!wordKeys.length || !rawQuestions.length)
    throw new Error(`第 ${index3 + 1} 題閱讀資料不完整`);
  const childIds = /* @__PURE__ */ new Set();
  const questions = rawQuestions.map((item, childIndex) => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new Error(`閱讀題 ${childIndex + 1} 格式錯誤`);
    const child = item;
    assertKnownKeys(
      child,
      [
        "id",
        "kind",
        "blank",
        "sourceRef",
        "prompt",
        "options",
        "answerIndex",
        "wordKey",
        "senseId",
        "explanation",
        "whyWrong"
      ],
      `reading.questions[${childIndex}]`
    );
    if (refs) assertGeneratedIdentity(child, childIndex);
    if (child.kind !== "multipleChoice")
      throw new Error(`閱讀題 ${childIndex + 1} 必須是 multipleChoice`);
    const prompt = requiredText(
      child.prompt,
      `reading.questions[${childIndex}].prompt`
    );
    const options = stringList(
      child.options,
      `reading.questions[${childIndex}].options`
    );
    const answerIndex = typeof child.answerIndex === "number" ? child.answerIndex : Number.NaN;
    if (options.length !== spec.optionCount || !isValidAnswerIndex(options.length, answerIndex))
      throw new Error(`第 ${childIndex + 1} 小題選項資料不完整`);
    if (spec.sharedBank && optionBank && options.some((option, at) => option !== optionBank[at]))
      throw new Error(`第 ${childIndex + 1} 小題必須使用共用選項`);
    assertEnglish(prompt, `閱讀題 ${childIndex + 1} 題幹`, requireEnglish);
    for (const [optionIndex, option] of options.entries())
      assertEnglish(
        option,
        `閱讀題 ${childIndex + 1} 選項 ${optionIndex + 1}`,
        requireEnglish
      );
    const resolvedSource = sourceRef(child, childIndex, refs);
    const wordKey = resolvedSource?.wordKey ?? normalizeWordKey(
      child.wordKey === void 0 ? "" : requiredText(
        child.wordKey,
        `reading.questions[${childIndex}].wordKey`
      )
    );
    const senseId = asSenseId(
      resolvedSource?.senseId ?? (child.senseId === void 0 ? "" : requiredText(
        child.senseId,
        `reading.questions[${childIndex}].senseId`
      ))
    );
    if (!wordKey || !senseId)
      throw new Error(`閱讀題 ${childIndex + 1} 必須綁定 wordKey 與 senseId`);
    const normalized2 = {
      kind: "multipleChoice",
      ...spec.blanks ? { blank: childIndex + 1 } : {},
      prompt,
      options,
      answerIndex,
      wordKey,
      senseId,
      explanation: optionalText(
        child.explanation,
        `reading.questions[${childIndex}].explanation`
      ),
      whyWrong: readWhyWrong(
        child.whyWrong,
        `reading.questions[${childIndex}].whyWrong`
      )
    };
    const id = refs ? childQuestionId(normalized2) : requiredText(child.id, `reading.questions[${childIndex}].id`);
    if (childIds.has(id))
      throw new Error(`閱讀題 ${childIndex + 1} id 不可重複`);
    childIds.add(id);
    return { ...normalized2, id };
  });
  const blankIssue = passageBlankIssue(format2, passage, questions.length);
  if (blankIssue) throw new Error(`第 ${index3 + 1} 題${blankIssue}`);
  if (spec.sharedBank) {
    const answers = questions.map((child) => child.answerIndex);
    if (new Set(answers).size !== answers.length)
      throw new Error(`第 ${index3 + 1} 題共用選項每個只能用一次`);
  }
  const content = {
    kind: "reading",
    format: format2,
    ...optionBank ? { optionBank } : {},
    difficulty: questionDifficulty(value.difficulty, index3, allowedDifficulty),
    explanation: optionalText(
      value.explanation,
      `questions[${index3}].explanation`
    ),
    title,
    passage,
    wordKeys,
    questions
  };
  const fingerprint = buildQuestionFingerprint(content);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    ...content,
    id: generatedQuestionId(value.id, refs),
    fingerprint,
    createdAt: generatedTimestamp(value.createdAt, now, refs),
    updatedAt: generatedTimestamp(value.updatedAt, now, refs)
  };
}
function normalizeQuestion(value, index3, refs, allowedDifficulty, expectedQuestionKind, expectedQuestionStyle, requireEnglish = false) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`第 ${index3 + 1} 題格式錯誤`);
  const source2 = value;
  if (expectedQuestionKind && source2.kind !== expectedQuestionKind)
    throw new Error(`第 ${index3 + 1} 題類型不符合目前生成設定`);
  if (source2.kind === "reading")
    return normalizeReading(
      source2,
      index3,
      refs,
      allowedDifficulty,
      requireEnglish
    );
  if (source2.kind !== "multipleChoice")
    throw new Error(`第 ${index3 + 1} 題必須是 multipleChoice 或 reading`);
  return normalizeMultipleChoice(
    source2,
    index3,
    refs,
    allowedDifficulty,
    expectedQuestionStyle,
    requireEnglish
  );
}
function normalizeLibraryImportValue(parsedValue, options) {
  if (!parsedValue || typeof parsedValue !== "object" || Array.isArray(parsedValue))
    throw new Error("匯入資料必須是 object");
  const parsed = parsedValue;
  assertSchemaEnvelope(parsed, !options.questionSources);
  if (parsed.kind === "words") {
    assertKnownKeys(
      parsed,
      ["kind", "schemaVersion", "batch", "words"],
      "匯入資料"
    );
    if (!Array.isArray(parsed.words))
      throw new Error("找不到有效的 words 陣列");
    return { kind: "words", words: parsed.words.map(normalizeWord) };
  }
  if (parsed.kind === "questions") {
    assertKnownKeys(
      parsed,
      ["kind", "schemaVersion", "batch", "questions"],
      "匯入資料"
    );
    if (!Array.isArray(parsed.questions))
      throw new Error("找不到有效的 questions 陣列");
    const requireEnglish = options.requireEnglish ?? true;
    return {
      kind: "questions",
      questions: parsed.questions.map(
        (question2, index3) => normalizeQuestion(
          question2,
          index3,
          options.questionSources,
          options.allowedDifficulty,
          options.expectedQuestionKind,
          options.expectedQuestionStyle,
          requireEnglish
        )
      )
    };
  }
  throw new Error("找不到 words 或 questions");
}
function parseLibraryImportValue(value, options = {}) {
  try {
    return { valid: true, data: normalizeLibraryImportValue(value, options) };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : "JSON 格式錯誤"
    };
  }
}
var AgentQuestionError = class extends Error {
  constructor(code, field, message, sourceId) {
    super(message);
    this.code = code;
    this.field = field;
    this.sourceId = sourceId;
  }
  code;
  field;
  sourceId;
};
function questionSourceIds(question2) {
  return question2.kind === "reading" ? [...new Set(question2.questions.map((q) => q.senseId))] : [question2.senseId];
}
function validateQuestionItems(snapshot, items, mode, requestedSenseIds, parse9, warnings = () => []) {
  const questions = [];
  const report = {
    status: "success",
    mode,
    submittedCount: items.length,
    validCount: 0,
    savedCount: 0,
    failedCount: 0,
    errors: [],
    warnings: [],
    items: [],
    requestedSenseIds: [...new Set(requestedSenseIds)],
    usedSenseIds: [],
    unusedSenseIds: []
  };
  const sources = new Map(snapshot.words.flatMap((w) => w.senses.map((s3) => [s3.id, w.word])));
  if (!items.length || items.length > 200) {
    report.status = "rejected";
    report.errors.push({ itemId: "batch", sourceIndex: 0, severity: "error", code: "invalid_batch_size", field: "items", message: "Submit 1–200 independent items or passage groups per batch." });
    return { questions, report };
  }
  items.forEach((value, sourceIndex) => {
    const itemId = isRecord(value) && typeof value.itemId === "string" ? value.itemId : `item-${canonicalHash(value ?? null)}`;
    let sourceId = isRecord(value) && typeof value.senseId === "string" ? value.senseId : void 0;
    try {
      const parsed = parse9(value);
      const sourceIds = [...new Set(parsed.flatMap(questionSourceIds))];
      sourceId ??= sourceIds[0];
      const context2 = { itemId, sourceIndex, ...sourceId ? { sourceId, sourceWord: sources.get(sourceId) } : {} };
      report.warnings.push(...warnings(value).map((warning) => ({ ...context2, ...warning })));
      for (const question2 of parsed) if (snapshot.questions.some((old) => old.fingerprint === question2.fingerprint)) {
        report.warnings.push({ ...context2, severity: "warning", code: "matching_question", field: "content", message: "This set already has a question with identical content; keep or change it as the user prefers." });
      }
      questions.push(...parsed);
      report.validCount++;
      report.items.push({ itemId, sourceIds, questionIds: parsed.map((q) => q.id), valid: true });
    } catch (reason2) {
      sourceId ??= reason2 instanceof AgentQuestionError ? reason2.sourceId : void 0;
      const code = reason2 instanceof AgentQuestionError ? reason2.code : "invalid_question_structure";
      const field = reason2 instanceof AgentQuestionError ? reason2.field : reason2 instanceof z2.ZodError ? reason2.issues[0]?.path.join(".") || "output" : "output";
      report.errors.push({
        itemId,
        sourceIndex,
        ...sourceId ? { sourceId, sourceWord: sources.get(sourceId) } : {},
        severity: "error",
        code,
        field,
        message: reason2 instanceof Error ? reason2.message : "Invalid question format"
      });
      report.failedCount++;
      report.items.push({ itemId, sourceIds: sourceId ? [sourceId] : [], questionIds: [], valid: false });
    }
  });
  report.usedSenseIds = [...new Set(questions.flatMap(questionSourceIds))];
  report.unusedSenseIds = report.requestedSenseIds.filter((id) => !report.usedSenseIds.includes(id));
  report.status = report.failedCount ? report.validCount && mode === "partial" ? "partial_success" : "rejected" : "success";
  return { questions: report.status === "rejected" ? [] : questions, report };
}
var text3 = z3.string().trim().min(1);
var teaching2 = {
  explanation: z3.string().optional(),
  whyWrong: z3.union([
    z3.array(z3.object({ option: text3, reason: text3 })),
    z3.record(z3.string(), z3.string())
  ]).optional()
};
var source = {
  senseId: text3.optional().describe("Stable senseId of this item's source, copied exactly. Sources may be used in any order and more than once."),
  ref: text3.optional().describe("Same value as senseId (brief sources set ref = senseId); give either one. Optional when there is only one source.")
};
var blank = {
  ...source,
  usage: text3.optional().describe("A passage snippet locating the answer when it occurs more than once; optional when it occurs once."),
  answer: text3,
  ...teaching2
};
var choices = { distractors: z3.array(text3).length(3) };
function outputShape(kind) {
  const article = { title: text3, passage: text3 };
  const schema = kind === "vocabulary" ? z3.object({ items: z3.array(z3.object({ ...blank, sentence: text3, ...choices })).min(1).max(200) }) : kind === "reading" ? z3.object({ ...article, items: z3.array(z3.object({ ...source, question: text3, answer: text3, ...choices, ...teaching2 })).min(1) }) : kind === "discourse" ? z3.object({ ...article, options: z3.array(text3).length(5), unusedReason: z3.string().optional().describe("Why the unused sentence fits no gap. Each removal needs only its explanation, not per-option reasons."), removals: z3.array(z3.object({ ...source, sentence: text3, ...teaching2 })).min(1) }) : kind === "wordBank" ? z3.object({ ...article, options: z3.array(text3).length(10), optionMeanings: z3.array(z3.object({ option: text3, meaning: text3 })).optional().describe("Short Traditional Chinese meaning of every shared option, written once per set. Each blank needs only its explanation, not per-option reasons."), blanks: z3.array(z3.object(blank)).min(1) }) : z3.object({ ...article, blanks: z3.array(z3.object({ ...blank, ...choices })).min(1) });
  return schema;
}
function agentQuestionOutputSchema(kind) {
  return z3.toJSONSchema(outputShape(kind));
}
function parseAgentGeneratedQuestions(output, kind, difficulty, words, itemId) {
  const assembled = assembleGeneratedQuestions(output, kind, difficulty, words, "agent");
  if (assembled.dropped.length) throw new Error(assembled.dropped.join("；"));
  const parsed = parseLibraryImportValue(assembled.payload, {
    questionSources: getQuestionSourceRefs(words),
    allowedDifficulty: difficulty,
    requireEnglish: false
  });
  if (!parsed.valid) throw new Error(parsed.error);
  if (parsed.data.kind !== "questions") throw new Error("Invalid question data");
  return parsed.data.questions.map((question2) => {
    const normalized2 = canonicalizeQuestion(question2.kind === "reading" ? { ...question2, wordKeys: [...new Set(question2.questions.map((q) => q.wordKey))] } : question2);
    return { ...normalized2, id: `question-${canonicalHash(itemId ? { itemId, sourceIds: normalized2.kind === "reading" ? normalized2.questions.map((q) => q.senseId) : [normalized2.senseId] } : normalized2.fingerprint)}` };
  });
}
function collectAgentGeneratedQuestions(snapshot, kind, difficulty, senseIds, output, mode) {
  const requested = senseIds ? new Set(senseIds) : void 0;
  const words = snapshot.words.map((word) => ({ ...word, senses: word.senses.filter((s3) => !requested || requested.has(s3.id)) })).filter((w) => w.senses.length);
  const slots = words.flatMap((word) => word.senses.map((sense2) => ({ word, sense: sense2 })));
  const byId = new Map(slots.map((slot) => [slot.sense.id, slot]));
  const resolve = (raw) => {
    const senseId = typeof raw.senseId === "string" ? raw.senseId : void 0;
    const ref = typeof raw.ref === "string" ? raw.ref : void 0;
    if (senseId && ref && senseId !== ref)
      throw new AgentQuestionError("source_ref_conflict", "ref", "ref and senseId point to different sources; ref is the senseId, so give only one.", senseId);
    if (!senseId && ref && !byId.has(ref))
      throw new AgentQuestionError("unknown_source", "ref", `Source ${ref} is not in this set or the requested senseIds. Copy ref exactly from the brief (it equals the senseId); it is not a position number.`, ref);
    const id = senseId ?? ref ?? (slots.length === 1 ? slots[0].sense.id : void 0);
    if (!id) throw new AgentQuestionError("missing_source", "senseId", "Give this item a senseId; it may be omitted only when there is a single source.");
    const slot = byId.get(id);
    if (!slot) throw new AgentQuestionError("unknown_source", "senseId", `Source ${id} is not in this set or the requested senseIds.`, id);
    return slot;
  };
  const rawItems = kind === "vocabulary" && isRecord(output) && Array.isArray(output.items) ? output.items : [output];
  const items = rawItems.map((item) => {
    if (!isRecord(item) || item.senseId !== void 0) return item;
    const slot = typeof item.ref === "string" ? byId.get(item.ref) : slots.length === 1 ? slots[0] : void 0;
    return slot ? { ...item, senseId: slot.sense.id } : item;
  });
  const parse9 = (value) => {
    const candidate = kind === "vocabulary" ? { items: [value] } : value;
    const shaped = outputShape(kind).parse(candidate);
    const data = shaped;
    const field = kind === "cloze" || kind === "wordBank" ? "blanks" : kind === "discourse" ? "removals" : "items";
    const entries = data[field];
    data[field] = entries.map((raw) => {
      const slot = resolve(raw);
      const answer = kind === "discourse" ? String(raw.sentence) : String(raw.answer);
      if (kind === "vocabulary" || kind === "cloze" || kind === "wordBank") {
        const prose = kind === "vocabulary" ? String(raw.sentence) : String(data.passage);
        const usage = typeof raw.usage === "string" ? raw.usage : answer;
        const location = locateUsageAnswer(prose, usage, answer, "en");
        if ("issue" in location) throw new AgentQuestionError("answer_not_locatable", "usage", location.issue, slot.sense.id);
        if (kind !== "cloze") {
          const issue = sourceWordFormIssue(slot.word.word, slot.sense.pos, answer, usage, "en");
          if (issue) {
            const other = slots.find((o2) => o2.word !== slot.word && !sourceWordFormIssue(o2.word.word, o2.sense.pos, answer, usage));
            throw new AgentQuestionError(
              "source_answer_mismatch",
              "answer",
              other ? `${issue} The answer is a form of "${other.word.word}" in this set; check whether senseId should be ${other.sense.id}.` : issue,
              slot.sense.id
            );
          }
        }
      }
      if (Array.isArray(raw.distractors)) {
        const options = [answer, ...raw.distractors].map((option) => option.trim().toLocaleLowerCase());
        const repeated = [...new Set(options.filter((option, index3) => options.indexOf(option) !== index3))];
        if (repeated.length) throw new AgentQuestionError("duplicate_options", "distractors", `Repeated options: ${repeated.join(", ")} (the answer "${answer}" counts as an option); use different distractors.`, slot.sense.id);
      }
      return { ...raw, ref: `s${slots.indexOf(slot) + 1}` };
    });
    return parseAgentGeneratedQuestions(data, kind, difficulty, words, isRecord(value) && typeof value.itemId === "string" ? value.itemId : void 0);
  };
  const range = questionLengthRange(kind, difficulty);
  return validateQuestionItems(snapshot, items, mode, senseIds ?? [], parse9, (value) => {
    const prose = isRecord(value) ? kind === "vocabulary" ? value.sentence : value.passage : void 0;
    if (typeof prose !== "string") return [];
    const actual = countEnglishWords(prose);
    return actual < range.min || actual > range.max ? [{
      severity: "warning",
      code: actual < range.min ? "prose_too_short" : "prose_too_long",
      field: kind === "vocabulary" ? "sentence" : "passage",
      message: `Length is ${actual} words; ${range.min}–${range.max} is recommended. Saved anyway; follow the user's request.`,
      actual,
      recommendedMin: range.min,
      recommendedMax: range.max
    }] : [];
  });
}
var UNCATEGORIZED_FOLDER_ID = "__uncategorized__";
var text4 = z4.string().trim().min(1).max(200);
var actionSchema = z4.discriminatedUnion("type", [
  z4.strictObject({ type: z4.literal("create_folder"), name: text4, parentId: text4.optional() }),
  z4.strictObject({ type: z4.literal("update_folder"), folderId: text4, name: text4.optional(), parentId: text4.nullable().optional() }),
  z4.strictObject({ type: z4.literal("delete_folder"), folderId: text4 })
]);
var SET_SHARE_MAX_ARCHIVE_BYTES = 10 * 1024 * 1024;
var SET_SHARE_MAX_JSON_BYTES = 25 * 1024 * 1024;
var PRACTICE_QUESTION_TASKS = [
  "meaning",
  "reverse",
  ...QUESTION_KINDS
];
var PRACTICE_TASKS = [...PRACTICE_QUESTION_TASKS];
var DEFAULT_QUESTION_TASKS = [
  ...QUESTION_KINDS
];
var AI_PREFERENCES_STORAGE_KEY = "lexiro_ai_preferences";
var SYNC_JOURNAL_STORAGE_KEY = "lexiro_sync_journal";
var NAMESPACE_SCOPED_KEYS = [
  AI_PREFERENCES_STORAGE_KEY,
  SYNC_JOURNAL_STORAGE_KEY
];
var scopedKeys = new Set(NAMESPACE_SCOPED_KEYS);
var queue = Promise.resolve();
var record = z5.strictObject({
  type: z5.enum(["folder", "set", "membership", "word", "question"]),
  recordKey: z5.string().min(1),
  deleted: z5.boolean(),
  updatedAt: z5.iso.datetime({ offset: true, local: true }),
  payload: z5.record(z5.string(), z5.unknown()).nullable()
});
var practice = z5.object({
  updatedAt: z5.iso.datetime({ offset: true, local: true }),
  snapshot: z5.record(z5.string(), z5.unknown()).nullable()
});
var text5 = z6.string().trim().min(1).max(1e4);
var sense = z6.object({
  id: text5.optional(),
  pos: text5,
  meaningZh: text5,
  examples: z6.array(text5).max(20).default([]),
  supplementary: z6.boolean().optional(),
  description: z6.string().trim().max(2e3).optional()
});
var wordInput = z6.object({
  wordKey: text5.optional(),
  word: text5.max(200),
  starred: z6.boolean().optional(),
  senses: z6.array(sense).min(1).max(20)
});
var mutation = z6.discriminatedUnion("type", [
  z6.strictObject({ type: z6.literal("rename_set"), setName: text5.max(200) }),
  z6.strictObject({ type: z6.literal("move_set"), folderId: text5 }),
  z6.strictObject({
    type: z6.literal("put_words"),
    words: z6.array(wordInput).min(1).max(200)
  }),
  z6.strictObject({
    type: z6.literal("mark_words"),
    wordKeys: z6.array(text5).min(1).max(200),
    starred: z6.boolean()
  }),
  z6.strictObject({
    type: z6.literal("delete_words"),
    wordKeys: z6.array(text5).min(1).max(200)
  }),
  z6.strictObject({
    type: z6.literal("put_questions"),
    questions: z6.array(z6.unknown()).min(1).max(200),
    mode: z6.enum(["atomic", "partial"]).default("partial")
  }),
  z6.strictObject({
    type: z6.literal("delete_questions"),
    questionIds: z6.array(text5).min(1).max(100)
  }),
  z6.strictObject({
    type: z6.literal("generated_questions"),
    kind: z6.enum(["vocabulary", "cloze", "wordBank", "discourse", "reading"]),
    difficulty: z6.union([z6.literal(1), z6.literal(2), z6.literal(3)]),
    senseIds: z6.array(text5).min(1).optional(),
    output: z6.unknown(),
    mode: z6.enum(["atomic", "partial"]).default("partial")
  }),
  z6.strictObject({ type: z6.literal("delete_set") })
]);
var snapshotSchema = z6.strictObject({
  set: z6.strictObject({
    id: text5,
    setName: text5.max(200),
    folderId: text5,
    order: z6.number().finite().optional(),
    createdAt: z6.iso.datetime(),
    updatedAt: z6.iso.datetime()
  }),
  words: z6.array(
    z6.strictObject({
      wordKey: text5,
      word: text5.max(200),
      starred: z6.boolean().optional(),
      updatedAt: z6.iso.datetime(),
      senses: z6.array(
        z6.strictObject({
          id: text5,
          pos: text5,
          meaningZh: text5,
          examples: z6.array(text5),
          supplementary: z6.boolean(),
          description: text5.optional()
        })
      ).min(1)
    })
  ),
  memberships: z6.array(
    z6.strictObject({ wordKey: text5, senseIds: z6.array(text5).min(1) })
  ),
  questions: z6.array(z6.unknown())
});
function createAgentSet(setId, setName, folderId = UNCATEGORIZED_FOLDER_ID) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    set: {
      id: setId,
      setName: text5.max(200).parse(setName),
      folderId,
      createdAt: now,
      updatedAt: now
    },
    words: [],
    memberships: [],
    questions: []
  };
}
function selectedWords(snapshot, ids) {
  const wanted = new Set(ids);
  const words = snapshot.words.map((word) => ({
    ...word,
    senses: word.senses.filter((s3) => wanted.has(s3.id))
  })).filter((w) => w.senses.length);
  if (words.reduce((n3, w) => n3 + w.senses.length, 0) !== wanted.size)
    throw new Error("Source senses must belong to this set");
  return words;
}
function agentGenerationBrief(snapshot, kind, difficulty, senseIds) {
  const words = selectedWords(
    snapshot,
    senseIds ?? snapshot.words.flatMap((w) => w.senses.map((s3) => s3.id))
  );
  const sources = words.flatMap(
    (w) => w.senses.map((s3) => ({
      ref: s3.id,
      word: w.word,
      pos: s3.pos,
      meaningZh: s3.meaningZh,
      senseId: s3.id,
      ...s3.examples[0] ? { knownExample: s3.examples[0] } : {}
    }))
  );
  return {
    kind,
    difficulty,
    sources,
    instructions: `You write and submit the content yourself; the service never calls a model API. Follow the user's request for which words, how many items, length, difficulty, order and explanations. sources are what you may use: you need not use all of them, may write several items for one source, and need not write one item per source. Bind each item to its source with senseId (brief sources set ref = senseId, so either works); never bind by array position. With a single source, senseId may be omitted. Keep the answer in the prose and name the exact span to blank in answer; add usage only when that span occurs more than once. explanation, whyWrong and reading skill/evidence are optional. See outputSchema for the format; JSON key order does not matter. Ordinary multiple-choice items need three distractors; shared option banks have ten options for wordBank and five for discourse. Length outside the recommended range is only a warning; wrong sources, unlocatable answers and invalid options are errors. mode defaults to partial, which saves valid independent items and reports per-item errors; atomic saves nothing if any error occurs. Passage groups are saved or rejected as a whole. validate checks without writing. put_questions can add or edit complete stored questions without a brief. Difficulty, style and similarity are your judgment; follow the user on whether inflected or derived forms share items. Source entries are never removed.`,
    outputSchema: agentQuestionOutputSchema(kind)
  };
}
export {
  agentGenerationBrief,
  collectAgentGeneratedQuestions,
  createAgentSet
};
