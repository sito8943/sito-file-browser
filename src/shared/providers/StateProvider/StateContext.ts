import { createContext } from "react";

import { initialState } from "./constants";
import type { State } from "./types";

export const StateContext = createContext<State>(initialState);
