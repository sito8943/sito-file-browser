import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubmenu,
  SUBMENU_MENU_CLASS,
  menuItemColor,
} from "@/shared/components/patterns/ContextMenu";
import Icon from "@/shared/components/elements/Icon";
import { useStateContext } from "@/shared/providers/StateProvider";
import { extension, resolveUiStyle } from "@/shared/utils";
import { RECENTS, UI_STYLE_ATTRIBUTE, type UiStyle } from "@/shared/constants";
import { useSettings } from "@/features/settings";
import { useKeymap, formatBinding, isMacPlatform } from "@/shared/keymap";
import { customActionIcon } from "@/shared/contextActions";
import {
  USAGE_EVENT,
  USAGE_PREFIX,
  usageFeature,
  useUsage,
} from "@/shared/usage";

import { TagPicker } from "./TagPicker";
import { CommandStrip } from "./CommandStrip";

import {
  ENTRY_ACTIONS,
  ACTION_SEPARATOR,
  resolveActionIds,
  resolveCustomActions,
  isActionVisible,
  resolveActionIcon,
  splitCommandStrip,
  type EntryAction,
  type EntryActionContext,
  type EntryActionId,
} from "../../actions";
import { opensInAppPreview } from "../../constants";
import { useFileTypeExtensions } from "@/shared/formats";
import { useContextMenuLayout } from "../../hooks/useContextMenuLayout";
import { useArchiveActions } from "../../hooks/useArchiveActions";
import { useSevenzipAvailable } from "@/shared/hooks/useSevenzipAvailable";
import { useDirectory } from "../../providers/DirectoryProvider";

import type { CommandStripItem, EntryContextMenuProps } from "./types";

// Right-click menu for the directory: the current directory (empty area), a folder, or a
// file. The visible actions per context come from context_menu.toml (loaded once); each id
// resolves to a predefined action descriptor that owns its label, icon, hotkey and behavior.
const EntryContextMenu = ({
  contextMenuRef,
  visible,
  onClose,
  actionIds: providedActionIds,
  customActionIds,
  showTags = true,
  elementId,
  elementType,
  isCurrentDirectory,
  inTrash,
  selectedIDs,
  canPaste,
  fileOps,
  onStartRename,
  onPreview,
  onProperties,
}: EntryContextMenuProps) => {
  const {
    fs,
    path,
    setPath,
    newTab,
    showHidden,
    toggleShowHidden,
    previewImagesInApp,
    previewMarkdownInApp,
  } = useStateContext();
  const { onCompress, onExtract, onExtractToFolder } =
    useArchiveActions(fileOps);
  const sevenzipAvailable = useSevenzipAvailable();
  const { sort, handleSort, searchActive, focusCreatedEntry } = useDirectory();
  const { keymap } = useKeymap();
  const { track } = useUsage();
  const layout = useContextMenuLayout();
  const fileTypes = useFileTypeExtensions();
  const { settings } = useSettings();

  // Act on the whole selection if the clicked item is part of it, otherwise just that item.
  const targets = selectedIDs.includes(elementId) ? selectedIDs : [elementId];
  const fileExtension = extension(elementId);

  const ctx: EntryActionContext = {
    elementId,
    elementType,
    targets,
    isCurrentDirectory,
    isDispersedView: path === RECENTS || searchActive,
    canPaste,
    fs,
    fileOps,
    setPath,
    openInNewTab: newTab,
    onClose,
    onStartRename,
    onEntryCreated: focusCreatedEntry,
    onPreview,
    onProperties,
    onCompress,
    onExtract,
    onExtractToFolder,
    sevenzipAvailable,
    sort,
    onSort: handleSort,
    showHidden,
    toggleShowHidden,
    opensInAppPreview: opensInAppPreview(
      fileExtension.toLowerCase(),
      fileTypes,
      previewImagesInApp,
      previewMarkdownInApp,
    ),
  };

  const actionIds =
    providedActionIds ??
    resolveActionIds(layout, {
      isCurrentDirectory,
      inTrash,
      elementType,
      extension: fileExtension,
    });
  // Reduced menus (path breadcrumbs) still expose applicable user-defined actions.
  const customActions = resolveCustomActions(layout, {
    isCurrentDirectory,
    inTrash,
    elementType,
    extension: fileExtension,
    elementId,
  }).filter(
    (action) => !customActionIds || customActionIds.includes(action.id),
  );
  const hasVisiblePredefinedActions = actionIds.some((id) => {
    const action = ENTRY_ACTIONS[id as EntryActionId];
    return !!action && isActionVisible(action, ctx);
  });

  // Windows look: clipboard, rename and delete move from the list to the command strip on top, as
  // in the Windows 11 context menu.
  const windowsMenu =
    resolveUiStyle(settings.uiStyle as UiStyle) === UI_STYLE_ATTRIBUTE.WINDOWS;
  const { strip: stripIds, rest: listIds } = windowsMenu
    ? splitCommandStrip(actionIds)
    : { strip: [], rest: actionIds };

  const hotkeyOf = (action: EntryAction) =>
    action.hotkey ??
    (action.keymapAction
      ? formatBinding(keymap[action.keymapAction])
      : undefined);
  // Counted like the list rows; each action closes the menu itself.
  const runner = (action: EntryAction) => {
    const enabled = action.isEnabled ? action.isEnabled(ctx) : true;
    const run = enabled ? action.run : undefined;
    return run
      ? () => {
          track(usageFeature(USAGE_PREFIX.ACTION, action.id));
          void run(ctx);
        }
      : undefined;
  };
  const stripItems: CommandStripItem[] = stripIds.flatMap((id) => {
    const action = ENTRY_ACTIONS[id as EntryActionId];
    if (!action || !isActionVisible(action, ctx)) return [];
    return [
      {
        id: action.id,
        label: action.label(),
        icon: resolveActionIcon(action, ctx),
        hotkey: hotkeyOf(action),
        run: runner(action),
      },
    ];
  });

  // Finder tags: a colour-swatch row at the top, for a real entry (not the empty-directory menu
  // or the Trash). macOS only — tags are a native macOS feature.
  const shouldShowTags =
    showTags && isMacPlatform() && !isCurrentDirectory && !inTrash;

  return (
    <ContextMenu contextMenuVisible={visible} ref={contextMenuRef}>
      {shouldShowTags && (
        <>
          <TagPicker targets={targets} onClose={onClose} />
          <ContextMenuSeparator />
        </>
      )}
      {stripItems.length > 0 && (
        <>
          <CommandStrip items={stripItems} />
          {listIds.length > 0 && <ContextMenuSeparator />}
        </>
      )}
      {listIds.map((id, index) => {
        if (id === ACTION_SEPARATOR)
          return <ContextMenuSeparator key={`separator-${index}`} />;

        const action = ENTRY_ACTIONS[id as EntryActionId];
        if (!action || !isActionVisible(action, ctx)) return null;

        const hotkey = hotkeyOf(action);

        const leading = <Icon icon={resolveActionIcon(action, ctx)} />;

        // Submenu action (e.g. Sort By): its rows own their behavior; picking one closes the menu.
        if (action.submenu)
          return (
            <ContextMenuSubmenu
              key={action.id}
              label={action.label()}
              leading={leading}
              menuClassName={SUBMENU_MENU_CLASS}
            >
              {action.submenu(ctx).map((sub) =>
                sub.isSeparator ? (
                  <ContextMenuSeparator key={sub.key} />
                ) : (
                  <ContextMenuItem
                    key={sub.key}
                    leading={sub.icon ? <Icon icon={sub.icon} /> : undefined}
                    checked={sub.checked}
                    disabled={!sub.onClick}
                    onClick={
                      sub.onClick
                        ? () => {
                            track(usageFeature(USAGE_PREFIX.ACTION, action.id));
                            sub.onClick?.();
                            onClose();
                          }
                        : undefined
                    }
                  >
                    {sub.label}
                  </ContextMenuItem>
                ),
              )}
            </ContextMenuSubmenu>
          );

        const run = runner(action);

        return (
          <ContextMenuItem
            key={action.id}
            leading={leading}
            shortcut={hotkey}
            color={menuItemColor(action.color)}
            checked={action.checked?.(ctx)}
            disabled={!run}
            onClick={run}
          >
            {action.label()}
          </ContextMenuItem>
        );
      })}
      {customActions.length > 0 && hasVisiblePredefinedActions && (
        <ContextMenuSeparator />
      )}
      {customActions.map((action) => (
        <ContextMenuItem
          key={`custom-${action.id}`}
          leading={<Icon icon={customActionIcon(action.icon)} />}
          onClick={() => {
            track(USAGE_EVENT.FILES.CUSTOM_ACTION_RUN);
            onClose();
            void fs.runContextAction(action.id, elementId, targets);
          }}
        >
          {action.label}
        </ContextMenuItem>
      ))}
    </ContextMenu>
  );
};

export default EntryContextMenu;
