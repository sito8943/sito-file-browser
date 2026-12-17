import { faCircleInfo } from "@fortawesome/free-solid-svg-icons";

import { useStateContext } from "@/shared/providers/StateProvider";
import IconButton, {
  ICON_BUTTON_SIZE,
  ICON_BUTTON_VARIANT,
} from "@/shared/components/elements/IconButton";
import { useKeymap, formatBinding, KEYMAP_ACTION } from "@/shared/keymap";
import { classNames } from "@/shared/utils";
import { t } from "@/lang";

// Info panel toggle in the PathBar. The Windows style shows none: its shortcut and the Properties
// action still open the panel.
const InfoToggle = () => {
  const { infoPanelOpen, toggleInfoPanel } = useStateContext();
  const { keymap } = useKeymap();

  return (
    <IconButton
      icon={faCircleInfo}
      onClick={toggleInfoPanel}
      variant={ICON_BUTTON_VARIANT.BOXED}
      size={ICON_BUTTON_SIZE.LG}
      tooltip={t.pathbar.toggleInfo}
      hotkey={formatBinding(keymap[KEYMAP_ACTION.TOGGLE_INFO])}
      aria-label={t.pathbar.toggleInfo}
      className={classNames("shadow", "info_toggle", infoPanelOpen && "active")}
    />
  );
};

export default InfoToggle;
