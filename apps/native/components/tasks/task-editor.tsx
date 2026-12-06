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
  DiscardChangesBack,
  FormChip,
  FormDatePicker,
  FormDrawer,
  FormItem,
  FormNotes,
  FormRow,
  FormScroll,
  FormSection,
  FormTextArea,
  FormTitleReading,
  FormWheel,
  VALUE_FILL,
} from "@/components/form/form";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { readChecklist, withNotes } from "@/components/tasks/checklist";
import { TaskChecklist } from "@/components/tasks/task-checklist";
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
 * a modal screen that opened with its field focused the row never showed,
 * and the field couldn't take focus a second time. It hasn't been tried
 * again on a pushed page.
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

/**
 * The Start, Due and Duration rows, each opening its picker in place. A
 * chip with nothing set sets its value as it opens: today for a date, the
 * next half hour for a time. iOS can't draw a calendar or a wheel with
 * nothing chosen, so the picker would show a day the chip didn't.
 */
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
              onPress={() => {
                updateDraft((current) => ({
                  ...current,
                  startDate: current.startDate ?? today,
                }));
                togglePicker("startDate");
              }}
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
                  updateDraft((current) => ({
                    ...current,
                    startTime: current.startTime ?? nextHalfHour(),
                  }));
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
        <FormDrawer open={openPicker === "startDate"}>
          <FormDatePicker
            mode="date"
            onChange={(date) =>
              updateDraft((current) => ({
                ...current,
                startDate: dateToPlainDate(date),
              }))
            }
            value={plainDateToDate(draft.startDate ?? today)}
          />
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
        </FormDrawer>
        {draft.startDate ? (
          <FormDrawer open={openPicker === "startTime"}>
            <FormDatePicker
              mode="time"
              onChange={(date) =>
                updateDraft((current) => ({
                  ...current,
                  startTime: dateToPlainTime(date),
                }))
              }
              value={plainTimeToDate(draft.startTime ?? nextHalfHour())}
            />
            <ClearButton
              label="Remove time"
              onPress={() => {
                closePicker();
                updateDraft((current) => ({ ...current, startTime: null }));
              }}
            />
          </FormDrawer>
        ) : null}
      </FormRow>
      <FormRow
        label="Due"
        trailing={
          <FormChip
            accessibilityLabel={`Due date, ${draft.dueDate ? formatDayLabel(draft.dueDate, today) : "none"}`}
            active={openPicker === "dueDate"}
            muted={!draft.dueDate}
            onPress={() => {
              updateDraft((current) => ({
                ...current,
                dueDate: current.dueDate ?? today,
              }));
              togglePicker("dueDate");
            }}
          >
            {draft.dueDate ? formatDayLabel(draft.dueDate, today) : "None"}
          </FormChip>
        }
      >
        <FormDrawer open={openPicker === "dueDate"}>
          <FormDatePicker
            mode="date"
            onChange={(date) =>
              updateDraft((current) => ({
                ...current,
                dueDate: dateToPlainDate(date),
              }))
            }
            value={plainDateToDate(draft.dueDate ?? today)}
          />
          <ClearButton
            label="Remove due date"
            onPress={() => {
              closePicker();
              updateDraft((current) => ({ ...current, dueDate: null }));
            }}
          />
        </FormDrawer>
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
        <FormDrawer open={openPicker === "duration"}>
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
        </FormDrawer>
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

/** The page for an existing task. See documents/mobile-task-editor.md. */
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
 * The page for a new task. Its title is read as it's typed ("call mom
 * tomorrow at 4 for 30m #family") and fills in the fields below. Only this
 * page loads the model.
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

/** The whole content of the task page. */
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
    tickChecklist,
    toggleDone,
    updateDraft,
  } = useTaskEditor({
    editsState,
    initialDraft,
    onClose: () => router.back(),
    reading,
    task,
  });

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
      <FormScroll
        // The page's heading: the title, written in place.
        heading={
          <View className="flex-row items-start gap-3 px-1">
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
                style={{ paddingBottom: 5, paddingTop: 5 }}
              />
            ) : null}
            <View className="flex-1">
              <FormTextArea
                accessibilityLabel="Title"
                className="font-sans-medium text-[26px]"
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
              {/* The tags that were read too: one can be off the end of the
                  row of tags on the keyboard. */}
              <FormTitleReading saved={savedTitle} typed={draft.title}>
                {readTags.length > 0
                  ? readTags.map((tag) => (
                      <View
                        className="flex-row items-center gap-1"
                        key={tag.id}
                      >
                        <TagGlyph
                          className="text-muted-foreground"
                          size={13}
                          tag={tag}
                        />
                        <Text className="text-muted-foreground text-[13px]">
                          {tag.name}
                        </Text>
                      </View>
                    ))
                  : null}
              </FormTitleReading>
            </View>
          </View>
        }
        title={savedTitle || draft.title}
      >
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

        <TaskChecklist
          description={draft.description}
          onChange={(description) =>
            updateDraft((current) => ({ ...current, description }))
          }
          onTick={tickChecklist}
        />

        {tags.length > 0 && !isTitleFocused ? (
          <FormSection title="Tags">
            <FormItem className="flex-row flex-wrap gap-2 p-3">
              {tagToggles}
            </FormItem>
          </FormSection>
        ) : null}

        <TaskLinkRows links={draft.links} updateDraft={updateDraft} />

        {/* Last: it takes the height the page has left. */}
        <FormNotes
          onChangeText={(notes) =>
            updateDraft((current) => ({
              ...current,
              description: withNotes(current.description, notes),
            }))
          }
          value={readChecklist(draft.description).notes}
        />
      </FormScroll>
      {tags.length > 0 ? (
        <KeyboardRow shown={isTitleFocused}>{tagToggles}</KeyboardRow>
      ) : null}
      <Stack.Screen
        options={{
          // With unsaved changes the swipe back is off; Back asks first.
          gestureEnabled: !hasChanges,
          title: task ? "Task" : "New task",
        }}
      />
      <DiscardChangesBack hasChanges={hasChanges} />
      <Stack.Toolbar placement="right">
        {task ? (
          <Stack.Toolbar.Menu accessibilityLabel="More" icon="ellipsis">
            <Stack.Toolbar.MenuAction
              destructive
              icon="trash"
              onPress={requestDelete}
            >
              Delete task
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : null}
        <Stack.Toolbar.Button
          accessibilityLabel={task ? "Save task" : "Add task"}
          // The done circle works with nothing changed; ✓ has nothing to save.
          disabled={!(canSave && hasChanges)}
          icon="checkmark"
          onPress={save}
          // A disc of its own in both states, so ••• doesn't change shape.
          separateBackground
          // Filled only when it can be pressed: a filled grey disc on a
          // page with nothing to save read as a button held down.
          variant={canSave && hasChanges ? "prominent" : "plain"}
        />
      </Stack.Toolbar>
    </>
  );
}
