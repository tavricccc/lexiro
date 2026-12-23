/**
 * Dev-only fake account and Worker, for looking at screens without Firebase.
 * On when `NEXT_PUBLIC_MOCK=true` in a dev build; never in production.
 */
import { defaultPrefs } from "@lexiro/contract";
import type { LibraryIndex, Prefs, Question, SetContent, SetSummary, Word } from "@lexiro/contract";
import type { Learning, RoundRecord } from "@lexiro/contract";

export const mockEnabled = import.meta.env.DEV && import.meta.env.NEXT_PUBLIC_MOCK === "true";

export const mockAccount = { uid: "mock", name: "Tavric", email: "demo@lexiro.local", photo: null };

const now = new Date().toISOString();
const dayOffset = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const RAW: Record<string, { name: string; hue: SetSummary["hue"]; icon: SetSummary["icon"]; folderId: string | null; words: [string, string, string, string][] }> = {
  gsat: {
    name: "學測核心 7000・Level 5", hue: "sky", icon: "graduation-cap", folderId: "f-exam",
    words: [
      ["abundant", "adj.", "豐富的", "The region has abundant natural resources."],
      ["accelerate", "v.", "加速", "The company plans to accelerate production."],
      ["ambiguous", "adj.", "模稜兩可的", "His answer was deliberately ambiguous."],
      ["anticipate", "v.", "預期", "We anticipate a large crowd tonight."],
      ["arbitrary", "adj.", "任意的", "The rules seemed arbitrary to the students."],
      ["coherent", "adj.", "連貫的", "She gave a clear and coherent explanation."],
      ["compensate", "v.", "補償", "Nothing can compensate for the loss."],
      ["consensus", "n.", "共識", "The committee reached a consensus."],
      ["deteriorate", "v.", "惡化", "His health began to deteriorate."],
      ["elaborate", "adj.", "精心的", "They made elaborate plans for the trip."],
      ["inevitable", "adj.", "不可避免的", "Change is inevitable."],
      ["meticulous", "adj.", "一絲不苟的", "He is meticulous about his work."],
    ],
  },
  toeic: {
    name: "多益商務字彙", hue: "amber", icon: "briefcase", folderId: "f-exam",
    words: [
      ["invoice", "n.", "發票", "Please send the invoice by Friday."],
      ["negotiate", "v.", "協商", "We need to negotiate a better price."],
      ["quarterly", "adj.", "每季的", "The quarterly report is due next week."],
      ["reimburse", "v.", "核銷；償還", "The company will reimburse travel costs."],
      ["tentative", "adj.", "暫定的", "We have a tentative agreement."],
      ["warehouse", "n.", "倉庫", "The goods are stored in a warehouse."],
    ],
  },
  travel: {
    name: "旅行會話", hue: "mint", icon: "airplane-tilt", folderId: null,
    words: [
      ["itinerary", "n.", "行程", "Here is the itinerary for our trip."],
      ["layover", "n.", "轉機停留", "We had a three-hour layover in Tokyo."],
      ["souvenir", "n.", "紀念品", "I bought a souvenir for my sister."],
      ["customs", "n.", "海關", "We went through customs quickly."],
    ],
  },
  news: {
    name: "外電新聞選字", hue: "violet", icon: "newspaper", folderId: null,
    words: [
      ["sanction", "n.", "制裁", "The country faces new sanctions."],
      ["ceasefire", "n.", "停火", "Both sides agreed to a ceasefire."],
      ["inflation", "n.", "通貨膨脹", "Inflation rose to 3 percent."],
    ],
  },
};

/** One question of every other kind, so each answering screen can be looked at. */
function passages(setId: string, words: Word[]): Question[] {
  const sense = (index: number) => words[index % words.length]!.senses[0]!.id;
  const base = (id: string) => ({ id: `${setId}-${id}`, setId, difficulty: 2 as const, createdAt: now, updatedAt: now, explanation: undefined });
  const blanks = (answers: number[]) => answers.map((answer, index) => ({ id: `i${index}`, blank: index + 1, prompt: undefined, answer, senseId: sense(index), explanation: "看空格前後的搭配：這裡需要能接受詞的動詞，語意也要和下一句相承。" }));
  return [
    {
      ...base("bank"), kind: "wordBank", title: "The Quiet Return of the Night Train",
      passage: "For decades, night trains were seen as a relic of the past. Cheap flights had __1__ travelers away, and one railway after another decided to __2__ its sleeper services. Now the trend is being __3__. Concerned about the carbon __4__ of flying, a growing number of passengers are willing to spend a night on the rails.\n\nThe comeback has not been __5__. New carriages are expensive to build, and crossing borders means dealing with different signals and power systems. Still, several governments have __6__ funds to support the routes, arguing that the benefits go far __7__ ticket sales. Hotels near stations are full again, and small towns that had been __8__ for years are finding themselves back on the map.\n\nPassengers, for their part, praise the simple __9__ of falling asleep in one city and waking up in another. As one traveler put it, the journey itself has become __10__ of the holiday.",
      bank: ["lured", "abandon", "reversed", "footprint", "effortless", "set aside", "beyond", "overlooked", "pleasure", "part"],
      items: blanks([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    },
    {
      ...base("cloze"), kind: "cloze", title: undefined,
      passage: "Honey is one of the few foods that never seem to spoil. Jars found in ancient tombs were still __1__ after three thousand years. The secret lies in its chemistry. Honey contains very little water, __2__ makes it hard for bacteria to survive. It is also naturally acidic. __3__, bees add an enzyme that slowly releases a mild disinfectant. As long as the jar is kept tightly __4__, honey will last almost forever. If it turns cloudy, simply warm it, and it will be as good __5__ new.",
      items: [["edible", "visible", "flexible", "portable"], ["which", "that", "what", "it"], ["In addition", "In contrast", "For instance", "On average"], ["sealed", "sealing", "to seal", "seals"], ["as", "than", "like", "with"]].map((options, index) => ({ ...blanks([0, 0, 0, 0, 0])[index]!, options, whyWrong: { [options[1]!]: "意思或文法接不上前後文。" } })),
    },
    {
      ...base("discourse"), kind: "discourse", title: "Why We Yawn",
      passage: "Almost everyone yawns, yet scientists still argue about why. __1__ That idea was tested in the 1980s, and it turned out to be wrong. Breathing pure oxygen did not make people yawn any less.\n\nA newer theory looks at the temperature of the brain. __2__ A deep yawn draws in cool air and increases blood flow, which works a little like a radiator. __3__ People asked to hold a cold pack to their forehead yawned far less than others.\n\nThen there is the puzzle of contagious yawning. __4__ It may be a sign of empathy, since we are more likely to catch a yawn from family than from strangers.",
      bank: ["For a long time, it was believed that yawning brought more oxygen to the blood.", "Like a computer, the brain works best when it does not overheat.", "Experiments seem to support this explanation.", "Merely reading about yawning can make you do it.", "Some animals, however, have never been seen to sleep."],
      items: blanks([0, 1, 2, 3]),
    },
    {
      ...base("reading"), kind: "reading", title: "The Library of Things",
      passage: "In a converted garage in east London, neighbors queue not for books but for drills, tents and carpet cleaners. This is a “library of things,” where members borrow items they need only once or twice a year.\n\nThe idea grew out of a simple observation: the average household drill is used for less than fifteen minutes in its lifetime. Buying one, the founders argue, is a waste of money, space and material. Borrowing costs a few pounds a day, and volunteers show beginners how to use each tool safely.\n\nSince it opened, the project has expanded to more than a dozen neighborhoods. Its organizers say the greatest benefit is not environmental at all. People who once passed each other in silence now stop to compare the shelves they have built.",
      items: [
        ["What is the passage mainly about?", "A place where people share seldom-used items.", "A shop that repairs broken tools.", "A new way of designing libraries.", "A garage that sells camping gear."],
        ["Why does the author mention the drill?", "To show how little some things are used.", "To explain how tools are made.", "To warn about unsafe equipment.", "To compare two kinds of machines."],
        ["According to the organizers, what is the greatest benefit?", "Neighbors get to know one another.", "Members save a lot of money.", "Less material is thrown away.", "Volunteers learn new skills."],
        ["What can be inferred about the project?", "It has been well received.", "It will close soon.", "It is run by the government.", "It lends mostly books."],
      ].map(([prompt, ...options], index) => ({ id: `i${index}`, prompt, options, answer: 0, senseId: sense(index), explanation: "從第二段的例子可以直接判斷。", blank: undefined })),
    },
    {
      ...base("mixed"), kind: "mixed", label: undefined, title: "City Bees", instructions: undefined,
      passage: "Beekeeping has moved to the rooftops. In Paris alone, more than a thousand hives sit above offices, hotels and even the opera house. Surprisingly, city bees often do better than their country cousins. Parks and balconies offer a wide variety of flowers from spring to autumn, while farmland may bloom for only a few weeks. Cities also use fewer pesticides. Critics, however, warn that too many hives can leave wild bees hungry.",
      items: [
        { id: "m1", mode: "input", prompt: "City bees enjoy a greater _____ of flowers than bees on farmland. (請填入文中的一個字)", accepted: ["variety"], senseId: sense(0), explanation: "對應第四句 a wide variety of flowers。" },
        { id: "m2", mode: "multiple", prompt: "Which of the following are given as reasons why city bees do well? (多選)", options: ["Flowers bloom over a longer period.", "Fewer pesticides are used.", "Winters are warmer.", "There are no wild bees.", "Hives are larger."], answers: [0, 1], senseId: sense(1), explanation: "文中只提到花期長、種類多和農藥少。" },
        { id: "m3", mode: "write", prompt: "What do critics worry about? (簡答)", reference: ["Wild bees may go hungry."], senseId: sense(2), explanation: "最後一句。", minWords: undefined, rubric: undefined },
      ],
    },
    {
      ...base("translation"), kind: "translation", label: undefined, title: undefined, instructions: undefined, passage: undefined,
      items: [
        { id: "t1", mode: "write", prompt: "這項計畫的成功不可避免地引起了大眾的注意。", reference: ["The success of this project has inevitably attracted public attention."], rubric: ["The success of… 當主詞，動詞用單數", "inevitably 放在助動詞後"], senseId: sense(10), explanation: undefined, minWords: undefined },
        { id: "t2", mode: "write", prompt: "只要我們達成共識，問題就能很快解決。", reference: ["As long as we reach a consensus, the problem can be solved soon."], rubric: ["reach a consensus", "被動語態 can be solved"], senseId: sense(7), explanation: undefined, minWords: undefined },
      ],
    },
    {
      ...base("writing"), kind: "writing", label: undefined, title: undefined, instructions: undefined, passage: undefined,
      items: [{ id: "w1", mode: "write", prompt: "提示：你最近改變了一個生活習慣。第一段說明這個習慣和改變的原因，第二段說明改變之後的影響。文長至少 120 個單詞。", minWords: 120, reference: ["Last month, I decided to stop using my phone in bed…"], rubric: ["兩段各自回應提示", "轉折和因果連接詞", "時態前後一致"], senseId: sense(3), explanation: undefined }],
    },
    {
      ...base("sort"), kind: "custom", label: "褒貶分類", title: undefined, instructions: "把單字拖到對的框裡。", passage: undefined,
      items: [
        { id: "s1", mode: "sort", prompt: "這些形容詞是稱讚還是批評？", groups: ["稱讚", "批評"], entries: [{ text: "meticulous", group: 0 }, { text: "arbitrary", group: 1 }, { text: "coherent", group: 0 }, { text: "careless", group: 1 }, { text: "generous", group: 0 }], senseId: sense(11), explanation: undefined },
        { id: "s2", mode: "spot", prompt: "哪裡寫錯了？", segments: ["She suggested", "that he", "goes", "to the doctor", "at once."], answer: 2, fix: "go", senseId: sense(4), explanation: "suggest 表建議時，that 子句用原形動詞。" },
      ],
    },
  ];
}

const contents: Record<string, SetContent> = {};
for (const [setId, raw] of Object.entries(RAW)) {
  const words: Word[] = raw.words.map(([word, pos, meaning, example], i) => ({
    id: `${setId}-w${i}`, setId, word, starred: i % 4 === 1, updatedAt: now,
    senses: [{ id: `${setId}-s${i}`, pos, meaning, examples: [{ en: example }], supplementary: false } as Word["senses"][number]],
    relations: [],
  }));
  const questions: Question[] = words.slice(0, 4).map((w, i) => ({
    id: `${setId}-q${i}`, setId, kind: "vocabulary", difficulty: ((i % 3) + 1) as 1 | 2 | 3,
    prompt: w.senses[0]!.examples[0]!.en.replace(new RegExp(w.word, "i"), "_____"),
    options: [w.word, ...words.filter((o) => o.id !== w.id).slice(0, 3).map((o) => o.word)],
    answer: 0, senseId: w.senses[0]!.id, explanation: undefined, createdAt: now, updatedAt: now,
  }));
  if (setId === "gsat") questions.push(...passages(setId, words));
  contents[setId] = {
    set: { id: setId, name: raw.name, folderId: raw.folderId, hue: raw.hue, icon: raw.icon, order: null, createdAt: now, updatedAt: now, wordCount: words.length, questionCount: questions.length },
    words: words.sort((a, b) => a.word.localeCompare(b.word)),
    questions,
  };
}

const library: LibraryIndex = {
  revision: 1,
  folders: [{ id: "f-exam", name: "考試", parentId: null, order: 0, updatedAt: now }],
  sets: Object.values(contents).map((c) => c.set),
};

const learning: Learning = { goal: 20, days: {}, senses: {}, tasks: {} };
const daily = [18, 22, 0, 25, 14, 30, 21, 9, 26, 20, 17, 0, 23, 12];
daily.forEach((answered, n) => {
  if (answered) learning.days[dayOffset(n)] = { answered, correct: Math.round(answered * 0.78) };
});
let k = 0;
for (const c of Object.values(contents)) {
  for (const w of c.words) {
    const answered = 2 + (k % 6);
    learning.senses[w.senses[0]!.id] = { wordId: w.id, answered, correct: Math.max(0, answered - (k % 3)), level: (k % 4) as 0 | 1 | 2 | 3, lastDay: dayOffset(k % 5) };
    k++;
  }
}
learning.tasks = { meaning: { answered: 120, correct: 101 }, reverse: { answered: 64, correct: 47 }, vocabulary: { answered: 48, correct: 35 }, cloze: { answered: 20, correct: 13 } };

let prefs: Prefs = { ...defaultPrefs() };

/** Rounds kept this session, newest first. */
const rounds: RoundRecord[] = [];

const MOCK_CODE = "ABCD2345";
let shared = false;

/** Answers what the Worker would; writes are accepted and mostly ignored. */
export async function mockApi(path: string, init: { method?: string; json?: unknown }): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  const method = init.method ?? "GET";
  const set = path.match(/^\/sets\/([^/]+)$/);
  if (method === "GET") {
    if (path === "/library") return library;
    if (path === "/learning") return learning;
    if (path === "/prefs") return prefs;
    if (path === "/revision") return { revision: library.revision, progress: 0 };
    if (path.startsWith("/rounds?")) return { rounds: rounds.map(({ items: _items, choices: _choices, ...summary }) => summary), next: null };
    const round = path.match(/^\/rounds\/([^/]+)$/);
    if (round) {
      const found = rounds.find((entry) => entry.id === decodeURIComponent(round[1]!));
      if (!found) throw new Error("找不到這輪練習，可能已被刪除。");
      return found;
    }
    if (path === "/starred") return { words: Object.values(contents).flatMap((content) => content.words.filter((word) => word.starred)) };
    if (path === "/admin/status") return { admin: false };
    if (set && contents[decodeURIComponent(set[1]!)]) return contents[decodeURIComponent(set[1]!)];
    if (path.endsWith("/share")) return { id: shared ? MOCK_CODE : null };
    if (path === `/shared/${MOCK_CODE}`) return { ...contents.toeic, set: { ...contents.toeic!.set, id: "someone-else" } };
    if (path.startsWith("/shared/")) throw new Error("找不到這個分享，代碼可能打錯，或對方已停止分享。");
  }
  if (path.endsWith("/share")) {
    shared = method === "POST";
    return { id: MOCK_CODE };
  }
  if (path.startsWith("/shared/")) return contents.toeic!.set;
  if (path === "/rounds" && method === "POST") {
    const record = init.json as RoundRecord;
    if (!rounds.some((entry) => entry.id === record.id)) rounds.unshift(record);
    return { saved: true };
  }
  if (path.startsWith("/rounds/") && method === "DELETE") {
    const at = rounds.findIndex((entry) => entry.id === decodeURIComponent(path.slice(8)));
    if (at >= 0) rounds.splice(at, 1);
    return { deleted: true };
  }
  if (path === "/prefs" && method === "PUT") return (prefs = { ...prefs, ...(init.json as Partial<Prefs>) });
  if (path.endsWith("/questions") && method === "POST") return { saved: [], failed: [], warnings: [] };
  if (path.endsWith("/words") && method === "POST") return { words: [], removedQuestionIds: [] };
  return {};
}
