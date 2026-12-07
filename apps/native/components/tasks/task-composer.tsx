import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import { formatDuration } from "@kompose/state/temporal-utils";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  CalendarClock,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Clock,
  Link2,
  Text as NoteIcon,
  Repeat,
} from "lucide-react-native";
import React from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import {
  Composer,
  ComposerChip,
  ComposerChipIcon,
  ComposerChips,
  useComposer,
} from "@/components/composer";
import { FormTitleReading } from "@/components/form/form";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { addedNotice } from "@/components/tasks/added-notice";
import type { NewTaskGiven } from "@/components/tasks/new-task-link";
import type { ReadField } from "@/components/tasks/reading-without";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTitleReading } from "@/hooks/use-magic-task";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";
import { newTaskDraft, useTaskEditor } from "@/hooks/use-task-editor";
import {
  formatDayLabel,
  formatPlainTime,
  spokenDuration,
} from "@/lib/time-format";

/** How long the composer says where a task went, unless a key is pressed. */
const NOTICE_MS = 5000;

const PLACEHOLDER = "Call mom tomorrow at 4 for 30m";

export interface TaskComposerHandle {
  /**
   * Shows the composer with its field focused. `linked` is what a link
   * asked for: the text to start from, and the task's start and tags in
   * place of the list's.
   */
  open: (linked?: { given: NewTaskGiven; text: string }) => void;
}

/** One thing a new task will have, which a tap takes off again. */
interface Chip {
  /** What the tap takes off: a part of the reading, or a tag's ID. */
  field: ReadField | (string & {});
  icon?: LucideIcon;
  key: string;
  label: string;
  /** For VoiceOver, when `label` would be read wrongly ("30m" as metres). */
  spoken?: string;
  tag?: TagSelect;
}

/**
 * What `draft` has that the composer shows: its start, repeat, length (when
 * it was read: every task has one), due date, links, note and tags.
 */
function chipsFor({
  draft,
  readMinutes,
  tags,
  today,
}: {
  draft: TaskDraft;
  readMinutes: number | null;
  tags: TagSelect[];
  today: Temporal.PlainDate;
}): Chip[] {
  const chips: Chip[] = [];
  if (draft.startDate) {
    const day = formatDayLabel(draft.startDate, today);
    chips.push({
      field: "start",
      icon: CalendarClock,
      key: "start",
      label: draft.startTime
        ? `${day} ${formatPlainTime(draft.startTime)}`
        : day,
    });
  }
  if (draft.recurrence) {
    chips.push({
      field: "repeat",
      icon: Repeat,
      key: "repeat",
      label: getTaskRecurrenceDisplayText(draft.recurrence),
    });
  }
  if (readMinutes) {
    chips.push({
      field: "duration",
      icon: Clock,
      key: "duration",
      label: formatDuration(readMinutes),
      spoken: spokenDuration(readMinutes),
    });
  }
  if (draft.dueDate) {
    chips.push({
      field: "due",
      icon: CalendarDays,
      key: "due",
      label: `Due ${formatDayLabel(draft.dueDate, today)}`,
    });
  }
  const [link, ...moreLinks] = draft.links;
  if (link) {
    const host = new URL(link.url).hostname;
    chips.push({
      field: "link",
      icon: Link2,
      key: "link",
      label: moreLinks.length > 0 ? `${host} +${moreLinks.length}` : host,
    });
  }
  if (draft.description) {
    chips.push({ field: "note", icon: NoteIcon, key: "note", label: "Note" });
  }
  for (const tag of tags) {
    if (draft.tagIds.includes(tag.id)) {
      chips.push({ field: tag.id, key: tag.id, label: tag.name, tag });
    }
  }
  return chips;
}

/**
 * Where a new task is typed: a card on top of the keyboard, over the Tasks
 * list, that stays open after each task for the next one. It is mounted
 * with the screen and hidden, so opening it builds nothing. See
 * documents/mobile-task-editor.md, "The composer".
 */
export function TaskComposer({
  given: listGiven,
  list,
  onShowList,
  ref,
}: {
  /** What a task added from the list on screen starts with. */
  given: NewTaskGiven;
  /** The list on screen: "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
  /** Puts another list on screen, from the notice that a task went there. */
  onShowList: (list: string) => void;
  ref: React.Ref<TaskComposerHandle>;
}) {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const { tagsQuery } = useTags();
  const { deleteTask } = useTasks();
  const composer = useComposer();

  const [linkedGiven, setLinkedGiven] = React.useState<NewTaskGiven | null>(
    null
  );
  const given = linkedGiven ?? listGiven;

  // What is typed stays for the next open, until it is added.
  const editsState = React.useState<TaskEdits>({});
  const [{ title = "" }, setEdits] = editsState;
  /** The chips tapped off: parts of the reading, and tags by ID. */
  const [without, setWithout] = React.useState<ReadonlySet<string>>(new Set());
  /**
   * The task just added, when it went to a list that isn't on screen: where
   * it went, and what Undo needs to take it back.
   */
  const [added, setAdded] = React.useState<{
    created: Promise<{ id: string; seriesMasterId: string | null }[]>;
    label: string;
    list: string;
    title: string;
    without: ReadonlySet<string>;
  } | null>(null);
  React.useEffect(() => {
    if (!added) {
      return;
    }
    const timer = setTimeout(() => setAdded(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [added]);

  const reading = useTitleReading({
    // The model loads with the first open, not with the Tasks screen.
    isWanted: composer.isOpen,
    title,
    without,
  });
  const initialDraft = newTaskDraft({
    dueDate: null,
    startDate: without.has("start") ? null : given.startDate,
    startTime: without.has("start") ? null : given.startTime,
    tagIds: given.tagIds.filter((id) => !without.has(id)),
  });
  const { canSave, draft, save, savedTitle } = useTaskEditor({
    editsState,
    initialDraft,
    onClose: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      clear();
    },
    onCreate: (task, created) => {
      const notice = addedNotice(task, list, today);
      AccessibilityInfo.announceForAccessibility(
        notice
          ? `Added to ${notice.label}: “${savedTitle}”`
          : `Added “${savedTitle}”`
      );
      setAdded(notice && { ...notice, created, title, without });
    },
    reading,
    task: null,
  });

  function clear() {
    setEdits({});
    setWithout(new Set());
  }

  /** Takes back the task just added, and puts its text in the field again. */
  function undo() {
    if (!added) {
      return;
    }
    setEdits({ title: added.title });
    setWithout(added.without);
    setAdded(null);
    added.created
      .then((tasks) => {
        // A task that repeats goes with every time it would have come.
        const first =
          tasks.find((task) => task.id === task.seriesMasterId) ?? tasks[0];
        if (first) {
          deleteTask.mutate({
            id: first.id,
            scope: first.seriesMasterId ? "following" : "this",
          });
        }
      })
      // The add failed, and said so: there is nothing to take back.
      .catch(() => undefined);
  }

  React.useImperativeHandle(ref, () => ({
    open: (linked) => {
      if (linked) {
        setLinkedGiven(linked.given);
        setEdits({ title: linked.text });
        setWithout(new Set());
      }
      composer.open();
    },
  }));

  /** Hands what is typed, and what was taken off it, to the full page. */
  function expand() {
    router.push({
      params: {
        ...(initialDraft.startDate
          ? { startDate: initialDraft.startDate.toString() }
          : {}),
        ...(initialDraft.startTime
          ? {
              startTime: initialDraft.startTime.toString({
                smallestUnit: "minute",
              }),
            }
          : {}),
        ...(initialDraft.tagIds[0] ? { tagId: initialDraft.tagIds[0] } : {}),
        ...(title ? { title } : {}),
        ...(without.size > 0 ? { without: [...without].join(",") } : {}),
      },
      pathname: "/task/new",
    });
    composer.handOff();
    clear();
  }

  const chips = chipsFor({
    draft,
    readMinutes: reading.parse.task?.durationMinutes ?? null,
    tags: tagsQuery.data ?? [],
    today,
  });

  return (
    <Composer
      addLabel="Add task"
      canAdd={canSave}
      composer={composer}
      fieldLabel="New task"
      onAdd={save}
      onChangeText={(text) => {
        setEdits({ title: text });
        // The next task is being typed.
        setAdded(null);
      }}
      onClosed={() => {
        setLinkedGiven(null);
        setAdded(null);
      }}
      onExpand={expand}
      placeholder={PLACEHOLDER}
      value={title}
    >
      <FormTitleReading saved={savedTitle} typed={title}>
        {chips.length > 0 ? (
          <ComposerChips>
            {chips.map((chip) => (
              <ComposerChip
                key={chip.key}
                label={chip.label}
                leading={
                  chip.tag ? (
                    <TagGlyph
                      className="text-muted-foreground"
                      size={13}
                      tag={chip.tag}
                    />
                  ) : (
                    chip.icon && <ComposerChipIcon as={chip.icon} />
                  )
                }
                onRemove={() =>
                  setWithout((current) => new Set(current).add(chip.field))
                }
                spoken={chip.spoken}
              />
            ))}
          </ComposerChips>
        ) : null}
      </FormTitleReading>
      {added ? (
        // Where the chips were. Undo keeps its width; the place gives way
        // when the two don't fit one line.
        <View className="flex-row items-center gap-3 pt-2 pb-1">
          <Pressable
            accessibilityHint="Shows that list"
            accessibilityLabel={`Added to ${added.label}`}
            accessibilityRole="button"
            className="shrink flex-row items-center gap-1.5 active:opacity-60"
            hitSlop={8}
            onPress={() => onShowList(added.list)}
          >
            <Icon
              as={CircleCheck}
              className="text-muted-foreground"
              size={15}
            />
            <Text
              className="text-muted-foreground shrink text-[14px]"
              numberOfLines={1}
            >
              {added.label}
            </Text>
            <Icon
              as={ChevronRight}
              className="text-muted-foreground"
              size={14}
            />
          </Pressable>
          <View className="flex-1" />
          <Pressable
            accessibilityHint="Takes the task back and puts its text in the field"
            accessibilityRole="button"
            className="active:opacity-60"
            hitSlop={8}
            onPress={undo}
          >
            <Text className="font-sans-medium text-[14px]">Undo</Text>
          </Pressable>
        </View>
      ) : null}
    </Composer>
  );
}
