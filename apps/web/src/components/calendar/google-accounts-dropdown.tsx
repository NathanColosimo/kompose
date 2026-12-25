"use client";

import { pastelizeColor } from "@kompose/google-cal/colors";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { GoogleAccount } from "@kompose/state/atoms/google-data";
import {
  calendarSelectionAtom,
  googleAccountsLoadedAtom,
} from "@kompose/state/atoms/google-data";
import { useAtom, useAtomValue } from "jotai";
import { CalendarRange, ChevronDown } from "lucide-react";
import Link from "next/link";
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

  // Only offer to connect once the account list has actually loaded empty.
  if (accounts.length === 0 && accountsLoaded) {
    return (
      <Button asChild className="phone:mr-1.5" size="lg" variant="outline">
        <Link href="/dashboard/settings">
          Connect
          <span className="sr-only @md:not-sr-only"> Google Calendar</span>
        </Link>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* On a phone, over the edge of what a touch on the account hits. */}
        <Button className="phone:z-1 gap-1.5" size="lg" variant="ghost">
          {/* A narrow toolbar (below @md) shows an icon, and a dot for hidden
              calendars, so neither moves what's beside it; screen readers
              still get the words. */}
          <span className="relative @md:hidden">
            <CalendarRange aria-hidden className="size-4" />
            {allShown ? null : (
              <span className="bg-foreground ring-background absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2" />
            )}
          </span>
          <span className="sr-only @md:not-sr-only">Calendars</span>
          {allShown ? null : (
            <span className="text-muted-foreground sr-only tabular-nums @md:not-sr-only">
              {visibleCount}/{totalCount}
            </span>
          )}
          <ChevronDown className="text-muted-foreground hidden size-3.5 @md:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {accountsLoaded ? null : (
          <p className="text-muted-foreground px-2 py-1.5 text-xs">
            Loading calendars…
          </p>
        )}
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
          className="mr-2 inline-block size-3 shrink-0 rounded-sm border"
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
