"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

/**
 * The Filters column. From the desktop width up it is always open; on a phone it sits behind a "Filters" button so the
 * jobs come first. It is a native <details>, so the button opens it without any script; the script only keeps it open
 * on a wide screen (and then the button is hidden). The filters themselves are plain links rendered by the server.
 */
export function CollapsibleFilters({ children, active }: { children: ReactNode; active: number }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const keepOpen = () => {
      if (ref.current && wide.matches) ref.current.open = true;
    };
    keepOpen();
    wide.addEventListener("change", keepOpen);
    return () => wide.removeEventListener("change", keepOpen);
  }, []);
  return (
    <details ref={ref} className="group">
      <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer [@media(scripting:enabled)]:lg:hidden w-full flex items-center justify-between rounded-full border border-[#c9c2b0] bg-white px-4 min-h-11 text-[13px] font-bold">
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          Filters{active > 0 ? ` (${active})` : ""}
        </span>
        <span aria-hidden="true" className="group-open:hidden">+</span>
        <span aria-hidden="true" className="hidden group-open:inline">−</span>
      </summary>
      <div id="job-filters" className="mt-3 lg:mt-0">
        {children}
      </div>
    </details>
  );
}
