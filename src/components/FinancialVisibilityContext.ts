import { createContext } from "react";

// Shared by the toolbar and every stock card; hidden until explicitly enabled.
export const FinancialVisibilityContext = createContext(false);
