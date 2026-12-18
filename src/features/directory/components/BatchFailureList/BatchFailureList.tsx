import { basename } from "@/shared/utils";

import type { BatchFailureListProps } from "./types";

import "@/styles/components/BatchFailureList.css";

// The failed items of a batch, each with its reason, for the failure-details dialog.
const BatchFailureList = ({ failures }: BatchFailureListProps) => (
  <ul className="batch_failure_list">
    {failures.map((failure) => (
      <li key={failure.path} className="batch_failure_item">
        <span className="batch_failure_name" title={failure.path}>
          {basename(failure.path)}
        </span>
        <span className="batch_failure_reason">{failure.reason}</span>
      </li>
    ))}
  </ul>
);

export default BatchFailureList;
