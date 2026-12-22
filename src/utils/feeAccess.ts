import { createContext, useContext } from 'react';

/** Whether the signed-in person may see fees. Provided once by App; defaults to no. */
export const FeeAccess = createContext(false);
export const useFeeAccess = () => useContext(FeeAccess);
