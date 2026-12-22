import Icon from "@/shared/components/elements/Icon";
import Button from "@/shared/components/elements/Button";
import IconButton from "@/shared/components/elements/IconButton";
import { notify, TOAST_TYPE } from "@/shared/toast";
import { USAGE_EVENT, useUsage } from "@/shared/usage";
import { t } from "@/lang";

import { faCopy } from "@fortawesome/free-solid-svg-icons";

import "@/styles/components/LoadErrorNotice.css";

import { LOAD_ERROR_CODE_MIN_ATTEMPTS, LOAD_ERROR_NOTICE } from "./constants";
import type { LoadErrorNoticeProps } from "./types";

// Shown in place of the listing when a folder fails to load: a remote that can't be reached
// (connect refused, auth rejected, host key changed) or a local folder that is gone or unreadable.
// Persistent (unlike a toast) so the folder never looks deceptively empty, with a retry shortcut.
// After a failed retry it also shows the raw error as a copyable code for bug reports.
const LoadErrorNotice = ({ error, retry }: LoadErrorNoticeProps) => {
  const { track } = useUsage();
  const { icon, title } = LOAD_ERROR_NOTICE[error.source];
  const showCode = error.attempts >= LOAD_ERROR_CODE_MIN_ATTEMPTS;

  const copyCode = () => {
    track(USAGE_EVENT.APP.NOTICE_LOAD_ERROR_COPY);
    void navigator.clipboard
      .writeText(error.detail)
      .then(() => notify(t.common.copied, TOAST_TYPE.SUCCESS));
  };

  return (
    <div className="LoadErrorNotice" role="alert">
      <Icon icon={icon} className="load_error_icon" />
      <h2 className="load_error_title">{title}</h2>
      <p className="load_error_description">{error.message}</p>
      <Button onClick={retry}>{t.directory.loadError.retry}</Button>
      {showCode && (
        <div className="load_error_code">
          <span className="load_error_code_label">
            {t.directory.loadError.errorCode}
          </span>
          <code className="load_error_code_value">{error.detail}</code>
          <IconButton
            icon={faCopy}
            tooltip={t.directory.loadError.copyErrorCode}
            onClick={copyCode}
          />
        </div>
      )}
    </div>
  );
};

export default LoadErrorNotice;
