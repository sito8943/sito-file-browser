import type { RefObject } from "react";
import type { IconProp } from "@fortawesome/fontawesome-svg-core";

import type { EntryKind } from "@/features/directory/constants";

export type FileOps = {
  copy: (targets: string[]) => void;
  copyPath: (targets: string[]) => void;
  cut: (targets: string[]) => void;
  remove: (targets: string[]) => Promise<void>;
  removePermanently: (targets: string[]) => Promise<void>;
  restore: (targets: string[]) => Promise<void>;
  paste: () => Promise<void>;
  compress: (
    targets: string[],
    options: { name: string; level: number },
  ) => Promise<void>;
  extract: (archivePath: string) => Promise<void>;
};

export type EntryContextMenuProps = {
  contextMenuRef: RefObject<HTMLDivElement | null>;
  visible: boolean;
  onClose: () => void;
  // Optional reduced built-in action list for surfaces that reuse the entry menu (e.g. path
  // breadcrumbs). Applicable user-defined actions are appended independently of this list.
  // When omitted, the configured context_menu.toml layout remains the source of truth.
  actionIds?: readonly string[];
  // Only these user-defined actions (by id), for a menu holding part of a toolbar (the Windows
  // command bar's overflow). All applicable ones when omitted.
  customActionIds?: readonly string[];
  // Finder tags belong to directory-entry menus, not reduced menus on navigation surfaces.
  showTags?: boolean;
  elementId: string;
  elementType: EntryKind;
  isCurrentDirectory: boolean;
  // The current folder is the Trash: entries offer Restore / permanent delete, not Move-to-Trash.
  inTrash: boolean;
  selectedIDs: string[];
  canPaste: boolean;
  fileOps: FileOps;
  onStartRename: (id: string) => void;
  onPreview: (id: string) => void;
  onProperties: (id: string, isCurrentDirectory: boolean) => void;
};

export type TagPickerProps = {
  // The entries the menu acts on (the clicked one, or the whole selection).
  targets: string[];
  onClose: () => void;
};

// One icon button of the Windows command strip (see CommandStrip); `run` is absent when disabled.
export type CommandStripItem = {
  id: string;
  label: string;
  icon: IconProp;
  hotkey?: string;
  run?: () => void;
};

export type CommandStripProps = {
  items: CommandStripItem[];
};
