import { useEffect, useState } from "react";

export const VIEWS = ["overview", "ask", "signals", "scenarios", "impact", "track", "evaluation", "settings", "records", "method"] as const;
export type View = (typeof VIEWS)[number];

function read(): View {
  const h = window.location.hash.replace(/^#\/?/, "");
  return (VIEWS as readonly string[]).includes(h) ? (h as View) : "overview";
}

/** The current view lives in the address (#/signals), so a view can be linked and reloaded. */
export function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>(read);
  useEffect(() => {
    const on = () => setView(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return [view, (v) => { window.location.hash = `/${v}`; window.scrollTo({ top: 0 }); }];
}
