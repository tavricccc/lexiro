import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  scrollTo,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";

import { swapIn, swapOut, timing } from "@/components/ui/motion";
import { haptics } from "@/lib/haptics";
import { colors, latin, radius } from "@/lib/theme";

/**
 * Dragging an answer to where it belongs. What is dragged follows the finger
 * in a layer over everything, so no scroll view cuts it off; the places it can
 * be dropped on are measured when it is picked up.
 */

/** Where something was dropped: the id a `DropZone` was given. */
export type ZoneId = string;

interface Rect {
  id: ZoneId;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Moves with the scroll view the layer was given. */
  scrolls: boolean;
}

interface Zone {
  view: ViewInstance;
  scrolls: boolean;
}

interface Layer {
  zones: Map<ZoneId, Zone>;
  /** The draggable picked up, and the zone under it. */
  lifted: SharedValue<string>;
  hover: SharedValue<ZoneId>;
  begin: (key: string, label: string) => void;
  move: SharedValue<{ x: number; y: number }>;
  end: (data: unknown, zone: ZoneId) => void;
}
const LayerContext = createContext<Layer | null>(null);

/** A finger covers what it touches, so both the chip and the point it drops at sit above it. */
const CHIP_ABOVE = 46;
const POINT_ABOVE = 14;
/** A drop this close to a place still counts. */
const SLACK = 8;
/**
 * Held this close to the edge of the text, it scrolls, by this much a frame.
 * A drag from below crosses that edge, so it only counts after staying a moment.
 */
const EDGE = 48;
const EDGE_SPEED = 7;
const EDGE_WAIT_MS = 300;

/** Letting go of a drag can still press what it started on; such a press is not a tap. */
let droppedAt = 0;
export const justDropped = () => Date.now() - droppedAt < 100;

/** The scroll view the places lie in, so a drag can scroll it and miss what is scrolled away. */
export interface Scroller {
  view: AnimatedRef<Animated.ScrollView>;
  /** Where it stands now, and how far it goes. */
  position: () => { offset: number; end: number };
}

export function DragLayer<T>({
  onDrop,
  scroller,
  style,
  children,
}: {
  onDrop: (data: T, zone: ZoneId) => void;
  scroller?: Scroller;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const root = useRef<ViewInstance>(null);
  const [zones] = useState(() => new Map<ZoneId, Zone>());
  const [label, setLabel] = useState<string | null>(null);
  const lifted = useSharedValue("");
  const hover = useSharedValue<ZoneId>("");
  const move = useSharedValue({ x: 0, y: 0 });
  const rects = useSharedValue<Rect[]>([]);
  const origin = useSharedValue({ x: 0, y: 0 });
  /** The scroll view's frame and place; `from` is where it stood when the zones were measured. */
  const frame = useSharedValue<{ top: number; bottom: number } | null>(null);
  const scroll = useSharedValue({ at: 0, from: 0, end: 0 });
  /** When the finger came to the edge it is at. */
  const edgeSince = useSharedValue<number | null>(null);

  const begin = useCallback(
    (key: string, text: string) => {
      haptics.confirm();
      setLabel(text);
      rects.set([]);
      frame.set(null);
      root.current?.measureInWindow((x, y) => origin.set({ x, y }));
      if (scroller) {
        const { offset, end } = scroller.position();
        scroll.set({ at: offset, from: offset, end });
        (scroller.view.current as unknown as ViewInstance | null)?.measureInWindow((_x, y, _w, height) =>
          frame.set({ top: y, bottom: y + height }),
        );
      }
      for (const [id, zone] of zones) {
        zone.view.measureInWindow((x, y, width, height) => {
          if (!width || !height) return;
          rects.modify((list) => {
            "worklet";
            list.push({ id, x, y, width, height, scrolls: zone.scrolls });
            return list;
          });
        });
      }
    },
    [zones, rects, frame, origin, scroll, scroller],
  );

  const end = useCallback(
    (data: unknown, zone: ZoneId) => {
      setLabel(null);
      droppedAt = Date.now();
      if (zone) onDrop(data as T, zone);
    },
    [onDrop],
  );

  const scrollRef = scroller?.view;
  const following = useFrameCallback(({ timestamp }) => {
    if (!lifted.value) return;
    const x = move.value.x;
    const y = move.value.y - POINT_ABOVE;
    const area = frame.value;
    if (area && scrollRef) {
      const { at, from, end: most } = scroll.value;
      const inside = y > area.top - EDGE && y < area.bottom;
      const by = !inside ? 0 : y < area.top + EDGE ? -EDGE_SPEED : y > area.bottom - EDGE ? EDGE_SPEED : 0;
      if (!by) edgeSince.set(null);
      else if (edgeSince.value === null) edgeSince.set(timestamp);
      const next = Math.min(most, Math.max(0, at + by));
      const waited = edgeSince.value !== null && timestamp - edgeSince.value > EDGE_WAIT_MS;
      if (waited && next !== at) {
        scroll.set({ at: next, from, end: most });
        scrollTo(scrollRef, 0, next, false);
      }
    }
    const shift = scroll.value.at - scroll.value.from;
    let found = "";
    let nearest = Infinity;
    for (const rect of rects.value) {
      const top = rect.scrolls ? rect.y - shift : rect.y;
      if (rect.scrolls && area && (y < area.top || y > area.bottom)) continue;
      if (x < rect.x - SLACK || x > rect.x + rect.width + SLACK) continue;
      if (y < top - SLACK || y > top + rect.height + SLACK) continue;
      const distance = Math.abs(y - top - rect.height / 2) + Math.abs(x - rect.x - rect.width / 2) / 4;
      if (distance < nearest) {
        nearest = distance;
        found = rect.id;
      }
    }
    if (found !== hover.value) {
      hover.set(found);
      if (found) runOnJS(haptics.select)();
    }
  }, false);
  const dragging = label !== null;
  useEffect(() => {
    following.setActive(dragging);
  }, [following, dragging]);

  const chip = useAnimatedStyle(() => ({
    transform: [
      { translateX: move.value.x - origin.value.x },
      { translateY: move.value.y - origin.value.y - CHIP_ABOVE },
    ],
  }));

  const layer = useMemo<Layer>(
    () => ({ zones, lifted, hover, begin, move, end }),
    [zones, lifted, hover, begin, move, end],
  );
  return (
    <LayerContext.Provider value={layer}>
      <View ref={root} collapsable={false} style={style}>
        {children}
        {label === null ? null : (
          <Animated.View pointerEvents="none" style={[styles.anchor, chip]}>
            <Animated.View entering={swapIn} exiting={swapOut} style={styles.chip}>
              <Text numberOfLines={1} style={styles.chipText}>
                {label}
              </Text>
            </Animated.View>
          </Animated.View>
        )}
      </View>
    </LayerContext.Provider>
  );
}

/**
 * A place answers can be dropped on. Give its ref to the view, and lay the
 * style over it: it shows while something is held above.
 */
export function useDropZone(id: ZoneId, { disabled = false, scrolls = false } = {}) {
  const layer = useContext(LayerContext);
  const zones = layer?.zones;
  const hover = layer?.hover;
  const ref = useCallback(
    (view: ViewInstance | null) => {
      if (view && !disabled) zones?.set(id, { view, scrolls });
      else zones?.delete(id);
    },
    [zones, id, scrolls, disabled],
  );
  const over = useAnimatedStyle(() => ({
    opacity: withTiming(hover?.value === id && !disabled ? 1 : 0, timing.press),
  }), [hover, id, disabled]);
  return { ref, over };
}

/**
 * Something that can be picked up. `hold` waits for a short press first, for
 * what lies in a view that scrolls. Without a layer around it, it only stands there.
 */
export function Draggable({
  data,
  label,
  hold = false,
  disabled = false,
  style,
  children,
}: {
  data: unknown;
  label: string;
  hold?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const layer = useContext(LayerContext);
  const key = useId();
  const lifted = layer?.lifted;
  const dim = useAnimatedStyle(
    () => ({ opacity: withTiming(lifted?.value === key ? 0.35 : 1, timing.press) }),
    [lifted, key],
  );
  const gesture = useMemo(() => {
    const pan = Gesture.Pan().maxPointers(1).enabled(!disabled && layer !== null);
    if (!layer) return pan;
    const { begin, move, end, hover } = layer;
    const held = layer.lifted;
    const finish = (zone: ZoneId) => end(data, zone);
    if (hold) pan.activateAfterLongPress(220);
    else pan.minDistance(6);
    return pan
      .onStart((event) => {
        move.set({ x: event.absoluteX, y: event.absoluteY });
        hover.set("");
        held.set(key);
        runOnJS(begin)(key, label);
      })
      .onUpdate((event) => {
        move.set({ x: event.absoluteX, y: event.absoluteY });
      })
      .onFinalize((_event, success) => {
        if (held.value !== key) return;
        held.set("");
        runOnJS(finish)(success ? hover.value : "");
        hover.set("");
      });
  }, [layer, data, label, hold, disabled, key]);
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View collapsable={false} style={[style, dim]}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  // Nothing wide: the chip hangs centred on this point.
  anchor: { position: "absolute", left: -150, top: -20, width: 300, alignItems: "center" },
  chip: {
    maxWidth: 260,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.chip + 2,
    borderCurve: "continuous",
    backgroundColor: colors.ink,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  chipText: { ...latin.semibold, fontSize: 17, color: colors.canvas },
});
