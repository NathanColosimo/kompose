import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { describeEventRecurrence } from "@kompose/state/event-recurrence-words";
import type { MeetingLink } from "@kompose/state/meeting";
import {
  formatAllDayWhen,
  formatEventWhen,
} from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { Lock, MapPin } from "lucide-react-native";
import { Linking, Pressable, ScrollView, View } from "react-native";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import { EventGuests } from "@/components/calendar/event-guests";
import {
  FormChip,
  FormItem,
  FormRow,
  FormSection,
} from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type { EventRepeat } from "@/hooks/use-event-editor";

/** When the event happens, in words: "Thu, Nov 12 · All day". */
function describeWhen(draft: EventDraft, timeZone: string): string {
  if (draft.allDay || !(draft.startTime && draft.endTime)) {
    return formatAllDayWhen(draft.startDate, draft.endDate);
  }
  return formatEventWhen(
    draft.startDate.toZonedDateTime({ plainTime: draft.startTime, timeZone }),
    draft.endDate.toZonedDateTime({ plainTime: draft.endTime, timeZone })
  );
}

/**
 * An event that can't be changed (locked, from Gmail, a birthday, or on a
 * calendar the user can only view), as details rather than disabled inputs:
 * what people open it for (the time, joining the call, the place on a map,
 * the notes to copy), then why it can't be edited.
 */
export function EventDetails({
  calendarColor,
  calendarName,
  draft,
  mapsUrl,
  meetingLink,
  reason,
  repeat,
}: {
  calendarColor: string | undefined;
  calendarName: string | undefined;
  draft: EventDraft;
  mapsUrl: string | null;
  meetingLink: MeetingLink | null;
  reason: string;
  repeat: EventRepeat;
}) {
  const router = useRouter();
  const timeZone = useAtomValue(timezoneAtom);
  const source = draft.mode === "edit" ? draft.sourceEvent : undefined;
  const repeats = describeEventRecurrence({
    eventType: source?.eventType,
    recurringEventId: source?.recurringEventId,
    rules: repeat.shown.rules,
    start: repeat.day,
    timeZone: repeat.timeZone,
  });
  const location = draft.location.trim();
  const description = draft.description.trim();

  return (
    <>
      <ScrollView contentContainerClassName="gap-5 px-4 pt-2 pb-10">
        <FormSection>
          <FormItem className="gap-1 px-4 py-3.5">
            <Text className="font-sans-medium text-[19px]" selectable>
              {draft.summary || "(No title)"}
            </Text>
            <Text className="text-muted-foreground text-base">
              {describeWhen(draft, timeZone)}
            </Text>
            {repeats ? (
              <Text className="text-muted-foreground text-base">{repeats}</Text>
            ) : null}
          </FormItem>
          {calendarName ? (
            <FormRow
              label="Calendar"
              trailing={
                <View className="flex-row items-center gap-1.5 pr-1">
                  <View
                    className="bg-muted-foreground size-2.5 rounded-full"
                    style={
                      calendarColor ? { backgroundColor: calendarColor } : null
                    }
                  />
                  <Text className="text-muted-foreground text-[15px]">
                    {calendarName}
                  </Text>
                </View>
              }
            />
          ) : null}
          {meetingLink ? (
            <FormRow
              label="Video call"
              trailing={
                <FormChip onPress={() => Linking.openURL(meetingLink.url)}>
                  {`Join ${meetingLink.label}`}
                </FormChip>
              }
            />
          ) : null}
          {location ? (
            <FormItem>
              <Pressable
                accessibilityHint={mapsUrl ? "Opens Maps" : undefined}
                accessibilityRole="link"
                className="min-h-[52px] flex-row items-center gap-3 px-4 py-2 active:opacity-60"
                disabled={!mapsUrl}
                onPress={() => {
                  if (mapsUrl) {
                    Linking.openURL(mapsUrl);
                  }
                }}
              >
                <Icon as={MapPin} className="text-muted-foreground" size={18} />
                <Text className="flex-1 text-base">{location}</Text>
              </Pressable>
            </FormItem>
          ) : null}
        </FormSection>

        {description ? (
          <FormSection title="Notes">
            <FormItem className="px-4 py-3.5">
              <Text className="text-base leading-6" selectable>
                {description}
              </Text>
            </FormItem>
          </FormSection>
        ) : null}

        <EventGuests event={source} />

        <View className="flex-row items-start gap-2 px-4">
          <Icon as={Lock} className="text-muted-foreground mt-0.5" size={14} />
          <Text className="text-muted-foreground flex-1 text-sm">{reason}</Text>
        </View>
      </ScrollView>
      <Stack.Screen options={{ title: "Event" }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Close"
          icon="xmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
    </>
  );
}
