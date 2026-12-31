import type { LinkMeta } from "@kompose/api/routers/task/contract";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import {
  getLinkDurationMinutes,
  getLinkTitle,
  getLinkWordCount,
  getProviderLabel,
  webAddress,
} from "@kompose/state/link-meta-utils";
import { resolvedLinkFields } from "@kompose/state/task-reading";
import { Image } from "expo-image";
import Link2 from "lucide-react-native/icons/link-horizontal";
import X from "lucide-react-native/icons/x";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";
import { FormItem, FormSection } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import type { TaskDraft } from "@/hooks/use-task-editor";
import { withTypedLink } from "@/hooks/use-task-editor";
import { openLink } from "@/lib/open-link";
import { spokenDuration } from "@/lib/time-format";

function LinkRow({ meta, onRemove }: { meta: LinkMeta; onRemove: () => void }) {
  const title = getLinkTitle(meta);
  const providerLabel = getProviderLabel(meta.provider);
  const durationMinutes = getLinkDurationMinutes(meta);
  const wordCount = getLinkWordCount(meta);
  const words =
    wordCount === null ? null : `${wordCount.toLocaleString()} words`;
  return (
    <FormItem className="min-h-[52px] flex-row items-center gap-3 py-2 pr-1 pl-4">
      <Pressable
        // Spoken as one link; "12m" would be read as meters.
        accessibilityLabel={[
          title,
          providerLabel,
          durationMinutes === null ? null : spokenDuration(durationMinutes),
          words,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityRole="link"
        className="min-w-0 flex-1 flex-row items-center gap-3 active:opacity-60"
        onPress={() => openLink(meta.url)}
      >
        {meta.thumbnailUrl ? (
          <Image
            source={{ uri: meta.thumbnailUrl }}
            style={{ borderRadius: 6, height: 36, width: 36 }}
          />
        ) : null}
        <View className="min-w-0 flex-1">
          <Text className="text-base" numberOfLines={1}>
            {title}
          </Text>
          <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
            {[
              providerLabel,
              durationMinutes === null ? null : `${durationMinutes}m`,
              words,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityLabel={`Remove link ${title}`}
        accessibilityRole="button"
        className="size-11 items-center justify-center active:opacity-50"
        onPress={onRemove}
      >
        <Icon as={X} className="text-muted-foreground" size={16} />
      </Pressable>
    </FormItem>
  );
}

export function TaskLinkRows({
  links,
  onType,
  typed,
  updateDraft,
}: {
  links: LinkMeta[];
  onType: (text: string) => void;
  typed: string;
  updateDraft: (updater: (previous: TaskDraft) => TaskDraft) => void;
}) {
  const { parseLink } = useTaskMutations();
  const placeholderColor = useColor("textMuted");
  const textColor = useColor("text");

  function addLink(text: string) {
    const url = webAddress(text);
    if (!url) {
      return;
    }
    onType("");
    if (links.some((link) => link.url === url)) {
      return;
    }
    const isFirstLink = links.length === 0;
    updateDraft((current) => withTypedLink(current, text));
    // mutate()'s onSuccess fires only for the latest call, so a second link
    // would leave the first a placeholder. A failed parse keeps it too.
    parseLink
      .mutateAsync(url)
      .then((meta) => {
        updateDraft((current) => ({
          ...current,
          ...resolvedLinkFields({
            isFirstLink,
            links: current.links,
            meta,
            title: current.title,
            url,
          }),
        }));
      })
      .catch(() => undefined);
  }

  return (
    <FormSection>
      {links.map((meta) => (
        <LinkRow
          key={meta.url}
          meta={meta}
          onRemove={() =>
            updateDraft((current) => ({
              ...current,
              links: current.links.filter((link) => link.url !== meta.url),
            }))
          }
        />
      ))}
      <FormItem className="min-h-[52px] flex-row items-center gap-3 px-4">
        {parseLink.isPending ? (
          <ActivityIndicator size="small" />
        ) : (
          <Icon as={Link2} className="text-muted-foreground" size={18} />
        )}
        <TextInput
          accessibilityLabel="Add link"
          autoCapitalize="none"
          autoCorrect={false}
          className="flex-1 py-3 font-sans text-base"
          keyboardType="url"
          onChangeText={onType}
          onEndEditing={(event) => addLink(event.nativeEvent.text)}
          placeholder="Add a link"
          placeholderTextColor={placeholderColor}
          returnKeyType="done"
          style={{ color: textColor }}
          value={typed}
        />
      </FormItem>
    </FormSection>
  );
}
