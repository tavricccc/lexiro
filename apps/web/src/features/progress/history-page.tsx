import { useMemo } from "react";
import type { RoundSummary } from "@lexiro/contract";
import { AppLink, Button, EmptyState, ErrorState, ListGroup, LoadingList } from "design-kit";
import { errorMessage } from "@/data/api";
import { useRounds } from "@/data/history";
import { Page } from "@/ui/page";
import { dayLabel, RoundRow, useSetNames } from "./round-row";

/** Every finished round, newest first, by day: the way back to what was missed and starred. */
export default function HistoryPage() {
  const { rounds, loading, error, more, loadMore, loadingMore } = useRounds();
  const names = useSetNames();
  const days = useMemo(() => {
    const groups: { label: string; rounds: RoundSummary[] }[] = [];
    for (const round of rounds) {
      const label = dayLabel(round.endedAt);
      if (groups.at(-1)?.label === label) groups.at(-1)!.rounds.push(round);
      else groups.push({ label, rounds: [round] });
    }
    return groups;
  }, [rounds]);
  return (
    <Page back={{ href: "/app/progress", label: "回到進度" }} title="練習紀錄">
      {loading ? <LoadingList label="讀取練習紀錄" rows={4} />
        : error && !rounds.length ? <ErrorState message={errorMessage(error)} onRetry={() => void loadMore()} retryLabel="再試一次" title="讀取失敗" />
        : !rounds.length ? (
          <EmptyState action={<Button asChild variant="primary"><AppLink href="/app/practice">開始練習</AppLink></Button>} description="每練完一輪都會留在這裡，可以回頭看錯的題目和標星的字。" title="還沒有練習紀錄" />
        ) : (
          <div className="grid gap-5">
            {days.map((day) => (
              <ListGroup key={day.label} title={day.label}>
                {day.rounds.map((round) => <RoundRow key={round.id} names={names} round={round} />)}
              </ListGroup>
            ))}
            {more ? <Button className="justify-self-center" onClick={() => void loadMore()} status={loadingMore ? "loading" : "idle"} variant="ghost">載入更早的紀錄</Button> : null}
          </div>
        )}
    </Page>
  );
}
