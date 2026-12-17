import Button from "@/shared/components/elements/Button";
import Icon from "@/shared/components/elements/Icon";

import { COMMAND_STRIP_ROLE } from "./constants";
import type { CommandStripProps } from "./types";

// The row of icon buttons along the top of the Windows 11 context menu (Cut, Copy, Paste, Rename,
// Delete — see COMMAND_STRIP_ACTIONS). Labels live in the tooltip and the accessible name, with the
// shortcut in the tooltip as Explorer shows it. Buttons are not menu items, so arrow keys keep
// walking the list below; Tab reaches them.
export const CommandStrip = ({ items }: CommandStripProps) => (
  <div className="command_strip" role={COMMAND_STRIP_ROLE}>
    {items.map((item) => (
      <Button
        key={item.id}
        unstyled
        className="command_strip_button"
        aria-label={item.label}
        title={item.hotkey ? `${item.label} (${item.hotkey})` : item.label}
        disabled={!item.run}
        onClick={item.run}
      >
        <Icon icon={item.icon} />
      </Button>
    ))}
  </div>
);
