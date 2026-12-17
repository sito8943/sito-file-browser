import type { MouseEvent } from "react";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";

import Button from "@/shared/components/elements/Button";
import Icon from "@/shared/components/elements/Icon";
import IconButton from "@/shared/components/elements/IconButton";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  MENU_ROLE,
} from "@/shared/components/patterns/ContextMenu";

import { ENTRY_KIND } from "../../constants";
import { useContextMenu } from "../../hooks/useContextMenu";

import type { MenuButtonProps } from "./types";

// Toolbar button that opens a flat menu of rows anchored under it: the Quick Bar's Sort menu, and
// the Windows command bar's New and View menus. A labelled button shows its text and a chevron.
const MenuButton = ({
  icon,
  name,
  label,
  items,
  disabled,
  className,
}: MenuButtonProps) => {
  const { ref: contextMenuRef, visible, openAt, setVisible } = useContextMenu();

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    const anchor = event.currentTarget.getBoundingClientRect();
    // The rows own their behavior, so the menu targets no entry.
    openAt(anchor.left, anchor.bottom, "", ENTRY_KIND.NONE);
  };

  return (
    <>
      {label ? (
        <Button
          unstyled
          className="quick_action_menu_label"
          onClick={openMenu}
          disabled={disabled}
          aria-label={name}
          aria-haspopup={MENU_ROLE}
          aria-expanded={visible}
        >
          <Icon icon={icon} />
          <span>{label}</span>
          <Icon icon={faChevronDown} />
        </Button>
      ) : (
        <IconButton
          icon={icon}
          tooltip={name}
          onClick={openMenu}
          disabled={disabled}
          aria-haspopup={MENU_ROLE}
          aria-expanded={visible}
          className={className}
        />
      )}
      <ContextMenu contextMenuVisible={visible} ref={contextMenuRef}>
        {items.map((item) =>
          item.isSeparator ? (
            <ContextMenuSeparator key={item.key} />
          ) : (
            <ContextMenuItem
              key={item.key}
              leading={item.icon ? <Icon icon={item.icon} /> : undefined}
              checked={item.checked}
              shortcut={item.hotkey}
              disabled={!item.onClick}
              onClick={
                item.onClick
                  ? () => {
                      item.onClick?.();
                      setVisible(false);
                    }
                  : undefined
              }
            >
              {item.label}
            </ContextMenuItem>
          ),
        )}
      </ContextMenu>
    </>
  );
};

export default MenuButton;
