import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { findTags, typedTag } from "@kompose/state/find-tags";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import type { ReadField } from "@kompose/state/reading-without";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import { formatDayLabel, formatDuration } from "@kompose/state/temporal-utils";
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
  Plus,
  Repeat,
} from "lucide-react-native";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import {
  COMPOSER_CHIP,
  Composer,
  ComposerChip,
  ComposerChipFace,
  ComposerChipIcon,
  ComposerChips,
  useComposer,
} from "@/components/composer";
import { FormTitleReading } from "@/components/form/form";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { addedNotice } from "@/components/tasks/added-notice";
import type { NewTaskGiven } from "@/components/tasks/new-task-link";
import { newTaskForList } from "@/components/tasks/new-task-link";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTitleReading } from "@/hooks/use-magic-task";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";
import { newTaskDraft, useTaskEditor } from "@/hooks/use-task-editor";
import { impactHaptic } from "@/lib/haptics";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { formatPlainTime, spokenDuration } from "@/lib/time-format";
import { cn } from "@/lib/utils";

const NOTICE_MS = 5000;
/** By this long after the composer opens, its keyboard is up. */
const KEYBOARD_UP_MS = 700;
const NEW_TAG = "new tag";
const STARTS_WITH_LETTER = /^\p{L}/u;
/** 61 took 27 ms to draw, 20 take 11. The rest are a letter away. */
const TAGS_DRAWN = 20;

export const TASK_TITLE_EXAMPLE = "Call mom tomorrow 4pm 30m";

export interface TaskComposerHandle {
  /**
   * `linked` is what a link asked for: the text to start from, and the task's
   * start and tags in place of the list's.
   */
  open: (linked?: { given: NewTaskGiven; text: string }) => void;
}

interface Chip {
  /** What a tap takes off or adds: a part of the reading, or a tag's ID. */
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

/** The tags a "#" with `name` typed after it can be, and a new one. */
function tagChoicesFor(
  name: string,
  tags: TagSelect[] | undefined,
  tagIds: string[]
): Chip[] {
  const { found, isNew } = findTags(tags, name);
  const chips: Chip[] = found
    .filter((tag) => !tagIds.includes(tag.id))
    .slice(0, TAGS_DRAWN)
    .map((tag) => ({ field: tag.id, label: tag.name, tag }));
  // "#1 priority" stays text.
  if (isNew && STARTS_WITH_LETTER.test(name)) {
    chips.push({ field: NEW_TAG, icon: Plus, label: `New tag ${name}` });
  }
  return chips;
}

function ChipIcon({ chip: { icon, tag } }: { chip: Chip }) {
  return tag ? (
    <TagGlyph className="text-muted-foreground" size={13} tag={tag} />
  ) : (
    icon && <ComposerChipIcon as={icon} />
  );
}

function TagChoices({
  choices,
  isOverChips,
  onPick,
}: {
  choices: Chip[];
  isOverChips: boolean;
  onPick: (field: string) => void;
}) {
  return (
    <ScrollView
      className={cn(
        "-mx-3",
        isOverChips ? "absolute inset-x-0 bottom-0" : "min-w-full grow"
      )}
      contentContainerClassName="gap-2 px-3 pb-1"
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
    >
      {choices.map((chip) => (
        <Pressable
          accessibilityHint="Puts it on the task"
          accessibilityLabel={chip.label}
          accessibilityRole="button"
          className={cn(COMPOSER_CHIP, "max-w-60 active:opacity-60")}
          hitSlop={6}
          key={chip.field}
          onPress={() => onPick(chip.field)}
        >
          <ComposerChipFace
            label={chip.label}
            leading={<ChipIcon chip={chip} />}
          />
        </Pressable>
      ))}
    </ScrollView>
  );
}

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
  const { createTag, tagsQuery } = useTags();
  const { deleteTask } = useTaskMutations();
  const composer = useComposer();

  const [linkedGiven, setLinkedGiven] = React.useState<NewTaskGiven | null>(
    null
  );
  const given = linkedGiven ?? newTaskForList(list, today);

  // What is typed stays for the next open, until it is added.
  const editsState = React.useState<TaskEdits>({});
  const [edits, setEdits] = editsState;
  const { tagIds: pickedTagIds = [], title = "" } = edits;
  /** The chips tapped off: parts of the reading, and tags by ID. */
  const [without, setWithout] = React.useState<ReadonlySet<string>>(new Set());
  /** The task just added, when it went to a list that isn't on screen. */
  const [added, setAdded] = React.useState<{
    created: Promise<{ id: string; seriesMasterId: string | null }[]>;
    edits: TaskEdits;
    label: string;
    list: string;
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
    tagIds: [...new Set([...given.tagIds, ...pickedTagIds])].filter(
      (id) => !without.has(id)
    ),
  });
  const { canSave, draft, save, savedTitle } = useTaskEditor({
    // As edits, the tags picked would keep out the ones read from the title.
    editsState: [{ title }, setEdits],
    initialDraft,
    onClose: () => {
      impactHaptic("Light");
      clear();
    },
    onCreate: (task, created) => {
      const notice = addedNotice(task, list, today);
      setAdded(notice && { ...notice, created, edits, without });
    },
    reading,
    task: null,
  });

  const typed = typedTag(title);
  const choices = typed
    ? tagChoicesFor(typed.name, tagsQuery.data, initialDraft.tagIds)
    : [];
  const before = typed?.before ?? title;

  function pickTag(field: string) {
    let id = field;
    if (typed && field === NEW_TAG) {
      id = uuidv7();
      createTag.mutate({ icon: "Tag", id, name: typed.name });
    }
    setEdits({ tagIds: [...pickedTagIds, id], title: before });
    setWithout((parts) => new Set([...parts].filter((part) => part !== id)));
  }

  function clear() {
    setEdits({});
    setWithout(new Set());
  }

  function undo() {
    if (!added) {
      return;
    }
    setEdits(added.edits);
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
        ...(initialDraft.tagIds.length > 0
          ? { tagId: initialDraft.tagIds.join(",") }
          : {}),
        ...(title ? { title } : {}),
        ...(without.size > 0 ? { without: [...without].join(",") } : {}),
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
        setEdits((current) => ({ ...current, title: text }));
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
      <FormTitleReading
        saved={savedTitle}
        // A tag typed in full is no reason for a line, which would move the box.
        typed={
          savedTitle.toLowerCase() === before.trim().toLowerCase()
            ? before
            : title
        }
      >
        {chips.length > 0 || choices.length > 0 ? (
          <>
            {chips.length > 0 ? (
              <ComposerChips isHidden={choices.length > 0}>
                {chips.map((chip) => (
                  <ComposerChip
                    key={chip.field}
                    label={chip.label}
                    leading={<ChipIcon chip={chip} />}
                    onRemove={() =>
                      setWithout((current) => new Set(current).add(chip.field))
                    }
                    spoken={chip.spoken}
                  />
                ))}
              </ComposerChips>
            ) : null}
            {choices.length > 0 ? (
              <TagChoices
                choices={choices}
                isOverChips={chips.length > 0}
                // Starts at the left again with each letter.
                key={title}
                onPick={pickTag}
              />
            ) : null}
          </>
        ) : null}
      </FormTitleReading>
      {added ? (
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
