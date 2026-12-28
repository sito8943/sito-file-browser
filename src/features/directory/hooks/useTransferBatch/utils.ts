import { TRANSFER_CANCELLED_ERROR } from "@/shared/constants";

export const isTransferCancelled = (err: unknown) =>
  String(err) === TRANSFER_CANCELLED_ERROR;
