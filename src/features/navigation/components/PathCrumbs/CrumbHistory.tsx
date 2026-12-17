import { faChevronDown } from "@fortawesome/free-solid-svg-icons";

import Button from "@/shared/components/elements/Button";
import Icon from "@/shared/components/elements/Icon";
import { t } from "@/lang";

// Windows style: the chevron at the end of File Explorer's address box. The click is left to bubble
// to the box, which switches to the editable path input; untouched, that input lists the recent
// folders.
const CrumbHistory = () => (
  <Button
    className="crumb crumb_history"
    aria-label={t.pathbar.recentFolders}
    title={t.pathbar.recentFolders}
  >
    <Icon icon={faChevronDown} />
  </Button>
);

export default CrumbHistory;
