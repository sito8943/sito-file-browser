import { faChevronRight, faHouse } from "@fortawesome/free-solid-svg-icons";

import Button from "@/shared/components/elements/Button";
import Icon from "@/shared/components/elements/Icon";
import { t } from "@/lang";

import type { CrumbHomeProps } from "./types";

// Windows style: the house that opens File Explorer's address box, standing in for the PathBar's
// Home button. A crumb like the others, so it gets their hover and separator.
const CrumbHome = ({ onHome }: CrumbHomeProps) => (
  <span className="crumb_group">
    <Button
      className="crumb crumb_home"
      aria-label={t.pathbar.home}
      title={t.pathbar.home}
      // Stop propagation so the click never falls through to the edit handler.
      onClick={(event) => {
        event.stopPropagation();
        onHome();
      }}
    >
      <Icon icon={faHouse} />
    </Button>
    <Icon className="crumb_separator" icon={faChevronRight} />
  </span>
);

export default CrumbHome;
