import add from "@/assets/icons/add.xml";
import save from "@/assets/icons/check.xml";
import close from "@/assets/icons/close.xml";
import more from "@/assets/icons/more_vert.xml";
import search from "@/assets/icons/search.xml";
// Types read the other file, which has this one's icons for an iPhone.
import type { BAR_ICONS as SF_SYMBOLS } from "@/lib/bar-icons";

/** Google's Material Symbols (Apache 2.0). */
export const BAR_ICONS = {
  add,
  close,
  more,
  save,
  search,
} satisfies Record<keyof typeof SF_SYMBOLS, number>;
