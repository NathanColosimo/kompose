import { timezoneAtom } from "@kompose/state/atoms/current-date";
import {
  normalizedGoogleColorsAtomFamily,
  pastelizeColor,
} from "@kompose/state/atoms/google-colors";
import { describeEventRecurrence } from "@kompose/state/event-recurrence-words";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import { useLocationSearch } from "@kompose/state/hooks/use-location-search";
import { getMapsSearchUrl } from "@kompose/state/locations";
import {
  buildGoogleMeetConferenceData,
  extractMeetingLink,
} from "@kompose/state/meeting";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { ArrowUpRight, MapPin } from "lucide-react-native";
import React from "react";
import { Keyboard, Linking, Pressable, View } from "react-native";
import { Temporal } from "temporal-polyfill";
import type {
  CreateEventDraft,
  EditEventDraft,
  EventDraft,
} from "@/components/calendar/calendar-editor-types";
import { EventDetails } from "@/components/calendar/event-details";
import { EventGuests, EventReply } from "@/components/calendar/event-guests";
import { EventRepeatRows } from "@/components/calendar/event-repeat-rows";
import type { EventTimePicker } from "@/components/calendar/event-time-rows";
import { EventTimeRows } from "@/components/calendar/event-time-rows";
import {
  animateFormLayout,
  DiscardChangesBack,
  FormChip,
  FormChoice,
  FormChoiceGrid,
  FormItem,
  FormMenu,
  FormNotes,
  FormRow,
  FormScroll,
  FormSection,
  FormTextArea,
  FormTitleReading,
} from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type { EventEdits, EventTitleReading } from "@/hooks/use-event-editor";
import { useEventEditor } from "@/hooks/use-event-editor";
import { useMagicTask } from "@/hooks/use-magic-task";
import { cn } from "@/lib/utils";

/** The one picker open inside the form, if any. */
type OpenPicker = EventTimePicker | "color" | "count" | "until";

/** A calendar's value in the Calendar menu. */
function calendarKey(calendar: { accountId: string; calendarId: string }) {
  return `${calendar.accountId}::${calendar.calendarId}`;
}

/**
 * The Location field and, while it has focus, the places that match what's
 * typed, each a row that fills the field in. Empty, it reads "Add location"
 * beside a pin, as the task page's empty rows do: a grey "Location" with
 * no icon read as a section's heading.
 */
function EventLocationRows({
  location,
  mapsUrl,
  onChange,
}: {
  location: string;
  mapsUrl: string | null;
  onChange: (location: string) => void;
}) {
  const [isFocused, setIsFocused] = React.useState(false);
  const places = useLocationSearch(location).data ?? [];
  const shownPlaces = isFocused && location.trim().length >= 2 ? places : [];

  return (
    <>
      <FormItem className="flex-row items-center gap-3 pr-1 pl-4">
        <Icon as={MapPin} className="text-muted-foreground" size={18} />
        {/* It wraps, as the title does: a whole address is in sight. */}
        <View className="flex-1 py-3.5">
          <FormTextArea
            accessibilityLabel="Location"
            // A size with no line height of its own: the field's sets it.
            className="font-sans text-[16px]"
            onBlur={() => setIsFocused(false)}
            onChangeText={(next) => {
              if (shownPlaces.length === 0) {
                animateFormLayout();
              }
              onChange(next);
            }}
            onFocus={() => setIsFocused(true)}
            placeholder="Add location"
            submitBehavior="blurAndSubmit"
            value={location}
          />
        </View>
        {mapsUrl ? (
          <Pressable
            accessibilityLabel="Open in Maps"
            accessibilityRole="link"
            className="size-11 items-center justify-center active:opacity-60"
            onPress={() => Linking.openURL(mapsUrl)}
          >
            <Icon
              as={ArrowUpRight}
              className="text-muted-foreground"
              size={18}
            />
          </Pressable>
        ) : null}
      </FormItem>
      {shownPlaces.map((place) => (
        <FormItem key={place.placeId ?? place.description}>
          <Pressable
            accessibilityRole="button"
            className="min-h-[52px] justify-center px-4 py-2 active:opacity-60"
            onPress={() => {
              Keyboard.dismiss();
              onChange(place.description);
            }}
          >
            <Text className="text-base" numberOfLines={1}>
              {place.primary}
            </Text>
            {place.secondary ? (
              <Text className="text-muted-foreground text-sm" numberOfLines={1}>
                {place.secondary}
              </Text>
            ) : null}
          </Pressable>
        </FormItem>
      ))}
    </>
  );
}

/**
 * The Color row: a chip with the event's colour that opens the account's
 * event colours under it, the calendar's own first.
 */
function EventColorRow({
  accountId,
  calendarColor,
  colorId,
  onPick,
  onToggle,
  open,
}: {
  accountId: string;
  calendarColor: string | undefined;
  /** Null: the event takes its calendar's colour. */
  colorId: string | null;
  onPick: (colorId: string | null) => void;
  onToggle: () => void;
  open: boolean;
}) {
  const palette =
    useAtomValue(normalizedGoogleColorsAtomFamily(accountId))?.event ?? {};
  const swatches = [
    { color: calendarColor, id: null, label: "The calendar's color" },
    ...Object.entries(palette).map(([id, entry]) => ({
      color: entry.background,
      id,
      label: `Color ${id}`,
    })),
  ];
  const chosen =
    swatches.find((swatch) => swatch.id === colorId) ?? swatches[0];

  return (
    <FormRow
      label="Color"
      trailing={
        <FormChip
          accessibilityLabel={`Color, ${chosen.id ? "custom" : "the calendar's"}`}
          active={open}
          onPress={onToggle}
        >
          <View
            className="bg-muted-foreground size-4 rounded-full"
            style={chosen.color ? { backgroundColor: chosen.color } : null}
          />
          {chosen.id ? null : (
            <Text className={cn("text-[15px]", open && "text-background")}>
              Default
            </Text>
          )}
        </FormChip>
      }
    >
      {open ? (
        <View className="px-3 pb-3">
          <FormChoiceGrid>
            {swatches.map((swatch) => (
              <FormChoice
                accessibilityLabel={swatch.label}
                key={swatch.id ?? "calendar"}
                onPress={() => onPick(swatch.id)}
                selected={swatch === chosen}
              >
                <View
                  className={cn(
                    "flex-1 rounded-full border-2 p-[3px]",
                    swatch === chosen
                      ? "border-foreground"
                      : "border-transparent"
                  )}
                >
                  <View
                    className="bg-muted-foreground flex-1 rounded-full"
                    style={
                      swatch.color ? { backgroundColor: swatch.color } : null
                    }
                  />
                </View>
              </FormChoice>
            ))}
          </FormChoiceGrid>
        </View>
      ) : null}
    </FormRow>
  );
}

/**
 * The page for an existing event. One that can't be changed shows as
 * details instead. See documents/mobile-event-editor.md.
 */
export function EventEditor({
  initialDraft,
}: {
  initialDraft: EditEventDraft;
}) {
  return (
    <EventForm
      editsState={React.useState<EventEdits>({})}
      initialDraft={initialDraft}
      reading={null}
    />
  );
}

/**
 * The page for a new event. Its title is read as it's typed ("Lunch with
 * Ana Friday 1pm 45m") and sets the day, the start, the length and the
 * repeat below, by the model a new task's title is read with.
 */
export function NewEventEditor({
  initialDraft,
}: {
  initialDraft: CreateEventDraft;
}) {
  const editsState = React.useState<EventEdits>({});
  // An event has no tags, so the model is offered none: a "#tag" stays in
  // the title.
  const reading = useMagicTask((editsState[0].summary ?? "").trim(), []);
  return (
    <EventForm
      editsState={editsState}
      initialDraft={initialDraft}
      reading={reading}
    />
  );
}

/** The whole content of the event page. */
function EventForm({
  editsState,
  initialDraft,
  reading,
}: {
  editsState: [EventEdits, React.Dispatch<React.SetStateAction<EventEdits>>];
  initialDraft: EventDraft;
  reading: EventTitleReading | null;
}) {
  const router = useRouter();
  const today = Temporal.Now.plainDateISO(useAtomValue(timezoneAtom));

  const {
    calendarOptions,
    canSave,
    draft,
    hasChanges,
    readOnlyReason,
    repeat,
    requestDelete,
    save,
    savedTitle,
    updateDraft,
  } = useEventEditor({
    editsState,
    initialDraft,
    onClose: () => router.back(),
    reading,
  });

  const [openPicker, setOpenPicker] = React.useState<OpenPicker | null>(null);
  function togglePicker(picker: OpenPicker) {
    Keyboard.dismiss();
    animateFormLayout();
    setOpenPicker((current) => (current === picker ? null : picker));
  }

  const calendar = calendarOptions.find(
    (option) => calendarKey(option) === calendarKey(draft.calendar)
  );
  const calendarColor = pastelizeColor(calendar?.color);
  const sourceEvent = draft.mode === "edit" ? draft.sourceEvent : undefined;
  const meetingLink = extractMeetingLink({
    ...sourceEvent,
    conferenceData: draft.conferenceData ?? sourceEvent?.conferenceData,
    description: draft.description,
    location: draft.location,
  });
  const mapsUrl = draft.location.trim()
    ? getMapsSearchUrl(draft.location)
    : null;

  if (readOnlyReason) {
    return (
      <EventDetails
        calendarColor={calendarColor}
        // Google keeps birthdays on the primary calendar; name what they are.
        calendarName={
          sourceEvent?.eventType === "birthday" ? "Birthdays" : calendar?.label
        }
        draft={draft}
        mapsUrl={mapsUrl}
        meetingLink={meetingLink}
        reason={readOnlyReason}
        repeat={repeat}
      />
    );
  }

  return (
    <>
      <FormScroll
        // The page's heading: the title, written in place.
        heading={(titleLayout) => (
          <View className="px-1">
            <FormTextArea
              accessibilityLabel="Title"
              className="font-sans-medium text-[26px]"
              focusOnOpen={draft.mode === "create"}
              onChangeText={(summary) =>
                updateDraft((current) => ({ ...current, summary }))
              }
              onLayout={titleLayout}
              placeholder={reading ? "Lunch with Ana Friday 1pm 45m" : "Title"}
              submitBehavior="blurAndSubmit"
              value={draft.summary}
            />
            <FormTitleReading saved={savedTitle} typed={draft.summary}>
              {repeat.read ? (
                <Text className="text-muted-foreground text-[13px]">
                  {describeEventRecurrence({
                    rules: draft.recurrence,
                    start: repeat.day,
                    timeZone: repeat.timeZone,
                  })}
                </Text>
              ) : null}
            </FormTitleReading>
          </View>
        )}
        rightButtons={draft.mode === "edit" ? 2 : 1}
        title={savedTitle}
      >
        <EventReply draft={draft} />

        <FormSection>
          <EventTimeRows
            draft={draft}
            openPicker={
              openPicker === "startDate" ||
              openPicker === "startTime" ||
              openPicker === "endDate" ||
              openPicker === "endTime"
                ? openPicker
                : null
            }
            today={today}
            togglePicker={togglePicker}
            updateDraft={updateDraft}
          />
          <EventRepeatRows
            allDay={draft.allDay}
            endFrom={draft.startDate}
            openPicker={
              openPicker === "count" || openPicker === "until"
                ? openPicker
                : null
            }
            repeat={repeat}
            today={today}
            togglePicker={togglePicker}
          />
        </FormSection>

        <FormSection>
          <EventLocationRows
            location={draft.location}
            mapsUrl={mapsUrl}
            onChange={(location) =>
              updateDraft((current) => ({ ...current, location }))
            }
          />
          <FormRow
            label="Calendar"
            trailing={
              <FormMenu
                accessibilityLabel="Calendar"
                onChange={(key) => {
                  const picked = calendarOptions.find(
                    (option) => calendarKey(option) === key
                  );
                  if (picked) {
                    updateDraft((current) => ({
                      ...current,
                      calendar: {
                        accountId: picked.accountId,
                        calendarId: picked.calendarId,
                      },
                    }));
                  }
                }}
                // Only calendars the user can write to are destinations.
                options={calendarOptions
                  .filter((option) => canWriteCalendar(option.accessRole))
                  .map((option) => ({
                    // The colour its events are drawn in, as the Color
                    // row below shows it.
                    color: pastelizeColor(option.color),
                    label: option.label,
                    value: calendarKey(option),
                  }))}
                value={calendarKey(draft.calendar)}
              />
            }
          />
          <EventColorRow
            accountId={draft.calendar.accountId}
            calendarColor={calendarColor}
            colorId={draft.colorId ?? null}
            onPick={(colorId) =>
              updateDraft((current) => ({ ...current, colorId }))
            }
            onToggle={() => togglePicker("color")}
            open={openPicker === "color"}
          />
          <FormRow
            label="Video call"
            trailing={
              meetingLink ? (
                <FormChip onPress={() => Linking.openURL(meetingLink.url)}>
                  {`Join ${meetingLink.label}`}
                </FormChip>
              ) : (
                // Google makes the link when the event saves.
                <FormChip
                  active={Boolean(draft.conferenceData)}
                  onPress={() =>
                    updateDraft((current) => ({
                      ...current,
                      conferenceData: current.conferenceData
                        ? null
                        : buildGoogleMeetConferenceData(),
                    }))
                  }
                >
                  {draft.conferenceData
                    ? "Google Meet on save"
                    : "Add Google Meet"}
                </FormChip>
              )
            }
          />
        </FormSection>

        <EventGuests
          draft={draft}
          onChange={(attendees) =>
            updateDraft((current) => ({ ...current, attendees }))
          }
        />

        {/* Last: it takes the height the page has left. */}
        <FormNotes
          onChangeText={(description) =>
            updateDraft((current) => ({ ...current, description }))
          }
          value={draft.description}
        />
      </FormScroll>
      <Stack.Screen
        options={{
          // With unsaved changes the swipe back is off; Back asks first.
          gestureEnabled: !hasChanges,
          title: draft.mode === "edit" ? "Event" : "New event",
        }}
      />
      <DiscardChangesBack hasChanges={hasChanges} />
      <Stack.Toolbar placement="right">
        {draft.mode === "edit" ? (
          <Stack.Toolbar.Menu accessibilityLabel="More" icon="ellipsis">
            <Stack.Toolbar.MenuAction
              destructive
              icon="trash"
              onPress={requestDelete}
            >
              Delete event
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : null}
        <Stack.Toolbar.Button
          accessibilityLabel={
            draft.mode === "edit" ? "Save event" : "Add event"
          }
          disabled={!canSave}
          icon="checkmark"
          onPress={save}
          // A disc of its own in both states, so ••• doesn't change shape.
          separateBackground
          // Filled only when it can be pressed, as on a task's page.
          variant={canSave ? "prominent" : "plain"}
        />
      </Stack.Toolbar>
    </>
  );
}
