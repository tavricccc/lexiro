import type { Word } from "@/core/contract";

/** The words that match a search, in the spelling or in a meaning. */
export function searchWords(words: Word[], query: string): Word[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return words;
  return words.filter(
    (word) =>
      word.word.toLocaleLowerCase().includes(needle) ||
      word.senses.some((sense) => sense.meaning.includes(needle)) ||
      (word.relations ?? []).some(
        (rel) => rel.word.toLocaleLowerCase().includes(needle) || rel.meaning.includes(needle),
      ),
  );
}

export const starredOnTop = (words: Word[]): Word[] => [
  ...words.filter((word) => word.starred),
  ...words.filter((word) => !word.starred),
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One English word with its regular endings: study → studies, make → making, stop → stopped. */
function forms(word: string): string {
  const all = `${escape(word)}(?:'s|s|es|d|ed|r|er|ing|ly)?`;
  if (!/^[a-z]{3,}$/i.test(word)) return all;
  const stem = escape(word.slice(0, -1));
  const last = word.slice(-1);
  if (/e/i.test(last)) return `(?:${all}|${stem}(?:ing|y))`;
  if (/y/i.test(last)) return `(?:${all}|${stem}(?:ies|ied|ier|iest|ily))`;
  if (/[^aeiouwx]/i.test(last)) return `(?:${all}|${escape(word)}${last}(?:ed|er|ing))`;
  return all;
}

/** A sentence cut where it uses `word`: the odd pieces are the word. */
export function splitAtWord(sentence: string, word: string): string[] {
  const parts = word.trim().split(/\s+/).map(forms).join("\\s+");
  return sentence.split(new RegExp(`(?<![A-Za-z'’-])(${parts})(?![A-Za-z'’-])`, "gi"));
}
