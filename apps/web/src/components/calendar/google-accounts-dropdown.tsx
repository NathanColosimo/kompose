"use client";

import { pastelizeColor } from "@kompose/google-cal/colors";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { GoogleAccount } from "@kompose/state/atoms/google-data";
import {
  calendarSelectionAtom,
  googleAccountsLoadedAtom,
} from "@kompose/state/atoms/google-data";
import { Link } from "@tanstack/react-router";
import { useAtom, useAtomValue } from "jotai";
import { CalendarRange, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function GoogleAccountsDropdown() {
  const { accounts, allShown, totalCount, visibleCount } = useAtomValue(
    calendarSelectionAtom
  );
  const accountsLoaded = useAtomValue(googleAccountsLoadedAtom);

  if (accounts.length === 0) {
    // Only offer to connect once the account list has actually loaded empty.
    if (!accountsLoaded) {
      return null;
    }
    return (
      <Button asChild size="lg" variant="outline">
        <Link to="/dashboard/settings">Connect Google Calendar</Link>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="gap-1.5" size="lg" variant="ghost">
          {/* A narrow toolbar (below @md) shows an icon, so the button
              doesn't wrap it; the name stays for screen readers. */}
          <CalendarRange aria-hidden className="size-4 @md:hidden" />
          <span className="sr-only @md:not-sr-only">Calendars</span>
          {allShown ? null : (
            <span className="text-muted-foreground tabular-nums">
              {visibleCount}/{totalCount}
            </span>
          )}
          <ChevronDown className="text-muted-foreground size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {accounts.map((account, accountIndex) => (
          <AccountCalendarsSection
            account={account}
            isLastAccount={accountIndex === accounts.length - 1}
            key={account.accountId}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface AccountCalendarsSectionProps {
  account: GoogleAccount;
  isLastAccount: boolean;
}

function AccountCalendarsSection({
  account,
  isLastAccount,
}: AccountCalendarsSectionProps) {
  const [{ calendarsOf, isLoading }, toggle] = useAtom(calendarSelectionAtom);
  const calendars = calendarsOf(account.accountId);
  const normalizedPalette = useAtomValue(
    normalizedGoogleColorsAtomFamily(account.accountId)
  );

  const calendarItems = calendars.map(({ calendar, identifier, shown }) => {
    const backgroundColor = calendar.backgroundColor
      ? pastelizeColor(calendar.backgroundColor)
      : normalizedPalette?.calendar?.[calendar.colorId ?? ""]?.background;
    const swatchStyle = backgroundColor
      ? {
          backgroundColor,
          borderColor: backgroundColor,
        }
      : undefined;

    return (
      <DropdownMenuCheckboxItem
        checked={shown}
        className="cursor-pointer"
        disabled={isLoading}
        key={calendar.id}
        onCheckedChange={() => toggle(identifier)}
        onSelect={(event) => event.preventDefault()}
      >
        <span
          className="mr-2 inline-block size-3 rounded-sm border"
          style={swatchStyle}
        />
        <span className="truncate">{calendar.summary}</span>
      </DropdownMenuCheckboxItem>
    );
  });

  return (
    <div>
      <div className="flex items-center px-2 py-1.5">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">
            {account.email || account.name || "Google Account"}
          </span>
        </div>
      </div>

      <div className="ml-3 border-l pl-2">
        {calendarItems}
        {calendars.length === 0 && (
          <span className="text-muted-foreground px-2 py-1.5 text-xs">
            {isLoading ? "Loading calendars…" : "No calendars found"}
          </span>
        )}
      </div>

      {!isLastAccount && <DropdownMenuSeparator />}
    </div>
  );
}
