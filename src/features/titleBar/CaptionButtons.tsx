import { getCurrentWindow } from "@tauri-apps/api/window";

import Button from "@/shared/components/elements/Button";
import { FluentGlyph } from "@/shared/components/elements/Icon";
import { USAGE_EVENT, useUsage } from "@/shared/usage";
import { t } from "@/lang";

import "@/styles/components/CaptionButtons.css";

import { CAPTION_GLYPH } from "./constants";
import { useWindowMaximized } from "./hooks/useWindowMaximized";

// Minimize / Maximize-Restore / Close for the Windows look on Windows, where the app draws its own
// title bar (tabs in it, as in File Explorer) and the system one is gone (see useNativeChrome).
// Full-height, full-bleed backplates per the Windows title bar guidelines; Close turns red.
const CaptionButtons = () => {
  const maximized = useWindowMaximized();
  const { track } = useUsage();

  const minimize = () => {
    track(USAGE_EVENT.APP.WINDOW_MINIMIZE);
    void getCurrentWindow().minimize();
  };
  const toggleMaximize = () => {
    track(USAGE_EVENT.APP.WINDOW_MAXIMIZE);
    void getCurrentWindow().toggleMaximize();
  };
  const close = () => {
    track(USAGE_EVENT.APP.WINDOW_CLOSE);
    void getCurrentWindow().close();
  };

  return (
    <div className="CaptionButtons">
      <Button
        unstyled
        className="caption_button"
        aria-label={t.titleBar.minimize}
        title={t.titleBar.minimize}
        onClick={minimize}
      >
        <FluentGlyph codePoint={CAPTION_GLYPH.MINIMIZE} />
      </Button>
      <Button
        unstyled
        className="caption_button"
        aria-label={maximized ? t.titleBar.restore : t.titleBar.maximize}
        title={maximized ? t.titleBar.restore : t.titleBar.maximize}
        onClick={toggleMaximize}
      >
        <FluentGlyph
          codePoint={maximized ? CAPTION_GLYPH.RESTORE : CAPTION_GLYPH.MAXIMIZE}
        />
      </Button>
      <Button
        unstyled
        className="caption_button caption_close"
        aria-label={t.titleBar.close}
        title={t.titleBar.close}
        onClick={close}
      >
        <FluentGlyph codePoint={CAPTION_GLYPH.CLOSE} />
      </Button>
    </div>
  );
};

export default CaptionButtons;
