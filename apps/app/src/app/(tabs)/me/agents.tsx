import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Alert, StyleSheet, Text, TextInput, View } from "react-native";

import { Button, IconButton } from "@/components/ui/button";
import { SyncRefreshControl } from "@/components/sync-refresh-control";
import { EmptyState, KeyboardScreen, Loaded, Panel } from "@/components/ui/layout";
import { ListGroup, ListRow } from "@/components/ui/list";
import { AGENT_EXAMPLES } from "@/core/domain/agent-examples";
import { api, errorMessage, workerUrl } from "@/data/api";
import { useOnline } from "@/data/network";
import { savePrefs } from "@/data/prefs";
import { keys, usePrefs } from "@/data/queries";
import { haptics } from "@/lib/haptics";
import { colors, latin, radius, type } from "@/lib/theme";
import { toast } from "@/platform/toast";

interface Connection {
  id: string;
  clientId: string;
  clientName: string;
  createdAt: number;
}

/** What the learner likes to be asked, which assistants read before they write questions. */
function PreferenceNote({ saved }: { saved: string }) {
  const online = useOnline();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const note = draft ?? saved;

  const save = () => {
    setBusy(true);
    savePrefs({ agentNote: note.trim() })
      .then(() => {
        setDraft(null);
        haptics.success();
        toast.success("已儲存");
      })
      .catch((reason) => {
        haptics.error();
        toast.error(errorMessage(reason));
      })
      .finally(() => setBusy(false));
  };

  return (
    <Panel>
      <Text style={styles.label}>出題偏好</Text>
      <Text style={styles.hint}>寫了之後，助理出題前就不用再問你。</Text>
      <TextInput
        accessibilityLabel="出題偏好"
        editable={online}
        maxLength={500}
        multiline
        onChangeText={setDraft}
        placeholder="每次 10 題，多一點文意選填和改錯，難度中等，解析寫短一點"
        placeholderTextColor={colors.inkFaint}
        style={styles.note}
        textAlignVertical="top"
        value={note}
      />
      {note.trim() !== saved ? (
        <Button label="儲存" busy={busy} disabled={!online} haptic="none" onPress={save} />
      ) : null}
    </Panel>
  );
}

export default function AgentsScreen() {
  const prefs = usePrefs();
  const connections = useQuery({
    queryKey: keys.connections,
    queryFn: () =>
      api<{ connections: Connection[] }>("/connections").then((result) => result.connections),
  });
  const endpoint = `${workerUrl}/mcp`;

  const copyEndpoint = () => {
    void Clipboard.setStringAsync(endpoint).then(() => {
      haptics.success();
      toast.success("已複製 MCP 網址");
    });
  };

  const copyExample = (prompt: string) => {
    void Clipboard.setStringAsync(prompt).then(() => {
      haptics.success();
      toast.success("已複製，貼給助理就好");
    });
  };

  const confirmRevoke = (connection: Connection) => {
    haptics.warning();
    Alert.alert(
      "中斷連線？",
      `「${connection.clientName}」將不能再存取你的單字集，需要時可以重新連線。`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "中斷連線",
          style: "destructive",
          onPress: () => {
            api(`/connections/${encodeURIComponent(connection.id)}`, { method: "DELETE" })
              .then(async () => {
                await connections.refetch();
                haptics.success();
                toast.success("已中斷連線");
              })
              .catch((reason) => {
                haptics.error();
                toast.error(errorMessage(reason));
              });
          },
        },
      ],
    );
  };

  return (
    <KeyboardScreen refreshControl={<SyncRefreshControl />}>
      <Text style={styles.desc}>
        讓 Claude 等 AI 助理讀取你的單字集並幫你出題。題目由助理產生，Lexiro 只負責儲存。
      </Text>

      <Panel>
        <Text style={styles.label}>MCP 伺服器網址</Text>
        <View style={styles.urlRow}>
          <Text style={styles.urlText} numberOfLines={1} selectable>
            {endpoint}
          </Text>
          <IconButton label="複製網址" icon="doc.on.doc" size={36} onPress={copyEndpoint} />
        </View>
        <Text style={styles.hint}>
          在助理的「新增連接器」貼上這個網址，依指示用你的 Lexiro 帳號登入並允許存取即可。
        </Text>
      </Panel>

      {prefs.data ? <PreferenceNote saved={prefs.data.agentNote} /> : null}

      <ListGroup
        title="可以這樣請助理"
        footer="連上之後直接用中文跟助理說。助理刪除東西前會先問你。"
      >
        {AGENT_EXAMPLES.map((example) => (
          <ListRow
            key={example.title}
            title={example.title}
            subtitle={example.prompt}
            onPress={() => copyExample(example.prompt)}
            accessory={
              <IconButton
                label={`複製「${example.title}」的說法`}
                icon="doc.on.doc"
                size={36}
                onPress={() => copyExample(example.prompt)}
              />
            }
          />
        ))}
      </ListGroup>

      <Loaded query={connections}>
        {(list) =>
          list.length ? (
            <ListGroup
              title="已連線"
              iconInset
              footer="中斷後，該助理就不能再讀寫你的單字集，需要時可以重新連線。"
            >
              {list.map((connection) => (
                <ListRow
                  key={connection.id}
                  icon="cpu"
                  title={connection.clientName}
                  subtitle={`連線於 ${new Date(
                    connection.createdAt * (connection.createdAt < 1e12 ? 1000 : 1),
                  ).toLocaleDateString("zh-TW")}`}
                  accessory={
                    <IconButton
                      label={`中斷 ${connection.clientName}`}
                      icon="link.badge.plus"
                      size={36}
                      destructive
                      onPress={() => confirmRevoke(connection)}
                    />
                  }
                />
              ))}
            </ListGroup>
          ) : (
            <EmptyState
              icon="cpu"
              title="還沒有連線的助理"
              description="連線後會列在這裡。"
            />
          )
        }
      </Loaded>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  desc: { ...type.hint, color: colors.inkMuted, paddingHorizontal: 4 },
  label: { fontSize: 15, fontWeight: "600", color: colors.ink },
  urlRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
  },
  urlText: { ...latin.medium, fontSize: 13, color: colors.ink, flex: 1 },
  hint: { ...type.hint, color: colors.inkMuted },
  note: {
    minHeight: 88,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    borderRadius: radius.tile,
    borderCurve: "continuous",
    backgroundColor: colors.surfaceRaised,
    fontSize: 16,
    lineHeight: 23,
    color: colors.ink,
  },
});
