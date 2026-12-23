import type { Prefs } from "@lexiro/contract";
import { toast } from "sonner";
import { ListGroup, ListRow, Segmented, Switch } from "design-kit";
import { errorMessage } from "@/data/api";
import { savePrefs } from "@/data/prefs";
import { usePrefs } from "@/data/queries";
import { useOnline } from "@/ui/offline-banner";
import { Loaded, Page } from "@/ui/page";

const SIZES = ["10", "20", "30", "50"] as const;

export default function PreferencesPage() {
  const prefs = usePrefs();
  const online = useOnline();
  const save = (change: Partial<Prefs>) => savePrefs(change).catch((error) => toast.error(errorMessage(error)));
  return (
    <Page back={{ href: "/app/me", label: "我" }} description={online ? "設定跟著帳號走，每台裝置都一樣。" : "離線時無法修改設定。"} title="偏好設定">
      <Loaded query={prefs}>
        {(value) => (
          <>
            <ListGroup title="外觀">
              <ListRow
                label="主題"
                trailing={<Segmented disabled={!online} label="主題" onChange={(theme) => void save({ theme })} options={[{ label: "系統", value: "system" }, { label: "淺色", value: "light" }, { label: "深色", value: "dark" }]} value={value.theme} />}
              />
            </ListGroup>
            <ListGroup title="練習">
              <ListRow
                label="每輪題數"
                trailing={<Segmented disabled={!online} label="每輪題數" onChange={(size) => void save({ practiceSize: Number(size) })} options={SIZES.map((size) => ({ label: size, value: size }))} value={SIZES.find((size) => Number(size) === value.practiceSize) ?? "20"} />}
              />
              <ListRow
                label="整篇文章的題目"
                trailing={<Segmented disabled={!online} label="整篇文章的題目什麼時候對答案" onChange={(passageCheck) => void save({ passageCheck })} options={[{ label: "寫完再對", value: "whole" }, { label: "一格一對", value: "each" }]} value={value.passageCheck} />}
              />
              <ListRow
                label="答對自動跳下一題"
                trailing={<Switch aria-label="答對自動跳下一題" checked={value.autoNext} disabled={!online} onCheckedChange={(autoNext) => void save({ autoNext })} />}
              />
            </ListGroup>
            <ListGroup title="單字集">
              <ListRow
                detail="關掉後可以先自己想意思"
                label="在列表顯示中文意思"
                trailing={<Switch aria-label="在列表顯示中文意思" checked={value.showMeanings} disabled={!online} onCheckedChange={(showMeanings) => void save({ showMeanings })} />}
              />
            </ListGroup>
          </>
        )}
      </Loaded>
    </Page>
  );
}
