import { useRef, type MouseEvent } from "react";
import { faCirclePlus, faEllipsis } from "@fortawesome/free-solid-svg-icons";

import IconButton from "@/shared/components/elements/IconButton";
import { useKeymap, formatBinding } from "@/shared/keymap";
import { USAGE_PREFIX, usageFeature, useUsage } from "@/shared/usage";
import { classNames } from "@/shared/utils";
import { t } from "@/lang";

import {
  COMMAND_BAR_NEW_ACTIONS,
  COMMAND_STRIP_ACTIONS,
  ENTRY_ACTION,
  ENTRY_ACTIONS,
  isActionVisible,
  omitActions,
  resolveActionIcon,
  type EntryAction,
  type EntryActionSubItem,
} from "../../actions";
import { useContextMenu } from "../../hooks/useContextMenu";
import { useOverflowCount } from "../../hooks/useOverflowCount";
import { useDirectory } from "../../providers/DirectoryProvider";
import EntryContextMenu from "../EntryContextMenu";
import MenuButton from "../MenuButton";

import QuickActionMenu from "./QuickActionMenu";
import type { CommandBarProps } from "./types";
import { omitSlots, overflowMenuIds } from "./utils";

// Windows 11 File Explorer command bar: New ▾ | Cut Copy Paste Rename Delete | Sort ▾ View ▾ | … New
// lists the creating actions; the strip is always drawn, greyed where it does not apply. The other
// actions of the layout (the user's custom ones included) follow as icon buttons while they fit;
// the rest go to the "…" menu, shown only when something overflows.
const CommandBar = ({
  ctx,
  folderCtx,
  hasSelection,
  inTrash,
  actionIds,
  selectedIDs,
  viewMenu,
  items,
}: CommandBarProps) => {
  const { keymap } = useKeymap();
  const { track } = useUsage();
  const { fileOps, setRenamingID, preview, properties } = useDirectory();
  const more = useContextMenu();
  const extrasRef = useRef<HTMLDivElement>(null);

  const runAction = (action: EntryAction, actionCtx = ctx) => {
    track(usageFeature(USAGE_PREFIX.ACTION, action.id));
    void action.run?.(actionCtx);
  };

  // New: plain actions become rows; a submenu action (Create a File) contributes its rows.
  const newItems = COMMAND_BAR_NEW_ACTIONS.flatMap(
    (id): EntryActionSubItem[] => {
      const action = ENTRY_ACTIONS[id];
      if (!isActionVisible(action, folderCtx)) return [];
      if (action.submenu)
        return action.submenu(folderCtx).map((item) => ({
          ...item,
          onClick: item.onClick
            ? () => {
                track(usageFeature(USAGE_PREFIX.ACTION, action.id));
                item.onClick?.();
              }
            : undefined,
        }));
      return [
        {
          key: action.id,
          label: action.label(),
          icon: resolveActionIcon(action, folderCtx),
          onClick: () => runAction(action, folderCtx),
        },
      ];
    },
  );

  const strip = COMMAND_STRIP_ACTIONS.map((id) => {
    const action = ENTRY_ACTIONS[id];
    // Paste drops into the folder being viewed (not inside the Trash); the others act on the
    // selection and only where the layout offers them for it (the Trash offers no Move to Trash).
    const offered =
      id === ENTRY_ACTION.PASTE
        ? !inTrash
        : hasSelection && actionIds.includes(id);
    const applies =
      offered &&
      isActionVisible(action, ctx) &&
      (action.isEnabled ? action.isEnabled(ctx) : true);
    const hotkey =
      action.hotkey ??
      (action.keymapAction
        ? formatBinding(keymap[action.keymapAction])
        : undefined);
    return (
      <IconButton
        key={action.id}
        icon={resolveActionIcon(action, ctx)}
        tooltip={action.label()}
        hotkey={hotkey}
        disabled={!applies}
        onClick={() => runAction(action)}
        // Danger-coloured like the Quick Bar (Move to Trash), see QuickActions.css.
        className={action.color ? `qa_${action.color}` : undefined}
      />
    );
  });

  const sortAction = ENTRY_ACTIONS[ENTRY_ACTION.SORT_BY];
  const extras = omitSlots(items, [
    ...COMMAND_BAR_NEW_ACTIONS,
    ...COMMAND_STRIP_ACTIONS,
  ]);
  const fitting = useOverflowCount(
    extrasRef,
    extras.map((item, index) => item?.key ?? index).join(),
  );
  // A break is kept only between two shown buttons.
  const shown = (index: number) =>
    index < fitting && !(extras[index] === null && index === fitting - 1);
  const overflow = overflowMenuIds(extras.slice(fitting));
  const moreIds = omitActions(overflow.actionIds, []);
  const hasOverflow = moreIds.length > 0 || overflow.customIds.length > 0;

  const openMore = (event: MouseEvent<HTMLButtonElement>) => {
    const anchor = event.currentTarget.getBoundingClientRect();
    more.openAt(anchor.left, anchor.bottom, ctx.elementId, ctx.elementType);
  };

  return (
    <div className="quick_actions command_bar">
      {newItems.length > 0 && (
        <>
          <MenuButton
            icon={faCirclePlus}
            name={t.quickbar.new}
            label={t.quickbar.new}
            items={newItems}
          />
          <span
            className="quick_action_separator"
            role="separator"
            aria-orientation="vertical"
          />
        </>
      )}
      <div className="quick_action_group">{strip}</div>
      <span
        className="quick_action_separator"
        role="separator"
        aria-orientation="vertical"
      />
      <QuickActionMenu
        action={sortAction}
        ctx={folderCtx}
        label={t.quickbar.sort}
      />
      {viewMenu}
      {extras.length > 0 && fitting > 0 && (
        <span
          className="quick_action_separator"
          role="separator"
          aria-orientation="vertical"
        />
      )}
      <div className="command_bar_extras" ref={extrasRef}>
        {extras.map((item, index) =>
          item === null ? (
            <span
              key={`break-${index}`}
              className={classNames(
                "quick_action_separator",
                !shown(index) && "overflowed",
              )}
              role="separator"
              aria-orientation="vertical"
            />
          ) : (
            <span
              key={item.key}
              className={classNames(
                "command_bar_slot",
                !shown(index) && "overflowed",
              )}
              aria-hidden={!shown(index) || undefined}
            >
              {item.node}
            </span>
          ),
        )}
      </div>
      {hasOverflow && (
        <IconButton
          icon={faEllipsis}
          tooltip={t.quickbar.seeMore}
          onClick={openMore}
          aria-expanded={more.visible}
        />
      )}
      <EntryContextMenu
        contextMenuRef={more.ref}
        visible={more.visible}
        onClose={() => more.setVisible(false)}
        actionIds={moreIds}
        customActionIds={overflow.customIds}
        showTags={false}
        elementId={ctx.elementId}
        elementType={ctx.elementType}
        isCurrentDirectory={ctx.isCurrentDirectory}
        inTrash={inTrash}
        selectedIDs={selectedIDs}
        canPaste={ctx.canPaste}
        fileOps={fileOps}
        onStartRename={setRenamingID}
        onPreview={preview.open}
        onProperties={(id, currentDirectory) =>
          hasSelection && selectedIDs.length > 1
            ? properties.openMany(selectedIDs)
            : properties.open(id, currentDirectory)
        }
      />
    </div>
  );
};

export default CommandBar;
