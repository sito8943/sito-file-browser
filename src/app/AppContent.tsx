import { useCallback } from "react";
import { Routes, Route, useLocation } from "react-router";

import { useStateContext } from "@/shared/providers/StateProvider";
import { hasNativeChrome, isWindowsPlatform } from "@/shared/utils";
import type { UiStyle } from "@/shared/constants";
import { TabBar, useTabsShortcuts } from "@/features/tabs";
import { CaptionButtons } from "@/features/titleBar";
import { useSettings } from "@/features/settings";
import PathBar from "@/features/navigation";
import QuickBar from "@/features/quickbar";

import Volumes from "@/features/volumes";
import Directory, {
  ConflictProvider,
  DirectoryProvider,
  InfoPanel,
} from "@/features/directory";

import { ROUTES } from "./routes";

import "@/styles/components/AppContent.css";

function AppContent() {
  const location = useLocation();
  const { tabs, activeTabId, newTab, closeTab, selectTab } = useStateContext();

  const { settings } = useSettings();
  const onDirectory = location.pathname === ROUTES.directory;
  // The Windows look on Windows drops the system title bar, so the app draws its caption buttons
  // at the end of the tab row (see useNativeChrome).
  const windowsChrome =
    isWindowsPlatform() && hasNativeChrome(settings.uiStyle as UiStyle);

  // Tab keyboard shortcuts live here (always mounted) so Cmd+T works even with the strip hidden.
  const closeActiveTab = useCallback(
    () => closeTab(activeTabId),
    [closeTab, activeTabId],
  );
  const cycleTab = useCallback(
    (direction: number) => {
      const index = tabs.findIndex((tab) => tab.id === activeTabId);
      const next = (index + direction + tabs.length) % tabs.length;
      selectTab(tabs[next].id);
    },
    [tabs, activeTabId, selectTab],
  );
  // Cmd+1..9 → the tab at that 1-based position (no-op if there's no tab there).
  const selectTabBySlot = useCallback(
    (slot: number) => {
      if (tabs[slot]) selectTab(tabs[slot].id);
    },
    [tabs, selectTab],
  );
  useTabsShortcuts({ newTab, closeActiveTab, cycleTab, selectTabBySlot });

  return (
    // The directory state (selection, clipboard, preview…) is shared by the directory view,
    // the QuickBar's quick actions and the info panel, so the provider wraps them all.
    <ConflictProvider>
      <DirectoryProvider>
        <div className="AppContent">
          <TabBar />
          {windowsChrome && <CaptionButtons />}
          <div className="tab_content">
            <PathBar />
            {/* Zoom only applies to the directory view, so the quick bar is hidden on Volumes. */}
            {onDirectory && <QuickBar />}
            <div className="Page">
              <div className="page_main">
                <Routes>
                  <Route path={ROUTES.volumes} element={<Volumes />} />
                  <Route path={ROUTES.directory} element={<Directory />} />
                </Routes>
              </div>
              {onDirectory && <InfoPanel />}
            </div>
          </div>
        </div>
      </DirectoryProvider>
    </ConflictProvider>
  );
}

export default AppContent;
