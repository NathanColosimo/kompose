import type {
  TagSelect,
  UpdateTagInput,
} from "@kompose/api/routers/tag/contract";
import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useTags } from "@kompose/state/hooks/use-tags";
import { nameInitials } from "@kompose/state/initials";
import { replaceEqualDeep } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "better-auth";
import { useAtomValue, useSetAtom } from "jotai";
import {
  LogOut,
  Plus,
  RotateCw,
  Search,
  Settings,
  Tag as TagIcon,
  Trash2,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { TagStylePickerPopover } from "@/components/tags/tag-style-picker";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient } from "@/lib/auth-client";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { sidebarLeftOpenAtom } from "@/state/sidebar";

/** At the bottom of the icon rail, folded or not. */
export function SidebarFooter({ user }: { user?: User }) {
  const open = useAtomValue(sidebarLeftOpenAtom);
  return (
    <div className="flex shrink-0 flex-col items-center gap-1 p-2">
      <UpdatePromptButton />
      {/* Beside the list's title while the sidebar is open. */}
      {open ? null : <SearchButton />}
      <TagsMenu />
      {user ? <UserMenu user={user} /> : <div className="size-8" />}
    </div>
  );
}

export function SearchButton() {
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label="Search"
          className="text-muted-foreground"
          onClick={() => setCommandBarOpen(true)}
          size="icon-lg"
          type="button"
          variant="ghost"
        >
          <Search />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Search or type a command{" "}
        {/* Which of the two "mod+k" is (calendar-hotkeys.tsx). */}
        <Kbd>{navigator.userAgent.includes("Mac") ? "⌘K" : "Ctrl+K"}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

const handleLogout = async () => {
  try {
    const { error } = await authClient.signOut();
    if (error) {
      toast.error(error.message || "Failed to sign out.");
      return;
    }
    // Not left to the dashboard layout: it only learns of the sign-out
    // from a session check, which can fail.
    window.location.replace("/login");
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Failed to sign out.");
  }
};

function UserMenu({ user }: { user: User }) {
  const { theme, setTheme } = useTheme();

  const avatarSrc = user.image || "";

  const initials = user.name
    ? nameInitials(user.name).toUpperCase().slice(0, 2)
    : "?";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account"
        className="ring-offset-background focus-visible:ring-ring mt-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <Avatar className="size-7 cursor-pointer">
          <AvatarImage alt={user.name} src={avatarSrc} />
          <AvatarFallback className="text-xs">{initials}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-56"
        side="right"
        sideOffset={8}
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-2 py-1.5 text-left text-sm">
            <Avatar className="size-8">
              <AvatarImage alt={user.name} src={avatarSrc} />
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{user.name}</span>
              <span className="text-muted-foreground truncate text-xs">
                {user.email}
              </span>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link to="/dashboard/settings">
              <Settings />
              Settings
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground text-xs">
          Theme
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup onValueChange={setTheme} value={theme}>
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            void handleLogout();
          }}
        >
          <LogOut />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TagsMenu() {
  const { tagsQuery, createTag, updateTag, deleteTag } = useTags();
  const tags = tagsQuery.data ?? [];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          aria-label="Tags"
          className="text-muted-foreground"
          size="icon-lg"
          type="button"
          variant="ghost"
        >
          <TagIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-(--radix-popover-content-available-height) w-72 gap-0 p-0"
        data-over-page
        // Radix reads Escape before the name fields do. In a field, the first
        // Escape ends the edit; the next one closes the popover.
        onEscapeKeyDown={(event) => {
          if (event.target instanceof HTMLInputElement) {
            event.preventDefault();
          }
        }}
        side="right"
        sideOffset={8}
      >
        <div className="px-3 pt-3 pb-1">
          <h2 className="text-sm font-medium">Tags</h2>
        </div>

        {tags.length === 0 ? (
          <p className="text-muted-foreground px-3 pb-3 text-xs">
            Group tasks by project or area. Each tag gets its own list in the
            sidebar.
          </p>
        ) : (
          <div className="max-h-60 overflow-y-auto px-1.5 py-0.5">
            {tags.map((tag) => (
              <TagRow
                key={tag.id}
                onDelete={deleteTag.mutateAsync}
                onUpdate={updateTag.mutate}
                tag={tag}
              />
            ))}
          </div>
        )}

        <div className="border-t px-1.5 py-1">
          <CreateTagRow createTag={createTag} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TagRow({
  tag,
  onUpdate,
  onDelete,
}: {
  tag: TagSelect;
  onUpdate: (input: UpdateTagInput) => void;
  onDelete: (id: string) => Promise<unknown>;
}) {
  const [editingName, setEditingName] = useState(false);
  // Unset until it's typed in: the tag may be renamed elsewhere meanwhile.
  const [name, setName] = useState<string>();
  // False only after "No" (or a failed delete), which focuses the bin again.
  const [confirmDelete, setConfirmDelete] = useState<boolean>();
  const [isDeletePending, setIsDeletePending] = useState(false);

  const inputCallbackRef = useCallback((el: HTMLInputElement | null) => {
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  const saveName = () => {
    const trimmed = name?.trim();
    if (trimmed && trimmed !== tag.name) {
      onUpdate({ id: tag.id, name: trimmed });
    }
    setName(undefined);
    setEditingName(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveName();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setName(undefined);
      setEditingName(false);
    }
  };

  const handleDelete = async () => {
    setIsDeletePending(true);
    try {
      await onDelete(tag.id);
    } catch {
      setIsDeletePending(false);
      setConfirmDelete(false);
    }
  };

  if (confirmDelete) {
    return (
      <div className="bg-destructive/10 flex h-8 items-center gap-1.5 rounded-md px-2">
        <span className="text-destructive/80 flex-1 truncate text-xs">
          Delete &ldquo;{tag.name}&rdquo;?
        </span>
        <Button
          disabled={isDeletePending}
          onClick={() => {
            void handleDelete();
          }}
          size="xs"
          type="button"
          variant="destructive"
        >
          {isDeletePending ? "…" : "Yes"}
        </Button>
        {/* Last, where the bin was: a double tap on it deletes nothing. */}
        <Button
          autoFocus
          onClick={() => setConfirmDelete(false)}
          size="xs"
          type="button"
          variant="ghost"
        >
          No
        </Button>
      </div>
    );
  }

  return (
    <div className="group hover:bg-muted/50 flex h-8 items-center gap-1 rounded-md px-1.5 transition-colors duration-100">
      <TagStylePickerPopover
        onChange={(change) => onUpdate({ ...change, id: tag.id })}
        value={tag}
      >
        <Button
          aria-label={`Pick icon and color for tag ${tag.name}`}
          className="text-muted-foreground"
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <TagGlyph className="size-3.5" tag={tag} />
        </Button>
      </TagStylePickerPopover>

      {editingName ? (
        <Input
          aria-label="Tag name"
          className="h-6 flex-1 bg-transparent"
          onBlur={saveName}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={handleKeyDown}
          ref={inputCallbackRef}
          value={name ?? tag.name}
        />
      ) : (
        <button
          className="min-w-0 flex-1 cursor-text truncate px-1 text-left text-sm"
          onClick={() => setEditingName(true)}
          type="button"
        >
          {tag.name}
        </button>
      )}

      <Button
        aria-label={`Delete tag ${tag.name}`}
        autoFocus={confirmDelete === false}
        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive opacity-0 transition-[color,background-color,opacity] duration-100 group-hover:opacity-100 focus-visible:opacity-100"
        // Without a key React keeps this element as "No": the focus wouldn't
        // move, and a screen reader might not say where it is.
        key="delete"
        onClick={() => setConfirmDelete(true)}
        size="icon-sm"
        type="button"
        variant="ghost"
      >
        <Trash2 className="size-3" />
      </Button>
    </div>
  );
}

const EMPTY_TAG: Pick<TagSelect, "color" | "icon" | "name"> = {
  color: null,
  icon: "Tag",
  name: "",
};

function CreateTagRow({
  createTag,
}: {
  createTag: ReturnType<typeof useTags>["createTag"];
}) {
  const [active, setActive] = useState(false);
  const [draft, setDraft] = useState(EMPTY_TAG);

  const updateDraft = (change: Partial<typeof draft>) => {
    setDraft((current) => replaceEqualDeep(current, { ...current, ...change }));
  };

  const handleCreate = () => {
    const name = draft.name.trim();
    if (!name || createTag.isPending) {
      return;
    }
    createTag.mutate(
      { ...draft, name },
      {
        onSuccess: () =>
          setDraft((current) => (current === draft ? EMPTY_TAG : current)),
      }
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleCreate();
    } else if (e.key === "Escape") {
      e.preventDefault();
      updateDraft({ name: "" });
      setActive(false);
    }
  };

  if (!active) {
    return (
      <Button
        className="text-muted-foreground hover:text-foreground w-full justify-start gap-1 px-1.5"
        onClick={() => setActive(true)}
        size="lg"
        type="button"
        variant="ghost"
      >
        <div className="flex size-6 items-center justify-center">
          <Plus className="size-3.5" />
        </div>
        <span className="px-1 text-sm">New tag&hellip;</span>
      </Button>
    );
  }

  return (
    <div className="flex h-8 items-center gap-1 rounded-md px-1.5">
      <TagStylePickerPopover onChange={updateDraft} value={draft}>
        <Button
          aria-label="Pick icon and color for the new tag"
          className="text-muted-foreground"
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <TagGlyph className="size-3.5" tag={draft} />
        </Button>
      </TagStylePickerPopover>

      <Input
        autoFocus
        className="h-6 flex-1 bg-transparent"
        onChange={(e) => updateDraft({ name: e.target.value })}
        onKeyDown={handleKeyDown}
        placeholder="Tag name"
        value={draft.name}
      />
    </div>
  );
}

/** Shown once the desktop app has downloaded an update. */
function UpdatePromptButton() {
  const [readyVersion, setReadyVersion] = useState<string | null>(null);
  useMountEffect(() => {
    if (!isDesktopRuntime()) {
      return;
    }
    const bridge = desktopBridge();
    const unsubscribe = bridge.onUpdateReady(setReadyVersion);
    void bridge.getReadyUpdate().then((version) => {
      if (version) {
        setReadyVersion(version);
      }
    });
    return unsubscribe;
  });

  if (!readyVersion) {
    return null;
  }

  return (
    <AlertDialog>
      <Tooltip>
        <TooltipTrigger asChild>
          <AlertDialogTrigger asChild>
            <Button
              aria-label="Restart to apply update"
              className="relative"
              size="icon-lg"
              type="button"
              variant="ghost"
            >
              <RotateCw />
              <span className="bg-destructive absolute top-1 right-1 size-2 rounded-full" />
            </Button>
          </AlertDialogTrigger>
        </TooltipTrigger>
        <TooltipContent>
          <p>Restart to update to {readyVersion}</p>
        </TooltipContent>
      </Tooltip>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Update ready</AlertDialogTitle>
          <AlertDialogDescription>
            Kompose {readyVersion} has been downloaded. Restart to apply it now,
            or it installs the next time you quit.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Later</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              desktopBridge()
                .installUpdate()
                .catch(() => {
                  toast.error(
                    "Couldn't install the update. Download Kompose again to get it."
                  );
                });
            }}
          >
            Restart now
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
