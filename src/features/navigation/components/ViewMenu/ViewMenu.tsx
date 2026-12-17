import {
  faMagnifyingGlassMinus,
  faMagnifyingGlassPlus,
} from "@fortawesome/free-solid-svg-icons";

import { useStateContext } from "@/shared/providers/StateProvider";
import { VIEW_MODE, ZOOM_MAX, ZOOM_MIN } from "@/shared/constants";
import { useKeymap, formatBinding, KEYMAP_ACTION } from "@/shared/keymap";
import { MenuButton, type EntryActionSubItem } from "@/features/directory";
import { t } from "@/lang";

import { VIEW_OPTIONS } from "../../constants";
import { useViewChoice } from "../../hooks/useViewChoice";
import { VIEW_MENU_ZOOM_SEPARATOR } from "./constants";

// Windows command bar "View ▾": the layouts (current one checked) and, below them, zoom in and out,
// standing in for the PathBar's view toggles and the Quick Bar's zoom control. Column view has
// fixed-size rows, so it offers no zoom.
const ViewMenu = () => {
  const { zoom, zoomIn, zoomOut } = useStateContext();
  const { view, chooseView } = useViewChoice();
  const { keymap } = useKeymap();

  const current =
    VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0];

  const items: EntryActionSubItem[] = VIEW_OPTIONS.map(
    ({ value, icon, label }) => ({
      key: value,
      label: label(),
      icon,
      checked: view === value,
      hotkey: formatBinding(keymap[KEYMAP_ACTION.TOGGLE_VIEW]),
      onClick: () => chooseView(value),
    }),
  );
  if (view !== VIEW_MODE.COLUMN)
    items.push(
      { key: VIEW_MENU_ZOOM_SEPARATOR, label: "", isSeparator: true },
      {
        key: KEYMAP_ACTION.ZOOM_IN,
        label: t.quickbar.zoomIn,
        icon: faMagnifyingGlassPlus,
        hotkey: formatBinding(keymap[KEYMAP_ACTION.ZOOM_IN]),
        onClick: zoom < ZOOM_MAX ? zoomIn : undefined,
      },
      {
        key: KEYMAP_ACTION.ZOOM_OUT,
        label: t.quickbar.zoomOut,
        icon: faMagnifyingGlassMinus,
        hotkey: formatBinding(keymap[KEYMAP_ACTION.ZOOM_OUT]),
        onClick: zoom > ZOOM_MIN ? zoomOut : undefined,
      },
    );

  return (
    <MenuButton
      icon={current.icon}
      name={t.quickbar.view}
      label={t.quickbar.view}
      items={items}
    />
  );
};

export default ViewMenu;
