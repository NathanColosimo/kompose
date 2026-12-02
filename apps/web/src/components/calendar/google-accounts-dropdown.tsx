"use client";

import { pastelizeColor } from "@kompose/google-cal/colors";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import { resolvedVisibleCalendarIdsAtom } from "@kompose/state/atoms/google-data";
import { pluginConnectionsQueryAtom } from "@kompose/state/atoms/plugin-connections";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import {
  isCalendarVisible as isCalendarInSelection,
  toggleCalendarSelection,
  visibleCalendarsAtom,
} from "@kompose/state/atoms/visible-calendars";
import { useGoogleAccounts } from "@kompose/state/hooks/use-google-accounts";
import { useAtomValue, useSetAtom } from "jotai";
import { CalendarRange, ChevronDown, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface GoogleAccount {
  accountId: string;
  id: string;
  providerId: string;
}

interface GoogleAccountsDropdownProps {
  googleAccounts: GoogleAccount[];
  googleCalendars: CalendarWithSource[];
}

export function GoogleAccountsDropdown({
  googleAccounts,
  googleCalendars,
}: GoogleAccountsDropdownProps) {
  const setVisibleCalendars = useSetAtom(visibleCalendarsAtom);
  const resolvedVisibleCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);

  const allCalendarIds = useMemo<CalendarIdentifier[]>(
    () =>
      googleCalendars.map((calendar) => ({
        accountId: calendar.accountId,
        calendarId: calendar.calendar.id,
      })),
    [googleCalendars]
  );

  const accountsQuery = useGoogleAccounts();
  const connectionsQuery = useAtomValue(pluginConnectionsQueryAtom);

  const calendarsByAccount = useMemo(() => {
    const grouped = new Map<string, CalendarWithSource[]>();
    for (const account of googleAccounts) {
      grouped.set(account.accountId, []);
    }
    for (const calendar of googleCalendars) {
      const accountCalendars = grouped.get(calendar.accountId);
      if (accountCalendars) {
        accountCalendars.push(calendar);
      }
    }
    return grouped;
  }, [googleAccounts, googleCalendars]);

  const toggleCalendar = useCallback(
    (accountId: string, calendarId: string) => {
      setVisibleCalendars((prev) =>
        toggleCalendarSelection(prev ?? allCalendarIds, {
          accountId,
          calendarId,
        })
      );
    },
    [allCalendarIds, setVisibleCalendars]
  );

  const isResolvedCalendarVisible = useCallback(
    (accountId: string, calendarId: string) =>
      isCalendarInSelection(resolvedVisibleCalendars, accountId, calendarId),
    [resolvedVisibleCalendars]
  );

  const visibleCount = resolvedVisibleCalendars.length;

  const totalCount = googleCalendars.length;

  if (googleAccounts.length === 0) {
    // Only offer to connect once the account list has actually loaded empty.
    if (!accountsQuery.isSuccess) {
      return null;
    }
    return (
      <Button asChild size="lg" variant="outline">
        <Link href="/dashboard/settings">Connect Google Calendar</Link>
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
          {visibleCount < totalCount ? (
            <span className="text-muted-foreground tabular-nums">
              {visibleCount}/{totalCount}
            </span>
          ) : null}
          <ChevronDown className="text-muted-foreground size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {googleAccounts.map((account, accountIndex) => {
          // A connection's `accountId` is the Better Auth account row.
          const connection = connectionsQuery.data?.find(
            ({ accountId }) => accountId === account.id
          );
          return (
            <AccountCalendarsSection
              account={account}
              calendars={calendarsByAccount.get(account.accountId) ?? []}
              isCalendarVisible={isResolvedCalendarVisible}
              isLastAccount={accountIndex === googleAccounts.length - 1}
              isNameLoading={connectionsQuery.isLoading}
              key={account.accountId}
              name={connection?.email || connection?.name}
              toggleCalendar={toggleCalendar}
            />
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface AccountCalendarsSectionProps {
  account: GoogleAccount;
  calendars: CalendarWithSource[];
  isCalendarVisible: (accountId: string, calendarId: string) => boolean;
  isLastAccount: boolean;
  isNameLoading: boolean;
  /** The account's email, or its name when it has no email. */
  name: string | undefined;
  toggleCalendar: (accountId: string, calendarId: string) => void;
}

function AccountCalendarsSection({
  account,
  calendars,
  isCalendarVisible,
  toggleCalendar,
  isLastAccount,
  isNameLoading,
  name,
}: AccountCalendarsSectionProps) {
  const normalizedPalette = useAtomValue(
    normalizedGoogleColorsAtomFamily(account.accountId)
  );

  const calendarItems = useMemo(
    () =>
      calendars.map((calendar) => {
        const backgroundColor = calendar.calendar.backgroundColor
          ? pastelizeColor(calendar.calendar.backgroundColor)
          : normalizedPalette?.calendar?.[calendar?.calendar.colorId ?? ""]
              ?.background;
        const swatchStyle = backgroundColor
          ? {
              backgroundColor,
              borderColor: backgroundColor,
            }
          : undefined;

        return (
          <DropdownMenuCheckboxItem
            checked={isCalendarVisible(account.accountId, calendar.calendar.id)}
            className="cursor-pointer"
            key={`${account.accountId}-${calendar.calendar.id}`}
            onCheckedChange={() =>
              toggleCalendar(account.accountId, calendar.calendar.id)
            }
            onSelect={(event) => event.preventDefault()}
          >
            <span
              className="mr-2 inline-block size-3 rounded-sm border"
              style={swatchStyle}
            />
            <span className="truncate">{calendar.calendar.summary}</span>
          </DropdownMenuCheckboxItem>
        );
      }),
    [
      account.accountId,
      calendars,
      isCalendarVisible,
      toggleCalendar,
      normalizedPalette,
    ]
  );

  return (
    <div>
      <div className="flex items-center px-2 py-1.5">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">
            {isNameLoading ? (
              <RefreshCw className="inline size-3 animate-spin" />
            ) : (
              name || "Google Account"
            )}
          </span>
        </div>
      </div>

      <div className="ml-3 border-l pl-2">
        {calendarItems}
        {calendars.length === 0 && (
          <span className="text-muted-foreground px-2 py-1.5 text-xs">
            No calendars found
          </span>
        )}
      </div>

      {!isLastAccount && <DropdownMenuSeparator />}
    </div>
  );
}
