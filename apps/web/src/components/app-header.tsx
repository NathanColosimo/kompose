"use client";

import type {
  CreateTagInput,
  TagSelect,
  UpdateTagInput,
} from "@kompose/api/routers/tag/contract";
import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useAtomValue, useSetAtom } from "jotai";
import {
  LogOut,
  PanelRight,
  Plus,
  RotateCw,
  Search,
  Settings,
  Tag as TagIcon,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { uuidv7 } from "uuidv7";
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
import { cn } from "@/lib/utils";
import { sidebarRightViewAtom, toggleSidebarRightAtom } from "@/state/sidebar";
import { TagGlyph } from "./tags/tag-glyph";
import { TagStylePickerPopover } from "./tags/tag-style-picker";

/** On a phone the bottom bar and the page headers have all this. */
export function AppHeader() {
  return (
    // The whole header drags the window; app-region is inherited, and the
    // index.css rule opts buttons and other controls out.
    <header
      className="bg-background phone:hidden desktop-app:flex flex h-10 shrink-0 items-center border-b px-2"
      data-desktop-drag-region
    >
      <div className="flex w-full items-center">
        {/* Left: macOS traffic-light safe area. */}
        <div className="hidden w-(--window-controls-width) shrink-0 sm:block [[data-desktop-runtime=electron]_&]:block" />

        <div className="flex min-w-0 flex-1 justify-center">
          <SearchButton />
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1 pr-1">
          <UpdatePromptButton />
          <TagsMenu />
          <RightSidebarToggleButton />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

function RightSidebarToggleButton() {
  const view = useAtomValue(sidebarRightViewAtom);
  const toggleRightSidebar = useSetAtom(toggleSidebarRightAtom);
  const isOpen = view !== "closed";

  return (
    <Button
      aria-label="Right sidebar"
      aria-pressed={isOpen}
      className="text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground phone:hidden"
      onClick={() => toggleRightSidebar()}
      size="icon"
      type="button"
      variant="ghost"
    >
      <PanelRight className="size-4" />
    </Button>
  );
}

function SearchButton() {
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);

  return (
    <button
      className={cn(
        "border-border/70 bg-card/60 text-muted-foreground flex h-7 w-full max-w-md min-w-0 items-center gap-2 rounded-md border px-2.5 text-sm transition-colors",
        "hover:border-border hover:bg-card hover:text-foreground"
      )}
      onClick={() => setCommandBarOpen(true)}
      type="button"
    >
      <Search className="size-3.5 shrink-0" />
      <span className="flex-1 truncate text-left">Type a command…</span>
      <Kbd>⌘K</Kbd>
    </button>
  );
}

export function UserMenu() {
  const user = authClient.useSession().data?.user;
  const { push } = useRouter();
  const { theme, setTheme } = useTheme();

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
      toast.error(
        error instanceof Error ? error.message : "Failed to sign out."
      );
    }
  };

  if (!user) {
    return null;
  }
  const avatarSrc = user.image || "";

  const initials = user.name
    ? user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "?";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account"
        className="ring-offset-background focus-visible:ring-ring phone:ml-0 ml-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <Avatar className="size-7 cursor-pointer">
          <AvatarImage alt={user.name} src={avatarSrc} />
          <AvatarFallback className="text-xs">{initials}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" sideOffset={8}>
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
          <DropdownMenuItem onClick={() => push("/dashboard/settings")}>
            <Settings />
            Settings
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
        <DropdownMenuItem onClick={handleLogout}>
          <LogOut />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TagsMenu() {
  const { tagsQuery, createTag, updateTag, deleteTag } = useTags();
  const [open, setOpen] = useState(false);
  const tags = tagsQuery.data ?? [];

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          aria-label="Tags"
          className="text-muted-foreground"
          size="icon"
          type="button"
          variant="ghost"
        >
          <TagIcon className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-72 gap-0 p-0"
        // Radix reads Escape before the name fields do. In a field, the first
        // Escape ends the edit; the next one closes the popover.
        onEscapeKeyDown={(event) => {
          if (event.target instanceof HTMLInputElement) {
            event.preventDefault();
          }
        }}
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
          <div className="max-h-[240px] overflow-y-auto px-1.5 py-0.5">
            {tags.map((tag) => (
              <TagRow
                key={tag.id}
                onDelete={(id) => deleteTag.mutateAsync(id)}
                onUpdate={(input) => updateTag.mutate(input)}
                tag={tag}
              />
            ))}
          </div>
        )}

        <div className="border-t px-1.5 py-1">
          <CreateTagRow
            onCreate={(input) =>
              createTag.mutateAsync({ ...input, id: uuidv7() })
            }
          />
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
  const [name, setName] = useState(tag.name);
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
    const trimmed = name.trim();
    if (trimmed && trimmed !== tag.name) {
      onUpdate({ id: tag.id, name: trimmed });
    } else {
      setName(tag.name);
    }
    setEditingName(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveName();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setName(tag.name);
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
      <div className="bg-destructive/10 phone:h-11 flex h-8 items-center gap-1.5 rounded-md px-2">
        <span className="text-destructive/80 flex-1 truncate text-xs">
          Delete &ldquo;{tag.name}&rdquo;?
        </span>
        <Button
          disabled={isDeletePending}
          onClick={handleDelete}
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
    <div className="group hover:bg-muted/50 phone:h-11 flex h-8 items-center gap-1 rounded-md px-1.5 transition-colors duration-100">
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
          value={name}
        />
      ) : (
        <button
          className="min-w-0 flex-1 cursor-text truncate px-1 text-left text-sm"
          onClick={() => {
            setName(tag.name);
            setEditingName(true);
          }}
          type="button"
        >
          {tag.name}
        </button>
      )}

      <Button
        aria-label={`Delete tag ${tag.name}`}
        autoFocus={confirmDelete === false}
        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive opacity-0 transition-[color,background-color,opacity] duration-100 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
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

const NEW_TAG_STYLE = { color: null, icon: "Tag" } as const;

function CreateTagRow({
  onCreate,
}: {
  onCreate: (input: CreateTagInput) => Promise<unknown>;
}) {
  const [active, setActive] = useState(false);
  const [name, setName] = useState("");
  const [style, setStyle] =
    useState<Pick<TagSelect, "color" | "icon">>(NEW_TAG_STYLE);
  const inputRef = useRef<HTMLInputElement>(null);

  const inputCallbackRef = useCallback((el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (el) {
      el.focus();
    }
  }, []);

  const handleCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      return;
    }
    onCreate({ ...style, name: trimmed }).catch(() => {
      // Back for another try, unless the next one is being typed.
      if (!inputRef.current?.value) {
        setName(trimmed);
        setStyle(style);
      }
    });
    setName("");
    setStyle(NEW_TAG_STYLE);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleCreate();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setName("");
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
    <div className="phone:h-11 flex h-8 items-center gap-1 rounded-md px-1.5">
      <TagStylePickerPopover
        onChange={(change) =>
          setStyle((current) => ({ ...current, ...change }))
        }
        value={style}
      >
        <Button
          aria-label="Pick icon and color for the new tag"
          className="text-muted-foreground"
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <TagGlyph className="size-3.5" tag={style} />
        </Button>
      </TagStylePickerPopover>

      <Input
        className="h-6 flex-1 bg-transparent"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Tag name"
        ref={inputCallbackRef}
        value={name}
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
    bridge.getReadyUpdate().then((version) => {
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
              size="icon"
              type="button"
              variant="ghost"
            >
              <RotateCw className="size-4" />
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
          <AlertDialogAction onClick={() => desktopBridge().installUpdate()}>
            Restart now
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
