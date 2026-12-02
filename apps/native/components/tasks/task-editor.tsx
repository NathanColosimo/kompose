import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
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
  TextInput,
  View,
} from "react-native";
import { Temporal } from "temporal-polyfill";
import {
  animateFormLayout,
  FormChip,
  FormDatePicker,
  FormItem,
  FormRow,
  FormSection,
  FormWheel,
  VALUE_FILL,
} from "@/components/form/form";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { TaskLinkRows } from "@/components/tasks/task-link-rows";
import { TaskRepeatRows } from "@/components/tasks/task-repeat-rows";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import type { TaskDraft } from "@/hooks/use-task-editor";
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
              onPress={() => {
                if (!draft.startDate) {
                  updateDraft((current) => ({
                    ...current,
                    startDate: today,
                  }));
                }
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
        {openPicker === "startDate" && draft.startDate ? (
          <>
            <FormDatePicker
              mode="date"
              onChange={(date) =>
                updateDraft((current) => ({
                  ...current,
                  startDate: dateToPlainDate(date),
                }))
              }
              value={plainDateToDate(draft.startDate)}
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
          </>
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
            onPress={() => {
              if (!draft.dueDate) {
                updateDraft((current) => ({
                  ...current,
                  dueDate: current.startDate ?? today,
                }));
              }
              togglePicker("dueDate");
            }}
          >
            {draft.dueDate ? formatDayLabel(draft.dueDate, today) : "None"}
          </FormChip>
        }
      >
        {openPicker === "dueDate" && draft.dueDate ? (
          <>
            <FormDatePicker
              mode="date"
              onChange={(date) =>
                updateDraft((current) => ({
                  ...current,
                  dueDate: dateToPlainDate(date),
                }))
              }
              value={plainDateToDate(draft.dueDate)}
            />
            <ClearButton
              label="Remove due date"
              onPress={() => {
                closePicker();
                updateDraft((current) => ({ ...current, dueDate: null }));
              }}
            />
          </>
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

/**
 * The task editor: the whole content of the task sheet, for a new task
 * (`task` null) or an existing one. See documents/mobile-task-editor.md.
 */
export function TaskEditor({
  initialDraft,
  task,
}: {
  initialDraft: TaskDraft;
  task: TaskSelectDecoded | null;
}) {
  const router = useRouter();
  const timeZone = getSystemTimeZone();
  const today = Temporal.Now.plainDateISO(timeZone);
  const placeholderColor = useColor("textMuted");
  const textColor = useColor("text");
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  const {
    canSave,
    draft,
    hasChanges,
    requestDelete,
    save,
    toggleDone,
    updateDraft,
  } = useTaskEditor({ initialDraft, onClose: () => router.back(), task });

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
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerClassName="gap-5 px-4 pt-2 pb-10"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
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
                // 26pt circle; the padding and slop make the target 44pt.
                hitSlop={{ bottom: 4, left: 12, right: 6, top: 4 }}
                onCheckedChange={toggleDone}
                style={{ paddingVertical: 9 }}
              />
            ) : null}
            <TextInput
              accessibilityLabel="Title"
              autoFocus={!task}
              className="font-sans-medium flex-1 py-2.5 text-[19px]"
              multiline
              onChangeText={(title) =>
                updateDraft((current) => ({ ...current, title }))
              }
              placeholder="Title"
              placeholderTextColor={placeholderColor}
              scrollEnabled={false}
              style={{ color: textColor }}
              submitBehavior="blurAndSubmit"
              value={draft.title}
            />
          </FormItem>
          <FormItem className="px-4">
            <TextInput
              accessibilityLabel="Notes"
              className="min-h-[72px] py-3 font-sans text-base"
              multiline
              onChangeText={(description) =>
                updateDraft((current) => ({ ...current, description }))
              }
              placeholder="Notes"
              placeholderTextColor={placeholderColor}
              scrollEnabled={false}
              style={{ color: textColor, textAlignVertical: "top" }}
              value={draft.description}
            />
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

        {tags.length > 0 ? (
          <FormSection title="Tags">
            <FormItem className="flex-row flex-wrap gap-2 p-3">
              {tags.map((tag) => {
                const selected = draft.tagIds.includes(tag.id);
                return (
                  <TagToggle
                    key={tag.id}
                    onPress={() =>
                      updateDraft((current) => ({
                        ...current,
                        tagIds: selected
                          ? current.tagIds.filter((id) => id !== tag.id)
                          : [...current.tagIds, tag.id],
                      }))
                    }
                    selected={selected}
                    tag={tag}
                  />
                );
              })}
            </FormItem>
          </FormSection>
        ) : null}

        <TaskLinkRows links={draft.links} updateDraft={updateDraft} />

        {task ? (
          <FormSection>
            <FormItem>
              <Pressable
                accessibilityRole="button"
                className="min-h-[52px] items-center justify-center active:opacity-60"
                onPress={requestDelete}
              >
                <Text className="text-destructive text-base">Delete task</Text>
              </Pressable>
            </FormItem>
          </FormSection>
        ) : null}
      </ScrollView>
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
