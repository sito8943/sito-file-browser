import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";

import type { EntryActionSubItem } from "../../actions";

export type MenuButtonProps = {
  icon: IconDefinition;
  // Accessible name, and the tooltip when the button shows no label.
  name: string;
  // Text shown next to the icon, followed by a chevron (e.g. "Sort"). Icon only when absent.
  label?: string;
  items: EntryActionSubItem[];
  disabled?: boolean;
  className?: string;
};
