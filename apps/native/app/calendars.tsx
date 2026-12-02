import {
  normalizedGoogleColorsAtomFamily,
  pastelizeColor,
} from "@kompose/state/atoms/google-colors";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import {
  isCalendarVisible,
  toggleCalendarSelection,
  visibleCalendarsAtom,
} from "@kompose/state/atoms/visible-calendars";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue, useSetAtom } from "jotai";
import { Check } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { useEventSurface } from "@/components/calendar/calendar-blocks";
import { FormItem, FormSection } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useShortSheetScrollProps } from "@/lib/stack-options";

/** A row of a section that says something in place of its calendars. */
function NoteRow({ children }: { children: string }) {
  return (
    <FormItem className="min-h-[52px] justify-center px-4">
      <Text className="text-muted-foreground text-base">{children}</Text>
    </FormItem>
  );
}

/**
 * A calendar's dot, in the colour the grid draws the bar of its events in
 * (`useEventSurface`), so a row and its blocks read as the same calendar.
 */
function CalendarDot({ color }: { color: string | null | undefined }) {
  const { bar } = useEventSurface(pastelizeColor(color));
  return (
    <View className="size-3 rounded-full" style={{ backgroundColor: bar }} />
  );
}

/**
 * One Google account's calendars, each a row that shows or hides it. While
 * any account's list is loading the rows are dimmed and don't answer.
 */
function AccountCalendars({
  accountId,
  calendars,
  isLoading,
  onToggle,
  title,
}: {
  accountId: string;
  calendars: CalendarWithSource[];
  isLoading: boolean;
  onToggle: (calendarId: string) => void;
  title: string;
}) {
  const visible = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(accountId)
  )?.calendar;
  return (
    <FormSection title={title}>
      {calendars.length === 0 ? (
        <NoteRow>
          {isLoading ? "Loading calendars…" : "No calendars in this account."}
        </NoteRow>
      ) : null}
      {calendars.map(({ calendar }) => {
        const shown = isCalendarVisible(visible, accountId, calendar.id);
        const color =
          calendar.backgroundColor ??
          (calendar.colorId ? palette?.[calendar.colorId]?.background : null);
        return (
          <FormItem key={calendar.id}>
            <Pressable
              accessibilityLabel={calendar.summary ?? "Calendar"}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: shown, disabled: isLoading }}
              className={`min-h-[52px] flex-row items-center gap-3 px-4 py-2 active:opacity-60 ${isLoading ? "opacity-50" : ""}`}
              disabled={isLoading}
              onPress={() => onToggle(calendar.id)}
            >
              <CalendarDot color={color} />
              <Text className="flex-1 text-base" numberOfLines={1}>
                {calendar.summary ?? "Calendar"}
              </Text>
              {shown ? <Icon as={Check} size={18} /> : null}
            </Pressable>
          </FormItem>
        );
      })}
    </FormSection>
  );
}

/** What the sheet shows before any account is known, or when there is none. */
function AccountsNote({ isLoading }: { isLoading: boolean }) {
  if (isLoading) {
    return (
      <FormSection>
        <NoteRow>Loading calendars…</NoteRow>
      </FormSection>
    );
  }
  return (
    <Text className="text-muted-foreground px-4 pt-6 text-center text-base">
      Connect a Google calendar in Settings to see its calendars here.
    </Text>
  );
}

/**
 * Which calendars the Calendar tab shows, opened as `/calendars`. A change
 * applies at once and is saved on the phone.
 *
 * With nothing saved every calendar shows, and the first row tapped saves
 * every calendar but that one. So the rows wait until every account's list
 * has loaded: a list of the calendars loaded so far would hide the rest for
 * good.
 */
export default function CalendarsScreen() {
  const router = useRouter();
  const accounts = useAtomValue(googleAccountsDataAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const isLoading = useAtomValue(googleCalendarsLoadingAtom);
  const visible = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const setVisibleCalendars = useSetAtom(visibleCalendarsAtom);

  const everyCalendar = calendars.map((entry) => ({
    accountId: entry.accountId,
    calendarId: entry.calendar.id,
  }));
  const allShown = visible.length >= everyCalendar.length;

  return (
    <>
      <ScrollView
        contentContainerClassName="gap-5 px-4 pb-6"
        {...useShortSheetScrollProps()}
      >
        {accounts.length === 0 ? <AccountsNote isLoading={isLoading} /> : null}
        {accounts.map((account) => (
          <AccountCalendars
            accountId={account.accountId}
            calendars={calendars.filter(
              (entry) => entry.accountId === account.accountId
            )}
            isLoading={isLoading}
            key={account.accountId}
            onToggle={(calendarId) =>
              setVisibleCalendars((saved) =>
                toggleCalendarSelection(saved ?? everyCalendar, {
                  accountId: account.accountId,
                  calendarId,
                })
              )
            }
            title={account.email || account.name || "Google"}
          />
        ))}
      </ScrollView>
      <Stack.Screen options={{ title: "Calendars" }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Close"
          icon="xmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      {everyCalendar.length > 0 ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            // Nothing saved shows every calendar, also one added later.
            onPress={() => setVisibleCalendars(allShown ? [] : null)}
            style={{ fontFamily: "Sentient-Medium" }}
          >
            {allShown ? "Hide all" : "Show all"}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
    </>
  );
}
