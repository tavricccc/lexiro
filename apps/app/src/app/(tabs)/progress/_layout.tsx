import { Stack } from "expo-router";

import { largeTitleOptions } from "@/components/stack-options";

// A round opened from outside the history still has progress to go back to.
export const unstable_settings = { initialRouteName: "index" };

export default function ProgressLayout() {
  return (
    <Stack screenOptions={largeTitleOptions}>
      <Stack.Screen name="index" options={{ title: "進度" }} />
      <Stack.Screen name="history" options={{ title: "練習紀錄" }} />
      <Stack.Screen name="round/[roundId]" options={{ title: "練習紀錄" }} />
    </Stack>
  );
}
