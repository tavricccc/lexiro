import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { ArrowCounterClockwise, DotsThree, Trash } from "@phosphor-icons/react";
import { Button, ConfirmDialog, ErrorState, HeaderButton, LoadingList, Menu, type ActionStatus } from "design-kit";
import { errorMessage } from "@/data/api";
import { deleteRound, useRound } from "@/data/history";
import { saveRound } from "@/data/round-store";
import { TASK_LABELS } from "@/domain/labels";
import { newRound, recordSteps, result } from "@/domain/round";
import { MarksContext, RoundReview, ScoreCard, duration, useSetWords } from "@/features/practice/review";
import { Page } from "@/ui/page";
import { useLeave } from "@/ui/leave";
import { clock, dayLabel, roundTitle, useSetNames } from "./round-row";

/** One finished round, as it was answered: its score, what was missed and starred, and another go at the misses. */
export default function RoundPage() {
  const { roundId = "" } = useParams();
  const { record, loading, error, retry } = useRound(roundId);
  const names = useSetNames();
  const words = useSetWords(record?.setIds ?? []);
  const navigate = useNavigate();
  const leave = useLeave();
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState<ActionStatus>("idle");
  const { missed, waiting } = useMemo(() => result(record ?? { items: [], choices: [] }), [record]);
  // Starring here stars the word in its set; a word from outside the sets shows as it was marked.
  const marks = useMemo(() => ({ words, marked: record?.marked ?? [] }), [words, record?.marked]);
  const back = { href: "/app/progress/history", label: "回到練習紀錄" };

  if (!record) {
    return (
      <Page back={back} title="練習紀錄">
        {loading ? <LoadingList label="讀取這輪練習" rows={4} /> : <ErrorState message={errorMessage(error)} onRetry={retry} retryLabel="再試一次" title="讀取失敗" />}
      </Page>
    );
  }
  const again = () => {
    saveRound(newRound(missed, record.setIds));
    navigate("/app/practice/run");
  };
  const remove = async () => {
    setStatus("loading");
    try {
      await deleteRound(record.id);
      setStatus("success");
      setConfirm(false);
      leave.back(back.href);
    } catch (reason) {
      setStatus("idle");
      toast.error(errorMessage(reason));
    }
  };
  return (
    <Page
      actions={<Menu items={[{ key: "delete", icon: Trash, label: "刪除這輪紀錄", tone: "danger", onSelect: () => setConfirm(true) }]} title="這輪練習" trigger={<HeaderButton aria-label="更多動作"><DotsThree weight="bold" /></HeaderButton>} />}
      back={back}
      description={roundTitle(record, names)}
      documentTitle="練習紀錄"
      title={<>{dayLabel(record.endedAt)} <span className="font-latin">{clock(record.endedAt)}</span></>}
    >
      <MarksContext.Provider value={marks}>
        <div className="grid gap-3">
          <ScoreCard correct={record.correct} label={record.tasks.map((task) => TASK_LABELS[task]).join("、")} marked={record.marked.length} time={duration(record.startedAt, record.endedAt)} total={record.total} waiting={waiting}>
            {missed.length ? (
              <Button className="bg-canvas text-ink hover:bg-canvas/90" onClick={again} size="lg"><ArrowCounterClockwise weight="bold" />再練錯的 {missed.length} 題</Button>
            ) : null}
          </ScoreCard>
          <RoundReview choices={record.choices} items={record.items} marked={record.marked} partial={recordSteps(record) < record.total} />
        </div>
      </MarksContext.Provider>
      <ConfirmDialog confirmLabel="刪除" description="這輪的作答已算進進度，刪除紀錄不會改變進度。" onConfirm={() => void remove()} onOpenChange={setConfirm} open={confirm} status={status} title="刪除這輪紀錄？" tone="danger" />
    </Page>
  );
}
