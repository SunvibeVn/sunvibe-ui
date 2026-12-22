"use client";

import { createContext } from "react";
import type { SessionTexts } from "../lib/session-view";

/**
 * How a part of a protected page asks `RequireSession` (which gives it) to leave the page on screen while the session
 * cannot be restored (SV-191). `keep` registers the part and returns the way to take it back; `texts` are the page's
 * session texts. Only `SessionOutageNotice` uses it, so a page is never kept without a notice that says why.
 */
export const KeepPageContext = createContext<{ keep(): () => void; texts: SessionTexts } | null>(null);
