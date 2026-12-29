import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import type { ReadField } from "@kompose/state/reading-without";
import { TASK_TITLE_EXAMPLE } from "@kompose/state/task-reading";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import { formatDayLabel, formatDuration } from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { atom, useAtom, useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import CircleCheck from "lucide-react-native/icons/circle-check";
import Clock from "lucide-react-native/icons/clock";
import Link2 from "lucide-react-native/icons/link-horizontal";
import Repeat from "lucide-react-native/icons/repeat";
import NoteIcon from "lucide-react-native/icons/text-align-start";
import React from "react";
import { Pressable, View } from "react-native";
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
import { newTaskForList } from "@/components/tasks/new-task-link";
import { isTaskCardOpenAtom } from "@/components/tasks/picked-list";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTitleReading } from "@/hooks/use-magic-task";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";
import { newTaskDraft, useTaskEditor } from "@/hooks/use-task-editor";
import { impactHaptic } from "@/lib/haptics";
import { withoutParam } from "@/lib/link-params";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { TAB_SCROLL_EDGE_EFFECTS } from "@/lib/stack-options";
import { formatPlainTime, spokenDuration } from "@/lib/time-format";

const NOTICE_MS = 5000;
/** By this long after the composer opens, its keyboard is up. */
const KEYBOARD_UP_MS = 700;

export interface TaskComposerHandle {
  /**
   * `linked` is what a link asked for: the text to start from, and the task's
   * start and tags in place of the list's.
   */
  open: (linked?: { given: NewTaskGiven; text: string }) => void;
}

interface Chip {
  /** What the tap takes off: a part of the reading, or a tag's ID. */
  field: ReadField | (string & {});
  icon?: LucideIcon;
  label: string;
  spoken?: string;
  tag?: TagSelect;
}

/** The length shows only when it was read: every task has one. */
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
      label: draft.startTime
        ? `${day} ${formatPlainTime(draft.startTime)}`
        : day,
    });
  }
  if (draft.recurrence) {
    chips.push({
      field: "repeat",
      icon: Repeat,
      label: getTaskRecurrenceDisplayText(draft.recurrence),
    });
  }
  if (readMinutes) {
    chips.push({
      field: "duration",
      icon: Clock,
      label: formatDuration(readMinutes),
      spoken: spokenDuration(readMinutes),
    });
  }
  if (draft.dueDate) {
    chips.push({
      field: "due",
      icon: CalendarDays,
      label: `Due ${formatDayLabel(draft.dueDate, today)}`,
    });
  }
  const [link, ...moreLinks] = draft.links;
  if (link) {
    const host = new URL(link.url).hostname;
    chips.push({
      field: "link",
      icon: Link2,
      label: moreLinks.length > 0 ? `${host} +${moreLinks.length}` : host,
    });
  }
  if (draft.description) {
    chips.push({ field: "note", icon: NoteIcon, label: "Note" });
  }
  for (const tag of tags) {
    if (draft.tagIds.includes(tag.id)) {
      chips.push({ field: tag.id, label: tag.name, tag });
    }
  }
  return chips;
}

const linkedGivenAtom = atom<NewTaskGiven | null>(null);
/** What is typed stays for the next open, until it is added. */
const editsAtom = atom<TaskEdits>({});
/** The chips tapped off: parts of the reading, and tags by ID. */
const withoutAtom = atom<ReadonlySet<string>>(new Set<string>());

export function TaskComposer({
  list,
  onShowList,
  ref,
}: {
  list: string;
  onShowList: (list: string) => void;
  ref: React.Ref<TaskComposerHandle>;
}) {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const { tagsQuery } = useTags();
  const { deleteTask } = useTaskMutations();
  const composer = useComposer(isTaskCardOpenAtom);

  const [linkedGiven, setLinkedGiven] = useAtom(linkedGivenAtom);
  const given = linkedGiven ?? newTaskForList(list, today);

  const editsState = useAtom(editsAtom);
  const [{ title = "" }, setEdits] = editsState;
  const [without, setWithout] = useAtom(withoutAtom);
  /** The task just added, when it went to a list that isn't on screen. */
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
      impactHaptic("Light");
      clear();
    },
    onCreate: (task, created) => {
      const notice = addedNotice(task, list, today);
      setAdded(notice && { ...notice, created, title, without });
    },
    reading,
    task: null,
  });

  function clear() {
    setEdits({});
    setWithout(new Set());
  }

  function undo() {
    if (!added) {
      return;
    }
    setEdits({ title: added.title });
    setWithout(added.without);
    setAdded(null);
    added.created
      .then(([task]) => {
        if (task) {
          deleteTask.mutate({
            id: task.id,
            // A task that repeats goes with every time it would have come.
            scope: task.seriesMasterId ? "following" : "this",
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
        if (linked.text) {
          setEdits({ title: linked.text });
          setWithout(new Set());
        } else {
          // A link that brings no text, like a widget's, keeps what is typed
          // and the chips tapped off it, except the start and tags it brings.
          const brought = new Set(["start", ...linked.given.tagIds]);
          setWithout(
            (parts) => new Set([...parts].filter((part) => !brought.has(part)))
          );
        }
      }
      composer.open();
    },
  }));

  function expandedPage() {
    return {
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
        ...withoutParam(without),
      },
      pathname: "/task/new" as const,
    };
  }

  function expand() {
    router.push(expandedPage());
    composer.handOff(clear);
  }

  // The page's first build of a launch took ~150 ms after ⤢ was let go:
  // the slide waited, and the keyboard fell in one frame as it began. Built
  // and taken down once the keyboard is up, the build at press-in is in time.
  const isPageWarm = React.useRef(false);
  React.useEffect(() => {
    if (!composer.isOpen || isPageWarm.current) {
      return;
    }
    const timer = setTimeout(() => {
      if (isPageWarm.current) {
        return;
      }
      isPageWarm.current = true;
      prefetchPage({ pathname: "/task/new" });
      endPagePress();
    }, KEYBOARD_UP_MS);
    return () => clearTimeout(timer);
  }, [composer.isOpen]);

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
      onExpandPressIn={() => {
        isPageWarm.current = true;
        prefetchPage(expandedPage());
      }}
      placeholder={TASK_TITLE_EXAMPLE}
      value={title}
    >
      {/* A row added while the keyboard is up left the tab bar's soft edge
          across the middle of the list until the next scroll. */}
      <Stack.Screen
        options={{
          scrollEdgeEffects: {
            ...TAB_SCROLL_EDGE_EFFECTS,
            bottom: composer.isOpen ? "hidden" : TAB_SCROLL_EDGE_EFFECTS.bottom,
          },
        }}
      />
      <FormTitleReading saved={savedTitle} typed={title}>
        {chips.length > 0 ? (
          <ComposerChips>
            {chips.map((chip) => (
              <ComposerChip
                key={chip.field}
                label={chip.label}
                leading={
                  chip.tag ? (
                    <TagGlyph size={13} tag={chip.tag} />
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
      {added && !title && without.size === 0 ? (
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
