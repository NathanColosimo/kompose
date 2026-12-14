import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { readChecklist, withNotes } from "@kompose/state/checklist";
import { useTags } from "@kompose/state/hooks/use-tags";
import {
  formatDayLabel,
  formatDuration,
  getSystemTimeZone,
} from "@kompose/state/temporal-utils";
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
  EditorBar,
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
  titleExampleHint,
  VALUE_FILL,
} from "@/components/form/form";
import { useLeaveGuard } from "@/components/form/leave-guard";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { defaultStartTime } from "@/components/tasks/schedule-days";
import { TaskChecklist } from "@/components/tasks/task-checklist";
import { TASK_TITLE_EXAMPLE } from "@/components/tasks/task-composer";
import { TaskLinkRows } from "@/components/tasks/task-link-rows";
import { TaskRepeatRows } from "@/components/tasks/task-repeat-rows";
import {
  SubtaskParentRow,
  TaskSubtasks,
} from "@/components/tasks/task-subtasks";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTitleReading } from "@/hooks/use-magic-task";
import type {
  TaskDraft,
  TaskEdits,
  TitleReading,
} from "@/hooks/use-task-editor";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { formatPlainTime, spokenDuration } from "@/lib/time-format";
import { cn } from "@/lib/utils";

type OpenPicker = "startDate" | "startTime" | "dueDate" | "duration" | "until";

// 15-minute steps up to a day, plus the task's own when it is off-step (a
// 20-minute task from the web), so the wheel can show it.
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

function addedStartTime(day: Temporal.PlainDate): Temporal.PlainTime {
  return defaultStartTime(
    day,
    Temporal.Now.plainDateTimeISO(getSystemTimeZone())
  );
}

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

/** Stays mounted and fades, so it goes down with a keyboard that is dismissed. */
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
  // A first date brings its "Remove" chip, which the row grows for.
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
      opensTyping={false}
      parentTaskId={task.parentTaskId}
      reading={null}
      task={task}
    />
  );
}

/**
 * `title` is what the composer had typed, and `without` what was taken off
 * its reading there (`readingWithout`).
 */
export function NewTaskEditor({
  initialDraft,
  parentTaskId,
  title,
  without,
}: {
  initialDraft: TaskDraft;
  parentTaskId: string | null;
  title?: string;
  without: ReadonlySet<string>;
}) {
  const editsState = React.useState<TaskEdits>(title ? { title } : {});
  const reading = useTitleReading({
    // A subtask's "at 9am" is on its preset day, inside the parent.
    day: parentTaskId ? initialDraft.startDate : null,
    title: editsState[0].title ?? "",
    without,
  });
  return (
    <TaskForm
      editsState={editsState}
      initialDraft={initialDraft}
      // With the composer's title, the page is opened for the fields under it.
      opensTyping={!title}
      parentTaskId={parentTaskId}
      reading={reading}
      task={null}
    />
  );
}

function TaskForm({
  editsState,
  initialDraft,
  opensTyping,
  parentTaskId,
  reading,
  task,
}: {
  editsState: [TaskEdits, React.Dispatch<React.SetStateAction<TaskEdits>>];
  initialDraft: TaskDraft;
  /** The page opens with its title focused and the keyboard up. */
  opensTyping: boolean;
  parentTaskId: string | null;
  reading: TitleReading | null;
  task: TaskSelectDecoded | null;
}) {
  const timeZone = getSystemTimeZone();
  const today = Temporal.Now.plainDateISO(timeZone);
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  const {
    canNest,
    canRepeat,
    canSave,
    draft,
    hasChanges,
    makeSubtask,
    parent,
    requestDelete,
    save,
    savedTitle,
    scheduleError,
    arrangeChecklist,
    toggleDone,
    updateDraft,
  } = useTaskEditor({
    editsState,
    initialDraft,
    onClose: () => leave(),
    parentTaskId,
    reading,
    task,
  });
  const leave = useLeaveGuard(hasChanges);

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
  // the form has no Tags card.
  const [isTitleFocused, setIsTitleFocused] = React.useState(opensTyping);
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

  const titleExample = task ? undefined : TASK_TITLE_EXAMPLE;
  return (
    <>
      <FormScroll
        heading={(titleLayout) => (
          <View className="flex-row items-start gap-3 px-1">
            {task ? (
              <Checkbox
                accessibilityLabel="Done"
                // Ticking saves, and may ask first: the circle shows the
                // draft until then.
                asks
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
                accessibilityHint={titleExampleHint(titleExample)}
                accessibilityLabel="Title"
                className="font-sans-medium text-[26px]"
                focusOnOpen={opensTyping}
                onBlur={() => setTitleFocus(false)}
                onChangeText={(title) =>
                  updateDraft((current) => ({ ...current, title }))
                }
                onFocus={() => setTitleFocus(true)}
                onLayout={titleLayout}
                placeholder="Task title"
                submitBehavior="blurAndSubmit"
                value={draft.title}
              />
              {/* The tags that were read too: one can be off the end of the
                  row of tags on the keyboard. */}
              <FormTitleReading
                example={titleExample}
                saved={savedTitle}
                typed={draft.title}
              >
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
        )}
        rightButtons={task ? 2 : 1}
        title={savedTitle || draft.title}
      >
        <FormSection footer={scheduleError ?? undefined} footerIsError>
          {parent ? (
            <SubtaskParentRow hasChanges={hasChanges} parent={parent} />
          ) : null}
          <TaskScheduleRows
            closePicker={closePicker}
            draft={draft}
            openPicker={openPicker}
            today={today}
            togglePicker={togglePicker}
            updateDraft={updateDraft}
          />
          {/* A subtask or a parent can't repeat. */}
          {canRepeat ? (
            <TaskRepeatRows
              draft={draft}
              isUntilOpen={openPicker === "until"}
              onToggleUntil={() => togglePicker("until")}
              today={today}
              updateDraft={updateDraft}
            />
          ) : null}
        </FormSection>

        <TaskChecklist
          description={draft.description}
          onArrange={arrangeChecklist}
          onChange={(description) =>
            updateDraft((current) => ({ ...current, description }))
          }
          onMakeSubtask={makeSubtask}
        />

        {task && canNest ? (
          <TaskSubtasks
            // The totals count the length and status being edited.
            parent={{
              ...task,
              durationMinutes: draft.durationMinutes,
              status: draft.status,
            }}
            today={today}
          />
        ) : null}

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
      <EditorBar
        // The done circle works with nothing changed; ✓ has nothing to save.
        canSave={canSave && hasChanges}
        hasChanges={hasChanges}
        name="Task"
        onDelete={task ? requestDelete : undefined}
        onSave={save}
      />
    </>
  );
}
