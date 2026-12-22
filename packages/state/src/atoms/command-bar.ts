import { atom } from "jotai";
import type { CommandBarItemOpenRequest } from "../task-search-routing";

export const commandBarOpenAtom = atom(false);

/** The matching calendar or sidebar surface consumes this request. */
export const commandBarItemOpenRequestAtom =
  atom<CommandBarItemOpenRequest | null>(null);
