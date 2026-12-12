import { useEffect, useState } from "react";

// `flag`, but only once it has stayed true for `delayMs`; it drops back to false the moment
// `flag` does. Lets a loading indicator skip loads that finish before anyone would notice it.
export const useDelayedFlag = (flag: boolean, delayMs: number) => {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!flag) return;
    const timer = setTimeout(() => setElapsed(true), delayMs);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [flag, delayMs]);

  return flag && elapsed;
};
