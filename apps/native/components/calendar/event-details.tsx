import { eventTitle } from "@kompose/google-cal/event-title";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import Lock from "lucide-react-native/icons/lock";
import MapPin from "lucide-react-native/icons/map-pin";
import type { ReactElement } from "react";
import { Pressable, View } from "react-native";
import type { EditEventDraft } from "@/components/calendar/calendar-editor-types";
import { EventGuests, EventReply } from "@/components/calendar/event-guests";
import { describeWhen } from "@/components/calendar/event-times";
import {
  FormHeading,
  FormItem,
  FormRow,
  FormScroll,
  FormSection,
  LeaveButton,
} from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { openLink } from "@/lib/open-link";

export function EventDetails({
  calendarColor,
  calendarName,
  draft,
  joinChip,
  mapsUrl,
  ownCalendar,
  reason,
  repeats,
}: {
  calendarColor: string | undefined;
  calendarName: string | undefined;
  draft: EditEventDraft;
  joinChip: ReactElement | null;
  mapsUrl: string | null;
  ownCalendar: boolean;
  reason: string;
  repeats: string | null;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const location = draft.location.trim();
  const description = draft.description.trim();

  return (
    <>
      <FormScroll
        heading={(titleLayout) => (
          <FormHeading
            lines={[
              describeWhen(draft, timeZone),
              ...(repeats ? [repeats] : []),
            ]}
            onTitleLayout={titleLayout}
            title={eventTitle(draft)}
          />
        )}
        rightButtons={0}
        title={eventTitle(draft)}
      >
        <FormSection>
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
          {joinChip ? <FormRow label="Video call" trailing={joinChip} /> : null}
          {mapsUrl ? (
            <FormItem>
              <Pressable
                accessibilityHint="Opens Maps"
                accessibilityRole="link"
                className="min-h-[52px] flex-row items-center gap-3 px-4 py-2 active:opacity-60"
                onPress={() => openLink(mapsUrl)}
              >
                <Icon as={MapPin} className="text-muted-foreground" size={18} />
                <Text className="flex-1 text-base">{location}</Text>
              </Pressable>
            </FormItem>
          ) : null}
        </FormSection>

        <EventReply event={draft.sourceEvent} ownCalendar={ownCalendar} />

        {description ? (
          <FormSection title="Notes">
            <FormItem className="px-4 py-3.5">
              <Text className="text-base leading-6" selectable>
                {description}
              </Text>
            </FormItem>
          </FormSection>
        ) : null}

        <EventGuests event={draft.sourceEvent} ownCalendar={ownCalendar} />

        <View className="flex-row items-start gap-2 px-4">
          <Icon as={Lock} className="text-muted-foreground mt-0.5" size={14} />
          <Text className="text-muted-foreground flex-1 text-sm">{reason}</Text>
        </View>
      </FormScroll>
      <Stack.Screen options={{ title: "Event" }} />
      <LeaveButton />
    </>
  );
}
