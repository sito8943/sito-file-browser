import { useStateContext } from "@/shared/providers/StateProvider";
import type { ViewMode } from "@/shared/constants";
import { useUsage } from "@/shared/usage";

import { VIEW_OPTIONS, VIEW_USAGE_EVENT } from "../../constants";

// User-initiated view changes only (buttons, hotkey); the per-folder view restored on load calls
// setView directly and is not a use of the feature. Re-pressing the active view is no change.
export const useViewChoice = () => {
  const { view, setView } = useStateContext();
  const { track } = useUsage();

  const chooseView = (next: ViewMode) => {
    if (next === view) return;
    track(VIEW_USAGE_EVENT[next]);
    setView(next);
  };

  // The hotkey cycles through the views in toolbar order.
  const switchView = () => {
    const index = VIEW_OPTIONS.findIndex((option) => option.value === view);
    chooseView(VIEW_OPTIONS[(index + 1) % VIEW_OPTIONS.length].value);
  };

  return { view, chooseView, switchView };
};
