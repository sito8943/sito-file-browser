import { lazyWhen } from "@/shared/components/patterns/Deferred";

import type { ConflictDialogProps } from "./types";

export default lazyWhen<ConflictDialogProps>(
  () => import("./ConflictDialog"),
  (props) => props.question !== null,
);
export { CONFLICT_CHOICE } from "./constants";
export type {
  ConflictChoice,
  ConflictDialogProps,
  ConflictQuestion,
} from "./types";
