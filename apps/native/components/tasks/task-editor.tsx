import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import {
  formatDuration,
  getSystemTimeZone,
} from "@kompose/state/temporal-utils";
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
import { DayPicker } from "@/components/form/day-picker";
import {
  animateFormLayout,
  FormChip,
  FormDrawer,
  FormItem,
  FormNotes,
  FormRow,
  FormScroll,
  FormSection,
  FormTextArea,
  FormTimePicker,
  FormTitleReading,
  FormWheel,
  LeaveButton,
  VALUE_FILL,
} from "@/components/form/form";
import { useLeaveGuard } from "@/components/form/leave-guard";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { readChecklist, withNotes } from "@/components/tasks/checklist";
import { defaultStartTime } from "@/components/tasks/schedule-days";
import {
  TASK_ALERT_OFF_NOTE,
  TaskAlertRow,
  useDefaultTaskLead,
} from "@/components/tasks/task-alert-row";
import { TaskChecklist } from "@/components/tasks/task-checklist";
import { TaskLinkRows } from "@/components/tasks/task-link-rows";
import { TaskRepeatRows } from "@/components/tasks/task-repeat-rows";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useShortcuts } from "@/components/workspace/shortcuts";
import { useTitleReading } from "@/hooks/use-magic-task";
import type {
  TaskDraft,
  TaskEdits,
  TitleReading,
} from "@/hooks/use-task-editor";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { useInspected, useStateAcrossLayouts } from "@/lib/layout";
import {
  formatDayLabel,
  formatPlainTime,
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

/** The time "Add time" gives a task that starts on `day`. */
function addedStartTime(day: Temporal.PlainDate): Temporal.PlainTime {
  return defaultStartTime(
    day,
    Temporal.Now.plainDateTimeISO(getSystemTimeZone())
  );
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
 * date with nothing set opens its calendar with no day chosen, and is set
 * by the day that is tapped. "Add time" sets a time as it opens the wheels,
 * which can't show a time that isn't chosen (`defaultStartTime`).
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
  /**
   * Sets a date from its calendar. A first date brings its "Remove" chip,
   * which the row grows for.
   */
  function pickDay(field: "dueDate" | "startDate", day: Temporal.PlainDate) {
    if (!draft[field]) {
      animateFormLayout();
    }
    updateDraft((current) => ({ ...current, [field]: day }));
  }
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
                  updateDraft((current) => ({
                    ...current,
                    startTime:
                      current.startTime ??
                      (current.startDate
                        ? addedStartTime(current.startDate)
                        : null),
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
          <DayPicker
            onChange={(day) => pickDay("startDate", day)}
            today={today}
            value={draft.startDate}
          />
          {/* A repeat counts from the start, so it stays while one is set. */}
          {draft.startDate && !draft.recurrence ? (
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
          ) : null}
        </FormDrawer>
        {draft.startDate ? (
          <FormDrawer open={openPicker === "startTime"}>
            <FormTimePicker
              onChange={(startTime) =>
                updateDraft((current) => ({ ...current, startTime }))
              }
              value={draft.startTime ?? addedStartTime(draft.startDate)}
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
            onPress={() => togglePicker("dueDate")}
          >
            {draft.dueDate ? formatDayLabel(draft.dueDate, today) : "None"}
          </FormChip>
        }
      >
        <FormDrawer open={openPicker === "dueDate"}>
          <DayPicker
            onChange={(day) => pickDay("dueDate", day)}
            today={today}
            value={draft.dueDate}
          />
          {draft.dueDate ? (
            <ClearButton
              label="Remove due date"
              onPress={() => {
                closePicker();
                updateDraft((current) => ({ ...current, dueDate: null }));
              }}
            />
          ) : null}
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

/** The page for an existing task. See documents/mobile-task-editor.md. */
export function TaskEditor({
  initialDraft,
  task,
}: {
  initialDraft: TaskDraft;
  task: TaskSelectDecoded;
}) {
  useInspected(task.id);
  return (
    <TaskForm
      editsState={useStateAcrossLayouts<TaskEdits>(`task/${task.id}`, {})}
      initialDraft={initialDraft}
      opensTyping={false}
      reading={null}
      task={task}
    />
  );
}

/**
 * The page for a new task. Its title is read as it's typed ("call mom
 * tomorrow at 4 for 30m #family") and fills in the fields below. `title` is
 * what the composer had typed, and `without` what was taken off its reading
 * there (`readingWithout`).
 */
export function NewTaskEditor({
  initialDraft,
  title,
  without,
}: {
  initialDraft: TaskDraft;
  title?: string;
  without: ReadonlySet<string>;
}) {
  const editsState = useStateAcrossLayouts<TaskEdits>(
    "task/new",
    title ? { title } : {}
  );
  const reading = useTitleReading({
    title: editsState[0].title ?? "",
    without,
  });
  return (
    <TaskForm
      editsState={editsState}
      initialDraft={initialDraft}
      // With the composer's title, the page is opened for the fields under it.
      opensTyping={!title}
      reading={reading}
      task={null}
    />
  );
}

/** The whole content of the task page. */
function TaskForm({
  editsState,
  initialDraft,
  opensTyping,
  reading,
  task,
}: {
  editsState: [TaskEdits, React.Dispatch<React.SetStateAction<TaskEdits>>];
  initialDraft: TaskDraft;
  /** The page opens with its title focused and the keyboard up. */
  opensTyping: boolean;
  reading: TitleReading | null;
  task: TaskSelectDecoded | null;
}) {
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
    arrangeChecklist,
    toggleDone,
    updateDraft,
  } = useTaskEditor({
    editsState,
    initialDraft,
    onClose: () => guard.back(),
    reading,
    task,
  });

  const guard = useLeaveGuard(hasChanges);
  const leave = guard.leave;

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

  // While the title has the keyboard the tags are on the keyboard's row, and
  // the form has no Tags card to show behind it.
  const [isTitleFocused, setIsTitleFocused] = React.useState(opensTyping);
  function setTitleFocus(focused: boolean) {
    if (focused !== isTitleFocused) {
      animateFormLayout();
      setIsTitleFocused(focused);
    }
  }

  // A day with no time has nothing to alert at, so it has no Alert row.
  const hasStartTime = Boolean(draft.startDate && draft.startTime);
  const defaultLead = useDefaultTaskLead();
  const alertIsOff =
    hasStartTime &&
    defaultLead === null &&
    draft.alert !== null &&
    draft.alert !== "none";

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

  // ⌘Return, as the header's ✓, in the workspace.
  useShortcuts({
    save: () => {
      if (canSave && hasChanges) {
        save();
      }
    },
  });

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
                focusOnOpen={opensTyping}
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
        <FormSection footer={alertIsOff ? TASK_ALERT_OFF_NOTE : undefined}>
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
          {hasStartTime ? (
            <TaskAlertRow
              alert={draft.alert}
              defaultLead={defaultLead}
              onChange={(alert) =>
                updateDraft((current) => ({ ...current, alert }))
              }
            />
          ) : null}
        </FormSection>

        <TaskChecklist
          description={draft.description}
          onArrange={arrangeChecklist}
          onChange={(description) =>
            updateDraft((current) => ({ ...current, description }))
          }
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
      <LeaveButton hasChanges={hasChanges} onPress={leave} />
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
