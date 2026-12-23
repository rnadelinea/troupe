import { createContext, useContext } from "react";

/** Whether this person may change the open trip. Viewers only look. */
export const CanEdit = createContext(true);
export const useCanEdit = () => useContext(CanEdit);
