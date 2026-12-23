import { useLayoutEffect, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { timing } from "./motion";

/** Let go past this share of the width, or faster than this, and the page turns. */
const COMMIT_SHARE = 0.3;
const COMMIT_VELOCITY = 500;
/** How much of a pull past the first or last page shows. */
const RUBBER = 0.25;

/**
 * Pages side by side inside one vertical scroll view, dragged left and right.
 * The page at `at` gives the content its height; its neighbours lie beside it.
 * A paging scroll view around a scroll view for each page would be simpler, but
 * the system gives the soft edge under the bar only to the outermost one.
 */
export function SwipePages({
  at,
  count,
  minHeight,
  onGrab,
  onTurn,
  topOf,
  keyOf,
  children,
}: {
  at: number;
  count: number;
  /** So a short page can be dragged by the empty space below it. */
  minHeight: number;
  /** A drag starts, before the neighbours come into view. */
  onGrab: () => void;
  onTurn: (to: number) => void;
  /** Where a neighbour starts, down from the top of the content. */
  topOf: (index: number) => number;
  keyOf: (index: number) => string;
  children: (index: number) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  /** The page in view, in fractions while they move. */
  const position = useSharedValue(at);
  const target = useSharedValue(at);
  const start = useSharedValue(at);

  useLayoutEffect(() => {
    // A swipe is already on its way there; a button is not.
    if (target.get() === at) return;
    target.set(at);
    position.set(withTiming(at, timing.move));
  }, [at, position, target]);

  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-12, 12])
    .onStart(() => {
      start.set(position.get());
      runOnJS(onGrab)();
    })
    .onUpdate((event) => {
      const to = start.get() - event.translationX / width;
      const end = count - 1;
      position.set(to < 0 ? to * RUBBER : to > end ? end + (to - end) * RUBBER : to);
    })
    .onEnd((event) => {
      const moved = -event.translationX / width;
      const speed = -event.velocityX;
      const thrown = Math.abs(speed) > COMMIT_VELOCITY && Math.sign(speed) === Math.sign(moved);
      const by = thrown || Math.abs(moved) > COMMIT_SHARE ? Math.sign(moved) : 0;
      const to = Math.min(count - 1, Math.max(0, target.get() + by));
      const turned = to !== target.get();
      target.set(to);
      position.set(withTiming(to, timing.move));
      if (turned) runOnJS(onTurn)(to);
    })
    .onFinalize((_event, success) => {
      // Taken over by the system mid-drag: back to where it was.
      if (!success) position.set(withTiming(target.get(), timing.move));
    });

  return (
    <GestureDetector gesture={pan}>
      <View style={{ minHeight }}>
        {[at - 1, at, at + 1]
          .filter((index) => index >= 0 && index < count)
          .map((index) => (
            <Page
              key={keyOf(index)}
              index={index}
              position={position}
              width={width}
              top={index === at ? null : topOf(index)}
            >
              {children(index)}
            </Page>
          ))}
      </View>
    </GestureDetector>
  );
}

function Page({
  index,
  position,
  width,
  top,
  children,
}: {
  index: number;
  position: SharedValue<number>;
  width: number;
  /** Null for the page in view, which lies in the flow. */
  top: number | null;
  children: ReactNode;
}) {
  const move = useAnimatedStyle(() => ({
    transform: [{ translateX: (index - position.get()) * width }],
  }));
  const aside = top !== null;
  return (
    <Animated.View
      style={[aside && styles.aside, aside && { top }, move]}
      pointerEvents={aside ? "none" : "auto"}
      accessibilityElementsHidden={aside}
      aria-hidden={aside}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  aside: { position: "absolute", left: 0, right: 0 },
});
