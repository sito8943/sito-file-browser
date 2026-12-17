import IconButton, {
  ICON_BUTTON_SIZE,
  ICON_BUTTON_VARIANT,
} from "@/shared/components/elements/IconButton";
import { useKeymap, formatBinding, KEYMAP_ACTION } from "@/shared/keymap";
import { classNames } from "@/shared/utils";

import { VIEW_OPTIONS } from "../../constants";
import { useViewChoice } from "../../hooks/useViewChoice";

// List / grid / column toggles as one group: the mac style draws it as a single segmented pill
// (PathBar.css). The Windows style offers the views in a menu instead (ViewMenu).
const ViewToggles = () => {
  const { view, chooseView } = useViewChoice();
  const { keymap } = useKeymap();

  return (
    <div className="view_toggles">
      {VIEW_OPTIONS.map(({ value, icon, label }) => (
        <IconButton
          key={value}
          icon={icon}
          onClick={() => chooseView(value)}
          variant={ICON_BUTTON_VARIANT.BOXED}
          size={ICON_BUTTON_SIZE.LG}
          tooltip={label()}
          hotkey={formatBinding(keymap[KEYMAP_ACTION.TOGGLE_VIEW])}
          aria-label={label()}
          aria-pressed={view === value}
          className={classNames(
            "shadow",
            "view_toggle",
            view === value && "active",
          )}
        />
      ))}
    </div>
  );
};

export default ViewToggles;
