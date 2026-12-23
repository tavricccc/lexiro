import type { UseQueryResult } from "@tanstack/react-query";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { OfflineBanner } from "@/components/offline-banner";
import { errorMessage } from "@/data/api";
import { colors, radius, space, type } from "@/lib/theme";
import { Button } from "./button";
import { ScrollMore, useScrollMore, useScrollMoreInset } from "./scroll-more";
import { uncover } from "./motion";
import { usePageReady } from "./use-page-ready";

export const CONTENT_MAX_WIDTH = 720;
export const SPLIT_MAX_WIDTH = 1120;

/** A page with a footer pads its content this much or more; the button sits above the footer. */
const FOOTER_PADDING = 100;
const FOOTER_HEIGHT = 72;

function usePageScrollMore(
  contentContainerStyle: ScrollViewProps["contentContainerStyle"],
  onScroll: ScrollViewProps["onScroll"],
) {
  const padding = Number(StyleSheet.flatten([styles.content, contentContainerStyle])?.paddingBottom) || 0;
  const footer = padding >= FOOTER_PADDING ? FOOTER_HEIGHT : 0;
  const { scrollProps, more, scrollToEnd, scrollToTop } = useScrollMore({
    underHeader: true,
    blank: padding - footer,
    onScroll: onScroll ?? undefined,
  });
  const bottom = useScrollMoreInset() + footer;
  return {
    scrollProps,
    scrollToTop,
    button: <ScrollMore visible={more} onPress={scrollToEnd} bottom={bottom} />,
  };
}

/** Fades a page in that fills after it was pushed. Render it over the page. */
export function PageCover() {
  return <Animated.View pointerEvents="none" style={[styles.cover, uncover]} />;
}

/** Standard scrolling screen under a native iOS header. */
export function Screen({
  children,
  showOffline = true,
  subject,
  ...props
}: ScrollViewProps & {
  children: ReactNode;
  showOffline?: boolean;
  /** What the page is about: another one starts at the top, in the same scroll view, which holds the edge effects. */
  subject?: string;
}) {
  const ready = usePageReady();
  const [instant] = useState(ready);
  const { scrollProps, scrollToTop, button } = usePageScrollMore(
    props.contentContainerStyle,
    props.onScroll,
  );
  const shown = useRef(subject);
  useLayoutEffect(() => {
    if (shown.current === subject) return;
    shown.current = subject;
    scrollToTop();
  }, [subject, scrollToTop]);
  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        style={styles.screen}
        {...props}
        {...scrollProps}
        contentContainerStyle={[styles.content, props.contentContainerStyle]}
      >
        {ready ? (
          <View style={styles.body}>
            <LayoutAnimationConfig skipEntering>
              {showOffline ? <OfflineBanner /> : null}
              {children}
            </LayoutAnimationConfig>
          </View>
        ) : null}
      </ScrollView>
      {ready && !instant ? <PageCover /> : null}
      {button}
    </>
  );
}

/** Form screen powered by react-native-keyboard-controller for 120fps native keyboard tracking. */
export function KeyboardScreen({
  children,
  showOffline = true,
  bottomOffset = 84,
  contentContainerStyle,
  ...props
}: ScrollViewProps & {
  children: ReactNode;
  /** A `formSheet` needs "layout": "insets" wraps the scroll view (see SheetHeader). */
  mode?: "insets" | "layout";
  showOffline?: boolean;
  bottomOffset?: number;
}) {
  const { scrollProps, button } = usePageScrollMore(contentContainerStyle, props.onScroll);
  return (
    <>
      <KeyboardAwareScrollView
        bottomOffset={bottomOffset}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        style={styles.screen}
        {...props}
        {...scrollProps}
        contentContainerStyle={[styles.content, contentContainerStyle]}
      >
        <View style={styles.body}>
          {showOffline ? <OfflineBanner /> : null}
          {children}
        </View>
      </KeyboardAwareScrollView>
      {button}
    </>
  );
}

/** White card on the quiet canvas. */
export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

/** Compact metric / stat tile. */
export function Tile({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.tile, style]}>{children}</View>;
}

export function Chip({
  label,
  tone = "default",
  latinFont = false,
}: {
  label: string;
  tone?: "default" | "accent" | "positive" | "danger" | "info" | "highlight";
  latinFont?: boolean;
}) {
  const bg =
    tone === "accent"
      ? colors.accentSoft
      : tone === "positive"
        ? colors.positiveSoft
        : tone === "danger"
          ? colors.dangerSoft
          : tone === "info"
            ? colors.infoSoft
            : tone === "highlight"
              ? colors.highlightSoft
              : colors.surfaceRaised;
  const textColor =
    tone === "accent"
      ? colors.accentInk
      : tone === "positive"
        ? colors.positiveInk
        : tone === "danger"
          ? colors.dangerInk
          : tone === "info"
            ? colors.info
            : tone === "highlight"
              ? colors.highlight
              : colors.inkMuted;

  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      <Text
        style={[
          styles.chipText,
          { color: textColor },
          latinFont && { fontFamily: "AlbertSans-600" },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

export function SectionTitle({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action}
    </View>
  );
}

export function EmptyState({
  title,
  description,
  icon = "books.vertical",
  action,
}: {
  title: string;
  description?: string;
  icon?: SymbolViewProps["name"];
  action?: ReactNode;
}) {
  return (
    <Panel style={styles.empty}>
      <View style={styles.emptyIconWrap}>
        <SymbolView name={icon} size={26} weight="medium" tintColor={colors.inkMuted} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {description ? <Text style={styles.emptyBody}>{description}</Text> : null}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </Panel>
  );
}

/** Handles pending / error / ready states for any TanStack Query screen. */
export function Loaded<T>({
  query,
  children,
}: {
  query: UseQueryResult<T, unknown>;
  children: (data: T) => ReactNode;
}) {
  // A query left waiting with no fetch running (one whose read was cancelled
  // underneath it) would spin forever; it starts again instead.
  const stuck = query.isEnabled && query.isPending && query.fetchStatus === "idle";
  const { refetch } = query;
  useEffect(() => {
    if (stuck) void refetch();
  }, [stuck, refetch]);

  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isPending) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="small" color={colors.inkMuted as string} />
      </View>
    );
  }
  return (
    <EmptyState
      icon="wifi.exclamationmark"
      title="讀取失敗"
      description={errorMessage(query.error)}
      action={
        <Button
          label="重試"
          icon="arrow.clockwise"
          variant="secondary"
          onPress={() => void query.refetch()}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: colors.canvas },
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    paddingHorizontal: space.gutter,
    paddingTop: 12,
    paddingBottom: 56,
  },
  body: {
    gap: 18,
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: "center",
  },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderCurve: "continuous",
    padding: 18,
    gap: 12,
  },
  tile: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderCurve: "continuous",
    padding: 16,
    gap: 4,
  },
  chip: {
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.chip,
    borderCurve: "continuous",
  },
  chipText: {
    fontSize: 12,
    fontWeight: "600",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  sectionTitle: {
    ...type.section,
    color: colors.inkMuted,
  },
  empty: {
    alignItems: "center",
    paddingVertical: 32,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    ...type.title,
    fontSize: 19,
    color: colors.ink,
    textAlign: "center",
  },
  emptyBody: {
    ...type.body,
    color: colors.inkMuted,
    textAlign: "center",
  },
  emptyAction: {
    marginTop: 10,
  },
  loadingWrap: {
    paddingVertical: 48,
    alignItems: "center",
    justifyContent: "center",
  },
});
