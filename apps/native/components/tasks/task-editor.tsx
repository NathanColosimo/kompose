import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { useLinkMetadata } from "@kompose/state/hooks/use-link-metadata";
import { useTags } from "@kompose/state/hooks/use-tags";
import {
  formatDuration,
  getSystemTimeZone,
} from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { Check } from "lucide-react-native";
import React from "react";
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Animated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
} from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import {
  animateFormLayout,
  FormChip,
  FormDatePicker,
  FormDestructiveButton,
  FormItem,
  FormRow,
  FormScroll,
  FormSection,
  FormTextArea,
  FormWheel,
  VALUE_FILL,
} from "@/components/form/form";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { TaskLinkRows } from "@/components/tasks/task-link-rows";
import { TaskRepeatRows } from "@/components/tasks/task-repeat-rows";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useMagicTask } from "@/hooks/use-magic-task";
import type {
  TaskDraft,
  TaskEdits,
  TitleReading,
} from "@/hooks/use-task-editor";
import { useTaskEditor } from "@/hooks/use-task-editor";
import {
  dateToPlainDate,
  dateToPlainTime,
  formatDayLabel,
  formatPlainTime,
  plainDateToDate,
  plainTimeToDate,
  spokenDuration,
} from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** The one picker open inside the form, if any. */
type OpenPicker = "startDate" | "startTime" | "dueDate" | "duration" | "until";

/**
 * Durations in 15-minute steps from 15m up to a day, plus the task's own
 * when it's off-step (a 20-minute task from web), so the wheel shows it.
 */
function durationOptionsFor(current: number) {
  const minutes = Array.from({ length: 96 }, (_, index) => (index + 1) * 15);
  if (!minutes.includes(current)) {
    minutes.push(current);
    minutes.sort((a, b) => a - b);
  }
  return minutes.map((total) => ({
    label: formatDuration(total),
    value: String(total),
  }));
}

/** The next half hour from now: where a new start time begins. */
function nextHalfHour(): Temporal.PlainTime {
  const now = Temporal.Now.plainTimeISO(getSystemTimeZone());
  const minutes = Math.ceil((now.hour * 60 + now.minute + 1) / 30) * 30;
  return Temporal.PlainTime.from({
    hour: Math.floor(minutes / 60) % 24,
    minute: minutes % 60,
  });
}

/** Under an open picker: takes the value away again. */
function ClearButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <View className="flex-row px-3 pb-3">
      <FormChip muted onPress={onPress}>
        {label}
      </FormChip>
    </View>
  );
}

/**
 * A date row's open picker. For a date that isn't set yet, opening it sets
 * nothing: Today, Tomorrow or a day in the calendar does. The calendar
 * can't be shown without a day selected, so until then it is drawn in grey,
 * and tapping the selected day reports nothing, so today has its own
 * button. `children` go under a date that is set.
 */
function TaskDatePicker({
  children,
  onPick,
  today,
  value,
}: {
  children: React.ReactNode;
  onPick: (date: Temporal.PlainDate) => void;
  today: Temporal.PlainDate;
  value: Temporal.PlainDate | null;
}) {
  return (
    <>
      {value ? null : (
        <View className="flex-row gap-2 px-4 pb-1">
          <FormChip onPress={() => onPick(today)}>Today</FormChip>
          <FormChip onPress={() => onPick(today.add({ days: 1 }))}>
            Tomorrow
          </FormChip>
        </View>
      )}
      <FormDatePicker
        mode="date"
        onChange={(date) => onPick(dateToPlainDate(date))}
        unset={!value}
        value={plainDateToDate(value ?? today)}
      />
      {value ? children : null}
    </>
  );
}

function TagToggle({
  onPress,
  selected,
  tag,
}: {
  onPress: () => void;
  selected: boolean;
  tag: TagSelect;
}) {
  return (
    <Pressable
      accessibilityLabel={tag.name}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      className={cn(
        "h-9 flex-row items-center gap-1.5 rounded-full border px-3 active:opacity-60",
        selected ? cn("border-foreground", VALUE_FILL) : "border-border"
      )}
      hitSlop={4}
      onPress={onPress}
    >
      <TagGlyph className="text-muted-foreground" size={14} tag={tag} />
      <Text className={cn("text-[15px]", !selected && "text-muted-foreground")}>
        {tag.name}
      </Text>
      {selected ? <Icon as={Check} size={14} /> : null}
    </Pressable>
  );
}

/**
 * One row of controls that rides on top of the keyboard, moving with it
 * frame by frame, a drag that pulls the keyboard down included. It stays
 * mounted and fades, so it goes down with a keyboard that is dismissed.
 * React Native's `InputAccessoryView` is the native way to do this, but in
 * a sheet that opens with its field focused the row never showed, and the
 * field couldn't take focus a second time.
 */
function KeyboardRow({
  children,
  shown,
}: {
  children: React.ReactNode;
  shown: boolean;
}) {
  const keyboard = useAnimatedKeyboard();
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: -keyboard.height.get() }],
  }));
  return (
    <Animated.View
      accessibilityElementsHidden={!shown}
      className="border-border bg-background absolute inset-x-0 bottom-0"
      pointerEvents={shown ? "auto" : "none"}
      style={[
        {
          borderTopWidth: StyleSheet.hairlineWidth,
          opacity: shown ? 1 : 0,
          transitionDuration: 120,
          transitionProperty: "opacity",
        },
        style,
      ]}
    >
      <ScrollView
        contentContainerClassName="gap-2 px-4 py-2"
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
      >
        {children}
      </ScrollView>
      {/* The keyboard is translucent and its top corners are round, so the
          form would show through it and beside it under the row. */}
      <View className="bg-background absolute inset-x-0 top-full h-screen" />
    </Animated.View>
  );
}

/** The Start, Due and Duration rows, each opening its picker in place. */
function TaskScheduleRows({
  closePicker,
  draft,
  openPicker,
  today,
  togglePicker,
  updateDraft,
}: {
  closePicker: () => void;
  draft: TaskDraft;
  openPicker: OpenPicker | null;
  today: Temporal.PlainDate;
  togglePicker: (picker: OpenPicker) => void;
  updateDraft: (updater: (previous: TaskDraft) => TaskDraft) => void;
}) {
  return (
    <>
      <FormRow
        label="Start"
        trailing={
          <>
            <FormChip
              accessibilityLabel={`Start date, ${draft.startDate ? formatDayLabel(draft.startDate, today) : "none"}`}
              active={openPicker === "startDate"}
              muted={!draft.startDate}
              onPress={() => togglePicker("startDate")}
            >
              {draft.startDate
                ? formatDayLabel(draft.startDate, today)
                : "None"}
            </FormChip>
            {draft.startDate ? (
              <FormChip
                accessibilityLabel={`Start time, ${draft.startTime ? formatPlainTime(draft.startTime) : "none"}`}
                active={openPicker === "startTime"}
                muted={!draft.startTime}
                onPress={() => {
                  if (!draft.startTime) {
                    updateDraft((current) => ({
                      ...current,
                      startTime: nextHalfHour(),
                    }));
                  }
                  togglePicker("startTime");
                }}
              >
                {draft.startTime
                  ? formatPlainTime(draft.startTime)
                  : "Add time"}
              </FormChip>
            ) : null}
          </>
        }
      >
        {openPicker === "startDate" ? (
          <TaskDatePicker
            onPick={(startDate) =>
              updateDraft((current) => ({ ...current, startDate }))
            }
            today={today}
            value={draft.startDate}
          >
            {/* A repeat counts from the start, so it stays while one is set. */}
            {draft.recurrence ? null : (
              <ClearButton
                label="Remove start date"
                onPress={() => {
                  closePicker();
                  updateDraft((current) => ({
                    ...current,
                    startDate: null,
                    startTime: null,
                  }));
                }}
              />
            )}
          </TaskDatePicker>
        ) : null}
        {openPicker === "startTime" && draft.startTime ? (
          <>
            <FormDatePicker
              mode="time"
              onChange={(date) =>
                updateDraft((current) => ({
                  ...current,
                  startTime: dateToPlainTime(date),
                }))
              }
              value={plainTimeToDate(draft.startTime)}
            />
            <ClearButton
              label="Remove time"
              onPress={() => {
                closePicker();
                updateDraft((current) => ({ ...current, startTime: null }));
              }}
            />
          </>
        ) : null}
      </FormRow>
      <FormRow
        label="Due"
        trailing={
          <FormChip
            accessibilityLabel={`Due date, ${draft.dueDate ? formatDayLabel(draft.dueDate, today) : "none"}`}
            active={openPicker === "dueDate"}
            muted={!draft.dueDate}
            onPress={() => togglePicker("dueDate")}
          >
            {draft.dueDate ? formatDayLabel(draft.dueDate, today) : "None"}
          </FormChip>
        }
      >
        {openPicker === "dueDate" ? (
          <TaskDatePicker
            onPick={(dueDate) =>
              updateDraft((current) => ({ ...current, dueDate }))
            }
            today={today}
            value={draft.dueDate}
          >
            <ClearButton
              label="Remove due date"
              onPress={() => {
                closePicker();
                updateDraft((current) => ({ ...current, dueDate: null }));
              }}
            />
          </TaskDatePicker>
        ) : null}
      </FormRow>
      <FormRow
        label="Duration"
        trailing={
          <FormChip
            accessibilityLabel={`Duration, ${spokenDuration(draft.durationMinutes)}`}
            active={openPicker === "duration"}
            onPress={() => togglePicker("duration")}
          >
            {formatDuration(draft.durationMinutes)}
          </FormChip>
        }
      >
        {openPicker === "duration" ? (
          <FormWheel
            onChange={(minutes) =>
              updateDraft((current) => ({
                ...current,
                durationMinutes: Number(minutes),
              }))
            }
            options={durationOptionsFor(draft.durationMinutes)}
            value={String(draft.durationMinutes)}
          />
        ) : null}
      </FormRow>
    </>
  );
}

/** `value`, once it has stayed the same for `delay` ms. */
function useSettled(value: string, delay: number) {
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** The sheet for an existing task. See documents/mobile-task-editor.md. */
export function TaskEditor({
  initialDraft,
  task,
}: {
  initialDraft: TaskDraft;
  task: TaskSelectDecoded;
}) {
  return (
    <TaskForm
      editsState={React.useState<TaskEdits>({})}
      initialDraft={initialDraft}
      reading={null}
      task={task}
    />
  );
}

/**
 * The sheet for a new task. Its title is read as it's typed ("call mom
 * tomorrow at 4 for 30m #family") and fills in the fields below. Only this
 * sheet loads the model.
 */
export function NewTaskEditor({ initialDraft }: { initialDraft: TaskDraft }) {
  const editsState = React.useState<TaskEdits>({});
  const { tagsQuery } = useTags();
  const magic = useMagicTask(
    (editsState[0].title ?? "").trim(),
    (tagsQuery.data ?? []).map(({ id, name }) => ({ id, name }))
  );
  // Settled, so an address typed by hand isn't looked up letter by letter.
  const addresses = useSettled(magic.parse.task?.links.join("\n") ?? "", 500);
  const linkQueries = useLinkMetadata(addresses ? addresses.split("\n") : []);
  const linkMeta = Object.fromEntries(
    linkQueries.flatMap(({ data, url }) => (data ? [[url, data]] : []))
  );
  return (
    <TaskForm
      editsState={editsState}
      initialDraft={initialDraft}
      reading={{ ...magic, linkMeta }}
      task={null}
    />
  );
}

/** The whole content of the task sheet. */
function TaskForm({
  editsState,
  initialDraft,
  reading,
  task,
}: {
  editsState: [TaskEdits, React.Dispatch<React.SetStateAction<TaskEdits>>];
  initialDraft: TaskDraft;
  reading: TitleReading | null;
  task: TaskSelectDecoded | null;
}) {
  const router = useRouter();
  const timeZone = getSystemTimeZone();
  const today = Temporal.Now.plainDateISO(timeZone);
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  const {
    canSave,
    draft,
    hasChanges,
    requestDelete,
    save,
    savedTitle,
    toggleDone,
    updateDraft,
  } = useTaskEditor({
    editsState,
    initialDraft,
    onClose: () => router.back(),
    reading,
    task,
  });

  function cancel() {
    if (!hasChanges) {
      router.back();
      return;
    }
    Alert.alert("Discard changes?", undefined, [
      { style: "cancel", text: "Keep editing" },
      { onPress: () => router.back(), style: "destructive", text: "Discard" },
    ]);
  }

  // A capital letter alone isn't worth a line.
  const savesAs =
    savedTitle !== "" &&
    savedTitle.toLowerCase() !== draft.title.trim().toLowerCase();
  const readTagIds = reading?.parse.task?.tags.map((tag) => tag.id) ?? [];
  const readTags = tags.filter(
    (tag) => readTagIds.includes(tag.id) && draft.tagIds.includes(tag.id)
  );

  function toggleTag(id: string) {
    updateDraft((current) => ({
      ...current,
      tagIds: current.tagIds.includes(id)
        ? current.tagIds.filter((each) => each !== id)
        : [...current.tagIds, id],
    }));
  }
  const tagToggles = tags.map((tag) => (
    <TagToggle
      key={tag.id}
      onPress={() => toggleTag(tag.id)}
      selected={draft.tagIds.includes(tag.id)}
      tag={tag}
    />
  ));

  // A new task opens with its title focused (`focusOnOpen` below). While the
  // title has the keyboard the tags are on the keyboard's row, and the form
  // has no Tags card to show behind it.
  const [isTitleFocused, setIsTitleFocused] = React.useState(!task);
  function setTitleFocus(focused: boolean) {
    if (focused !== isTitleFocused) {
      animateFormLayout();
      setIsTitleFocused(focused);
    }
  }

  const [openPicker, setOpenPicker] = React.useState<OpenPicker | null>(null);
  function togglePicker(picker: OpenPicker) {
    Keyboard.dismiss();
    animateFormLayout();
    setOpenPicker((current) => (current === picker ? null : picker));
  }
  function closePicker() {
    animateFormLayout();
    setOpenPicker(null);
  }

  return (
    <>
      <FormScroll>
        <FormSection>
          <FormItem className="flex-row items-start gap-3 py-1.5 pr-4 pl-4">
            {task ? (
              <Checkbox
                accessibilityLabel="Done"
                accessibilityRole="checkbox"
                accessibilityState={{
                  checked: draft.status === "done",
                  disabled: !canSave,
                }}
                checked={draft.status === "done"}
                disabled={!canSave}
                // 26pt circle, level with the title's first line; the
                // padding and slop make the target 44pt.
                hitSlop={{ bottom: 4, left: 12, right: 6, top: 4 }}
                onCheckedChange={toggleDone}
                style={{ paddingBottom: 5, paddingTop: 13 }}
              />
            ) : null}
            <View className="flex-1 py-2.5">
              <FormTextArea
                accessibilityLabel="Title"
                className="font-sans-medium text-[19px]"
                focusOnOpen={!task}
                onBlur={() => setTitleFocus(false)}
                onChangeText={(title) =>
                  updateDraft((current) => ({ ...current, title }))
                }
                onFocus={() => setTitleFocus(true)}
                placeholder={task ? "Title" : "Call mom tomorrow at 4 for 30m"}
                submitBehavior="blurAndSubmit"
                value={draft.title}
              />
              {savesAs || readTags.length > 0 ? (
                // What was read from the title: a tag that was read can be
                // off the end of the row of tags on the keyboard, and the
                // title itself isn't marked up.
                <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1 pt-3">
                  {savesAs ? (
                    <Text className="text-muted-foreground text-[13px]">
                      {`Saves as “${savedTitle}”`}
                    </Text>
                  ) : null}
                  {readTags.map((tag) => (
                    <View className="flex-row items-center gap-1" key={tag.id}>
                      <TagGlyph
                        className="text-muted-foreground"
                        size={13}
                        tag={tag}
                      />
                      <Text className="text-muted-foreground text-[13px]">
                        {tag.name}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </FormItem>
        </FormSection>

        <FormSection>
          <TaskScheduleRows
            closePicker={closePicker}
            draft={draft}
            openPicker={openPicker}
            today={today}
            togglePicker={togglePicker}
            updateDraft={updateDraft}
          />
          <TaskRepeatRows
            draft={draft}
            isUntilOpen={openPicker === "until"}
            onToggleUntil={() => togglePicker("until")}
            today={today}
            updateDraft={updateDraft}
          />
        </FormSection>

        {tags.length > 0 && !isTitleFocused ? (
          <FormSection title="Tags">
            <FormItem className="flex-row flex-wrap gap-2 p-3">
              {tagToggles}
            </FormItem>
          </FormSection>
        ) : null}

        <TaskLinkRows links={draft.links} updateDraft={updateDraft} />

        {/* Last, so long notes don't push the rows above off the screen. */}
        <FormSection>
          <FormItem className="min-h-[72px] px-4 py-3">
            <FormTextArea
              accessibilityLabel="Notes"
              className="font-sans text-[16px]"
              onChangeText={(description) =>
                updateDraft((current) => ({ ...current, description }))
              }
              placeholder="Notes"
              value={draft.description}
            />
          </FormItem>
        </FormSection>

        {task ? (
          <FormDestructiveButton label="Delete task" onPress={requestDelete} />
        ) : null}
      </FormScroll>
      {tags.length > 0 ? (
        <KeyboardRow shown={isTitleFocused}>{tagToggles}</KeyboardRow>
      ) : null}
      <Stack.Screen
        options={{
          // With unsaved changes a swipe down doesn't close the sheet;
          // Cancel asks first.
          gestureEnabled: !hasChanges,
          title: task ? "Edit task" : "New task",
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon="xmark"
          onPress={cancel}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Save task"
          disabled={!canSave}
          icon="checkmark"
          onPress={save}
          variant="prominent"
        />
      </Stack.Toolbar>
    </>
  );
}
