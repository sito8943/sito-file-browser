import { useStateContext } from "@/shared/providers/StateProvider";
import ZoomControl from "@/shared/components/patterns/ZoomControl";
import {
  UI_STYLE_ATTRIBUTE,
  VIEW_MODE,
  ZOOM_MAX,
  ZOOM_MIN,
} from "@/shared/constants";
import { useKeymap, formatBinding, KEYMAP_ACTION } from "@/shared/keymap";
import { QuickActions } from "@/features/directory";
import { ViewMenu } from "@/features/navigation";
import { useResolvedUiStyle, useSettings } from "@/features/settings";

import "@/styles/components/QuickBar.css";

// Secondary bar under the PathBar. Quick actions on the left; the directory zoom control on
// the right. Column view has fixed-size rows, so it has no zoom to control. The Windows style is
// File Explorer's command bar: the views and zoom go in its View menu (after Sort). The info panel
// keeps its shortcut and the Properties action there.
const QuickBar = () => {
  const { zoom, zoomIn, zoomOut, setZoomTo, view } = useStateContext();
  const { keymap } = useKeymap();
  const { settings } = useSettings();
  const windowsStyle = useResolvedUiStyle() === UI_STYLE_ATTRIBUTE.WINDOWS;

  return (
    <div className="QuickBar">
      <QuickActions
        viewMenu={
          windowsStyle && settings.showToolbarViews ? <ViewMenu /> : undefined
        }
      />
      {!windowsStyle && view !== VIEW_MODE.COLUMN && (
        <ZoomControl
          value={zoom}
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onZoomTo={setZoomTo}
          zoomInHotkey={formatBinding(keymap[KEYMAP_ACTION.ZOOM_IN])}
          zoomOutHotkey={formatBinding(keymap[KEYMAP_ACTION.ZOOM_OUT])}
        />
      )}
    </div>
  );
};

export default QuickBar;
