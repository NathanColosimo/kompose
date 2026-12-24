import type { LinkMeta } from "@kompose/api/routers/task/contract";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import {
  dedupeLinks,
  getLinkDurationMinutes,
  getLinkWordCount,
  getProviderLabel,
  URL_REGEX,
} from "@kompose/state/link-meta-utils";
import { Image } from "expo-image";
import { Link2, X } from "lucide-react-native";
import React from "react";
import type { TextInputInstance } from "react-native";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { FormItem, FormSection } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { useKeptCaret, useKeptState } from "@/hooks/use-kept-state";
import type { TaskDraft } from "@/hooks/use-task-editor";
import { spokenDuration } from "@/lib/time-format";

/**
 * An http(s) address the URL parser accepts too: the pattern alone lets
 * through "https://host:abc", whose hostname the title fallback reads.
 */
function isWebUrl(text: string): boolean {
  if (!URL_REGEX.test(text)) {
    return false;
  }
  try {
    return new URL(text).hostname.length > 0;
  } catch {
    return false;
  }
}

function LinkRow({ meta, onRemove }: { meta: LinkMeta; onRemove: () => void }) {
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
          meta.title ?? "Untitled",
          providerLabel,
          durationMinutes === null ? null : spokenDuration(durationMinutes),
          words,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityRole="link"
        className="min-w-0 flex-1 flex-row items-center gap-3 active:opacity-60"
        onPress={() => Linking.openURL(meta.url)}
      >
        {meta.thumbnailUrl ? (
          <Image
            source={{ uri: meta.thumbnailUrl }}
            style={{ borderRadius: 6, height: 36, width: 36 }}
          />
        ) : null}
        <View className="min-w-0 flex-1">
          <Text className="text-base" numberOfLines={1}>
            {meta.title ?? "Untitled"}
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
        accessibilityLabel={`Remove link ${meta.title ?? meta.url}`}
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
  updateDraft,
}: {
  links: LinkMeta[];
  updateDraft: (updater: (previous: TaskDraft) => TaskDraft) => void;
}) {
  const { parseLink } = useTaskMutations();
  const [input, setInput] = useKeptState("link", "");
  const field = React.useRef<TextInputInstance>(null);
  const caret = useKeptCaret("link", field, { onBlur: () => addLink(input) });
  const placeholderColor = useColor("textMuted");
  const textColor = useColor("text");

  function addLink(raw: string) {
    const url = raw.trim();
    if (!isWebUrl(url)) {
      return;
    }
    setInput("");
    if (links.some((link) => link.url === url)) {
      return;
    }
    const isFirstLink = links.length === 0;
    // A placeholder goes in at once, so the link survives a quick save.
    updateDraft((current) => ({
      ...current,
      links: dedupeLinks([
        ...current.links,
        { fetchedAt: new Date().toISOString(), provider: "unknown", url },
      ]),
    }));
    // mutate()'s onSuccess fires only for the latest call, so a second link
    // would leave the first a placeholder. A failed parse keeps it too.
    parseLink
      .mutateAsync(url)
      .then((meta) => {
        updateDraft((current) => {
          const next = {
            ...current,
            links: dedupeLinks(
              current.links.map((link) => (link.url === url ? meta : link))
            ),
          };
          if (isFirstLink) {
            if (meta.title && !current.title.trim()) {
              next.title = meta.title;
            }
            const duration = getLinkDurationMinutes(meta);
            if (duration !== null) {
              next.durationMinutes = duration;
            }
          }
          return next;
        });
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
          autoFocus={caret.props.autoFocus}
          className="flex-1 py-3 font-sans text-base"
          keyboardType="url"
          onBlur={caret.props.onBlur}
          onChangeText={setInput}
          onFocus={caret.props.onFocus}
          onSelectionChange={caret.props.onSelectionChange}
          onSubmitEditing={() => addLink(input)}
          placeholder="Add a link"
          placeholderTextColor={placeholderColor}
          ref={field}
          returnKeyType="done"
          style={{ color: textColor }}
          value={input}
        />
      </FormItem>
    </FormSection>
  );
}
