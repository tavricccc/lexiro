import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View, type ColorValue } from "react-native";
import Animated from "react-native-reanimated";

import { glide, pop, popOut } from "@/components/ui/motion";
import { PressableScale } from "@/components/ui/pressable-scale";
import { fade, Tone } from "@/components/ui/tone";
import { countEnglishWords } from "@/core/contract";
import {
  isCustomStep,
  isRight,
  isWritten,
  type Choice,
  type CustomStep,
} from "@/core/domain/custom";
import type { Step } from "@/core/domain/practice";
import { haptics } from "@/lib/haptics";
import { colors, hasLatin, latin, radius } from "@/lib/theme";
import { Draggable, DragLayer, useDropZone } from "./drag";

/**
 * The answer area of one step. The answer lives in the round: `value` is what
 * it holds, `onChange` changes it, and nothing here checks it.
 */
export interface AnswerProps {
  step: Step | CustomStep;
  value: Choice | null | undefined;
  revealed: boolean;
  onChange: (choice: Choice | null) => void;
  /** Opens the keyboard when typing is the only thing asked. */
  autoFocus?: boolean;
  /** The keyboard's return key on a typed answer. */
  onSubmit?: () => void;
}
type Mode<M extends CustomStep["mode"]> = Extract<CustomStep, { mode: M }>;
type Props<M extends CustomStep["mode"]> = Omit<AnswerProps, "step"> & { step: Mode<M> };

export function Answer({ step, ...rest }: AnswerProps) {
  const { value, revealed, onChange } = rest;
  if (!isCustomStep(step) || step.mode === "single") {
    return (
      <Options
        options={step.options}
        answers={[step.answer]}
        picked={typeof value === "number" ? [value] : []}
        revealed={revealed}
        onPick={onChange}
      />
    );
  }
  switch (step.mode) {
    case "multiple": {
      const picked = Array.isArray(value) ? value : [];
      const toggle = (index: number) => {
        const next = picked.includes(index)
          ? picked.filter((other) => other !== index)
          : [...picked, index].sort((a, b) => a - b);
        onChange(next.length ? next : null);
      };
      return (
        <Options
          multiple
          options={step.options}
          answers={step.answers}
          picked={picked}
          revealed={revealed}
          onPick={toggle}
        />
      );
    }
    case "input":
      return <Typed step={step} {...rest} />;
    case "order":
      return <Order step={step} {...rest} />;
    case "match":
      return <Match step={step} {...rest} />;
    case "spot":
      return <Spot step={step} {...rest} />;
    case "sort":
      return <Sort step={step} {...rest} />;
    case "write":
      return <Write step={step} {...rest} />;
  }
}

/** The states a bordered tile fades between. */
function Tones({
  selected = false,
  right = false,
  wrong = false,
  round = radius.tile,
}: {
  selected?: boolean;
  right?: boolean;
  wrong?: boolean;
  round?: number;
}) {
  const shape = { borderRadius: round, borderWidth: 1.5 };
  return (
    <>
      <Tone on={selected} outset={1.5} style={[shape, styles.selected]} />
      <Tone on={right} outset={1.5} style={[shape, styles.right]} />
      <Tone on={wrong} outset={1.5} style={[shape, styles.wrong]} />
    </>
  );
}

function Mark({ name, tint }: { name: "checkmark" | "xmark"; tint: ColorValue }) {
  return (
    <Animated.View entering={pop}>
      <SymbolView name={name} size={13} weight="bold" tintColor={tint} />
    </Animated.View>
  );
}

/** A list of options, one or several of them right. */
function Options({
  options,
  answers,
  picked,
  revealed,
  multiple = false,
  onPick,
}: {
  options: string[];
  answers: number[];
  picked: number[];
  revealed: boolean;
  multiple?: boolean;
  onPick: (index: number) => void;
}) {
  const short = options.length === 4 && options.every((option) => option.length <= 14);
  return (
    <View
      accessibilityLabel={multiple ? "選項，可複選" : "選項"}
      style={[styles.list, short && styles.pairs]}
    >
      {options.map((option, index) => {
        const chosen = picked.includes(index);
        const right = revealed && answers.includes(index);
        const wrong = revealed && chosen && !right;
        return (
          <Animated.View
            key={index}
            style={[short && styles.half, fade, { opacity: revealed && !right && !wrong ? 0.6 : 1 }]}
          >
            <PressableScale
              scaleTo={0.98}
              accessibilityRole={multiple ? "checkbox" : "radio"}
              accessibilityState={{ checked: chosen, disabled: revealed }}
              disabled={revealed}
              onPress={() => {
                haptics.select();
                onPick(index);
              }}
              style={styles.tile}
            >
              <Tones selected={!revealed && chosen} right={right} wrong={wrong} />
              <View style={styles.letterBox}>
                {right ? (
                  <Mark key="right" name="checkmark" tint={colors.positiveInk} />
                ) : wrong ? (
                  <Mark key="wrong" name="xmark" tint={colors.dangerInk} />
                ) : multiple && chosen ? (
                  <Mark key="on" name="checkmark" tint={colors.accentInk} />
                ) : (
                  <Text style={[styles.letter, chosen && styles.letterOn]}>
                    {String.fromCharCode(65 + index)}
                  </Text>
                )}
              </View>
              <Text style={[styles.tileText, hasLatin(option) && latin.medium]}>{option}</Text>
            </PressableScale>
          </Animated.View>
        );
      })}
    </View>
  );
}

function Typed({ step, value, revealed, onChange, autoFocus, onSubmit }: Props<"input">) {
  const right = revealed && isRight(step, value);
  return (
    <View style={styles.field}>
      <Tones right={right} wrong={revealed && !right} />
      <TextInput
        accessibilityLabel="你的答案"
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        autoFocus={autoFocus && !revealed}
        editable={!revealed}
        onChangeText={(text) => onChange(text || null)}
        onSubmitEditing={onSubmit}
        returnKeyType="done"
        spellCheck={false}
        style={[styles.input, revealed && (right ? styles.textRight : styles.textWrong)]}
        value={typeof value === "string" ? value : ""}
      />
    </View>
  );
}

/** A piece that is picked, placed or sorted. */
function Chip({
  text,
  selected = false,
  right = false,
  wrong = false,
  disabled,
  onPress,
}: {
  text: string;
  selected?: boolean;
  right?: boolean;
  wrong?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      scaleTo={0.94}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      style={styles.chip}
    >
      <Tones selected={selected} right={right} wrong={wrong} round={radius.chip} />
      <Text
        style={[
          styles.chipText,
          hasLatin(text) && latin.semibold,
          right && styles.textRight,
          wrong && styles.textWrong,
        ]}
      >
        {text}
      </Text>
    </PressableScale>
  );
}

function Order({ step, value, revealed, onChange }: Props<"order">) {
  const line = Array.isArray(value) ? value : [];
  const left = step.pieces.map((_, index) => index).filter((index) => !line.includes(index));
  const place = (next: number[]) => onChange(next.length ? next : null);
  return (
    <View style={styles.wrap}>
      <Animated.View accessibilityLabel="你排的順序" layout={glide} style={styles.tray}>
        {line.map((index, at) => (
          <Animated.View key={index} layout={glide} entering={pop} exiting={popOut}>
            <Chip
              text={step.pieces[index]}
              selected={!revealed}
              right={revealed && step.order[at] === index}
              wrong={revealed && step.order[at] !== index}
              disabled={revealed}
              onPress={() => place(line.filter((other) => other !== index))}
            />
          </Animated.View>
        ))}
      </Animated.View>
      {revealed || !left.length ? null : (
        <Animated.View accessibilityLabel="還沒排的片段" layout={glide} style={styles.chips}>
          {left.map((index) => (
            <Animated.View key={index} layout={glide} entering={pop} exiting={popOut}>
              <Chip
                text={step.pieces[index]}
                disabled={false}
                onPress={() => place([...line, index])}
              />
            </Animated.View>
          ))}
        </Animated.View>
      )}
    </View>
  );
}

/** Gives `at` what was picked and takes it from whoever had it; all open again is no answer. */
const assign = (current: number[], at: number, picked: number, unique: boolean) => {
  const next = current.map((value, index) =>
    index === at ? picked : unique && picked !== -1 && value === picked ? -1 : value,
  );
  return next.every((value) => value === -1) ? null : next;
};
const filled = (value: Choice | null | undefined, length: number) =>
  Array.isArray(value) && value.length === length ? value : Array.from({ length }, () => -1);

function Match({ step, value, revealed, onChange }: Props<"match">) {
  const pairs = filled(value, step.left.length);
  const [active, setActive] = useState(() => Math.max(0, pairs.indexOf(-1)));
  const pick = (right: number) => {
    haptics.select();
    const next = assign(pairs, active, right, true);
    onChange(next);
    const open = (next ?? []).findIndex((entry) => entry === -1);
    if (open !== -1) setActive(open);
  };
  return (
    <View style={styles.columns}>
      <View style={styles.column}>
        {step.left.map((text, index) => {
          const right = revealed && pairs[index] === step.match[index];
          const picked = !revealed && active === index;
          return (
            <PressableScale
              key={index}
              scaleTo={0.97}
              accessibilityRole="button"
              accessibilityState={{ selected: picked, disabled: revealed }}
              disabled={revealed}
              onPress={() => {
                haptics.select();
                setActive(index);
              }}
              style={styles.cell}
            >
              <Tones selected={picked} right={right} wrong={revealed && !right} />
              <Text style={styles.letter}>{index + 1}</Text>
              <Text style={[styles.cellText, hasLatin(text) && latin.semibold]}>{text}</Text>
            </PressableScale>
          );
        })}
      </View>
      <View style={styles.column}>
        {step.right.map((text, index) => {
          const owner = pairs.indexOf(index);
          const truth = step.match.indexOf(index);
          return (
            <PressableScale
              key={index}
              scaleTo={0.97}
              accessibilityRole="button"
              accessibilityState={{ disabled: revealed }}
              accessibilityLabel={
                revealed
                  ? `${text}，正確是第 ${truth + 1} 項`
                  : owner === -1
                    ? text
                    : `${text}，配給第 ${owner + 1} 項`
              }
              disabled={revealed}
              onPress={() => pick(index)}
              style={styles.cell}
            >
              <Tone
                on={owner !== -1 && !revealed}
                outset={1.5}
                style={[styles.cellTone, styles.taken]}
              />
              <Text style={[styles.cellText, hasLatin(text) && latin.semibold]}>{text}</Text>
              {revealed ? (
                <Text style={[styles.letter, styles.textRight]}>{truth + 1}</Text>
              ) : owner !== -1 ? (
                <Animated.View key={owner} entering={pop} exiting={popOut} style={styles.owner}>
                  <Text style={styles.ownerText}>{owner + 1}</Text>
                </Animated.View>
              ) : null}
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

function Spot({ step, value, revealed, onChange }: Props<"spot">) {
  return (
    <View accessibilityLabel="點出有錯的地方" style={styles.chips}>
      {step.segments.map((segment, index) => {
        const right = revealed && index === step.answer;
        return (
          <Chip
            key={index}
            text={segment}
            selected={!revealed && value === index}
            right={right}
            wrong={revealed && value === index && !right}
            disabled={revealed}
            onPress={() => onChange(index)}
          />
        );
      })}
    </View>
  );
}

function SortGroup({
  index,
  name,
  disabled,
  onPress,
  children,
}: {
  index: number;
  name: string;
  disabled: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const { ref, over } = useDropZone(`group-${index}`, { disabled });
  return (
    <View ref={ref} collapsable={false} style={styles.group}>
      <Animated.View pointerEvents="none" style={[styles.groupOver, over]} />
      <PressableScale
        scaleTo={0.98}
        accessibilityRole="button"
        accessibilityLabel={`放進${name}`}
        disabled={disabled}
        onPress={() => {
          haptics.select();
          onPress();
        }}
        style={styles.groupHead}
      >
        <Text style={styles.groupName}>{name}</Text>
      </PressableScale>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

/** Entries dragged into their groups, or picked and then sent to one by its name. */
function Sort({ step, value, revealed, onChange }: Props<"sort">) {
  const places = filled(value, step.entries.length);
  const [active, setActive] = useState(() => Math.max(0, places.indexOf(-1)));
  const put = (entry: number, group: number) => {
    const next = assign(places, entry, group, false);
    onChange(next);
    const open = (next ?? places.map(() => -1)).findIndex((place) => place === -1);
    if (open !== -1) setActive(open);
  };
  // Once checked, every entry stands in the group it belongs to; its colour says whether it was put there.
  const shown = revealed ? step.sort : places;
  const entries = (group: number) =>
    step.entries.flatMap((text, index) =>
      shown[index] === group
        ? [
            <Draggable key={index} data={index} label={text} disabled={revealed}>
              <Chip
                text={text}
                selected={!revealed && active === index}
                right={revealed && places[index] === group}
                wrong={revealed && places[index] !== group}
                disabled={revealed}
                onPress={() => setActive(index)}
              />
            </Draggable>,
          ]
        : [],
    );
  const waiting = entries(-1);
  return (
    <DragLayer<number>
      onDrop={(entry, zone) => put(entry, Number(zone.slice("group-".length)))}
      style={styles.wrap}
    >
      {waiting.length ? <View style={styles.chips}>{waiting}</View> : null}
      {step.groups.map((name, index) => (
        <SortGroup
          key={index}
          index={index}
          name={name}
          disabled={revealed}
          onPress={() => put(active, index)}
        >
          {entries(index)}
        </SortGroup>
      ))}
    </DragLayer>
  );
}

function Write({ step, value, revealed, onChange, autoFocus }: Props<"write">) {
  const text = isWritten(value) ? value.text : "";
  const words = countEnglishWords(text);
  const long = (step.minWords ?? 0) > 40;
  return (
    <View style={styles.write}>
      <View style={styles.field}>
        <TextInput
          accessibilityLabel="你的答案"
          autoCorrect={false}
          autoFocus={autoFocus && !revealed}
          editable={!revealed}
          maxLength={6000}
          multiline
          onChangeText={(next) => onChange(next ? { text: next, score: null } : null)}
          scrollEnabled={!revealed}
          spellCheck={false}
          // A set height while writing: the field then follows the caret by itself.
          style={[styles.area, revealed ? null : { height: long ? 240 : 112 }]}
          textAlignVertical="top"
          value={text}
        />
      </View>
      {step.minWords ? (
        <Text style={[styles.count, words >= step.minWords && styles.textRight]}>
          {words} / {step.minWords} 字
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  list: { gap: 7 },
  pairs: { flexDirection: "row", flexWrap: "wrap" },
  half: { width: "48%", flexGrow: 1 },
  tile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  selected: { borderColor: colors.contrast, backgroundColor: colors.accentSoft },
  right: { borderColor: colors.positive, backgroundColor: colors.positiveSoft },
  wrong: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  letterBox: { width: 18, alignItems: "center" },
  letter: { ...latin.semibold, fontSize: 13, color: colors.inkMuted },
  letterOn: { color: colors.accentInk },
  tileText: { flex: 1, fontSize: 16, lineHeight: 21, color: colors.ink },
  field: {
    borderRadius: radius.tile,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  input: {
    ...latin.semibold,
    minHeight: 51,
    paddingHorizontal: 16,
    fontSize: 18,
    color: colors.ink,
  },
  write: { gap: 6 },
  area: {
    ...latin.medium,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 17,
    lineHeight: 25,
    color: colors.ink,
  },
  count: {
    ...latin.medium,
    alignSelf: "flex-end",
    fontSize: 13,
    color: colors.inkMuted,
    fontVariant: ["tabular-nums"],
  },
  tray: {
    minHeight: 64,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.line,
    padding: 10,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.chip,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chipText: { fontSize: 16, lineHeight: 21, color: colors.ink },
  textRight: { color: colors.positiveInk },
  textWrong: { color: colors.dangerInk },
  columns: { flexDirection: "row", gap: 8 },
  column: { flex: 1, gap: 8 },
  cell: {
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  cellTone: { borderRadius: radius.tile, borderWidth: 1.5 },
  taken: { borderColor: colors.contrast, backgroundColor: colors.surfaceRaised },
  cellText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.ink },
  owner: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.contrast,
    alignItems: "center",
    justifyContent: "center",
  },
  ownerText: { ...latin.bold, fontSize: 12, color: colors.onContrast },
  group: {
    minHeight: 92,
    gap: 6,
    padding: 10,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.line,
  },
  groupOver: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    backgroundColor: colors.accentSoft,
  },
  groupHead: { minHeight: 32, justifyContent: "center", paddingHorizontal: 4 },
  groupName: { fontSize: 14, fontWeight: "600", color: colors.ink },
});
