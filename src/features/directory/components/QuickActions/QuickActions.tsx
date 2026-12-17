import { Fragment } from "react";

import { useStateContext } from "@/shared/providers/StateProvider";
import { useKeymap, formatBinding } from "@/shared/keymap";
import IconButton from "@/shared/components/elements/IconButton";
import { extension } from "@/shared/utils";
import {
  RECENTS,
  TRASH_DIR_NAME,
  UI_STYLE_ATTRIBUTE,
} from "@/shared/constants";
import { customActionIcon } from "@/shared/contextActions";
import {
  USAGE_EVENT,
  USAGE_PREFIX,
  usageFeature,
  useUsage,
} from "@/shared/usage";
import { ENTRY_KIND, opensInAppPreview } from "@/features/directory/constants";
import { useFileTypeExtensions } from "@/shared/formats";
import { useResolvedUiStyle } from "@/features/settings";

import { useDirectory } from "../../providers/DirectoryProvider";
import { useContextMenuLayout } from "../../hooks/useContextMenuLayout";
import { useArchiveActions } from "../../hooks/useArchiveActions";
import { useSevenzipAvailable } from "@/shared/hooks/useSevenzipAvailable";
import {
  ENTRY_ACTION,
  ENTRY_ACTIONS,
  ACTION_SEPARATOR,
  resolveActionIds,
  resolveCustomActions,
  isActionVisible,
  resolveActionIcon,
  type EntryActionContext,
  type EntryActionId,
} from "../../actions";

import QuickActionMenu from "./QuickActionMenu";
import CommandBar from "./CommandBar";
import type { QuickActionItem, QuickActionsProps } from "./types";
import { customActionKey, groupQuickActions } from "./utils";

import "@/styles/components/QuickActions.css";

// Quick-actions toolbar (left of the QuickBar): Sort always targets the folder being viewed; the
// remaining context-menu actions target that folder when nothing is selected, or the selection.
// The Windows style lays the same actions out as File Explorer's command bar (CommandBar).
const QuickActions = ({ viewMenu }: QuickActionsProps) => {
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
  const { keymap } = useKeymap();
  const { track } = useUsage();
  const layout = useContextMenuLayout();
  const fileTypes = useFileTypeExtensions();
  const {
    sorted,
    selectedIDs,
    setRenamingID,
    focusCreatedEntry,
    fileOps,
    preview,
    properties,
    searchActive,
    sort,
    handleSort,
  } = useDirectory();
  const { onCompress, onExtract, onExtractToFolder } =
    useArchiveActions(fileOps);
  const sevenzipAvailable = useSevenzipAvailable();
  const windowsStyle = useResolvedUiStyle() === UI_STYLE_ATTRIBUTE.WINDOWS;

  const hasSelection = selectedIDs.length > 0;
  const elementId = hasSelection ? selectedIDs[0] : path;
  const firstEntry = hasSelection
    ? sorted.find((entry) => entry.path === selectedIDs[0])
    : undefined;
  const elementType =
    hasSelection && firstEntry && !firstEntry.metadata.isDir
      ? ENTRY_KIND.FILE
      : ENTRY_KIND.DIRECTORY;
  const isCurrentDirectory = !hasSelection;
  const inTrash = path.endsWith(`/${TRASH_DIR_NAME}`);
  const fileExtension = extension(elementId);

  const ctx: EntryActionContext = {
    elementId,
    elementType,
    targets: hasSelection ? selectedIDs : [path],
    isCurrentDirectory,
    isDispersedView: path === RECENTS || searchActive,
    canPaste: !!fileOps.clipboard,
    fs,
    fileOps,
    setPath,
    openInNewTab: newTab,
    onClose: () => {},
    onStartRename: setRenamingID,
    onEntryCreated: focusCreatedEntry,
    onPreview: preview.open,
    onProperties: properties.open,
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

  // Sort always belongs to the folder being viewed, not to the current selection. Keep its Quick
  // Bar menu available while file/folder actions adapt to whatever the user has selected.
  const sortCtx: EntryActionContext = {
    ...ctx,
    elementId: path,
    elementType: ENTRY_KIND.DIRECTORY,
    targets: [path],
    isCurrentDirectory: true,
    isDispersedView: false,
    opensInAppPreview: false,
  };
  const sortAction = ENTRY_ACTIONS[ENTRY_ACTION.SORT_BY];

  // Keep the context menu's conceptual groups in the Quick Bar. Actions hidden for the current
  // context are removed before separators are normalized, avoiding empty or duplicate dividers.
  // Sort is rendered separately because it always targets the folder being viewed.
  const actionIds = resolveActionIds(layout, {
    isCurrentDirectory,
    inTrash,
    elementType,
    extension: fileExtension,
  }).reduce<string[]>((items, id) => {
    if (id === ENTRY_ACTION.SORT_BY) return items;

    if (id === ACTION_SEPARATOR) {
      if (items.length > 0 && items[items.length - 1] !== ACTION_SEPARATOR)
        items.push(id);
      return items;
    }

    const action = ENTRY_ACTIONS[id as EntryActionId];
    if (
      action &&
      isActionVisible(action, ctx) &&
      (action.submenu || action.run)
    )
      items.push(id);
    return items;
  }, []);

  if (actionIds[actionIds.length - 1] === ACTION_SEPARATOR) actionIds.pop();

  if (path === "") return null;

  const customActionItems: QuickActionItem[] = resolveCustomActions(layout, {
    isCurrentDirectory,
    inTrash,
    elementType,
    extension: fileExtension,
    elementId,
  }).map((action) => ({
    key: customActionKey(action.id),
    node: (
      <IconButton
        key={customActionKey(action.id)}
        icon={customActionIcon(action.icon)}
        tooltip={action.label}
        onClick={() => {
          track(USAGE_EVENT.FILES.CUSTOM_ACTION_RUN);
          void fs.runContextAction(action.id, elementId, ctx.targets);
        }}
      />
    ),
  }));
  // Custom actions form their own group, after Information (or at the end without it).
  const customActionGroup: QuickActionItem[] =
    customActionItems.length > 0 ? [null, ...customActionItems] : [];

  // Every slot in display order (null = group break), then grouped between the breaks.
  const items = actionIds.flatMap((id): QuickActionItem[] => {
    if (id === ACTION_SEPARATOR) return [null];

    const action = ENTRY_ACTIONS[id as EntryActionId];
    if (!action) return [];
    if (action.submenu)
      return [
        {
          key: action.id,
          node: <QuickActionMenu key={action.id} action={action} ctx={ctx} />,
        },
      ];
    if (!action.run) return [];

    const enabled = action.isEnabled ? action.isEnabled(ctx) : true;
    const hotkey =
      action.hotkey ??
      (action.keymapAction
        ? formatBinding(keymap[action.keymapAction])
        : undefined);

    const button: QuickActionItem = {
      key: action.id,
      node: (
        <IconButton
          key={action.id}
          icon={resolveActionIcon(action, ctx)}
          tooltip={action.label()}
          hotkey={hotkey}
          disabled={!enabled}
          onClick={() => {
            track(usageFeature(USAGE_PREFIX.ACTION, action.id));
            void action.run?.(ctx);
          }}
          className={action.color ? `qa_${action.color}` : undefined}
        />
      ),
    };
    return id === ENTRY_ACTION.PROPERTIES
      ? [button, ...customActionGroup]
      : [button];
  });
  // Custom actions remain available when the configured layout omits Information.
  if (!actionIds.includes(ENTRY_ACTION.PROPERTIES))
    items.push(...customActionGroup);

  if (windowsStyle)
    return (
      <CommandBar
        ctx={ctx}
        folderCtx={sortCtx}
        hasSelection={hasSelection}
        inTrash={inTrash}
        actionIds={actionIds}
        selectedIDs={selectedIDs}
        viewMenu={viewMenu}
        items={items}
      />
    );

  return (
    <div className="quick_actions">
      {/* Sito: groups are display:contents, so only the separators show. Mac style: each group is
          one shared pill and the separators are hidden (QuickActions.css). */}
      {groupQuickActions(items).map((group, index) => (
        <Fragment key={group.key}>
          {index > 0 && (
            <span
              className="quick_action_separator"
              role="separator"
              aria-orientation="vertical"
            />
          )}
          <div className="quick_action_group">{group.nodes}</div>
        </Fragment>
      ))}
      <div className="quick_sort">
        <QuickActionMenu
          action={sortAction}
          ctx={sortCtx}
          label={
            sortAction.submenu?.(sortCtx).find((item) => item.key === sort.key)
              ?.label
          }
        />
      </div>
      <span
        className="quick_action_separator"
        role="separator"
        aria-orientation="vertical"
      />
    </div>
  );
};

export default QuickActions;
