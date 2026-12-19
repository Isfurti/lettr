"use client";

import { useEffect, useRef, useState } from "react";
import { ServicesList } from "@/components/services/ServicesList";

/**
 * The "Services" item of the member top bar. It is a button that opens a list of the services. On a computer the list drops under the
 * item; on a phone, where the item is in the bottom bar, it opens above the bar. Escape closes it and puts the focus back on the button; a tap outside or following a link also closes it. A disclosure (aria-expanded), not role="menu": the rows are ordinary links.
 * `showPremium` puts a "Premium" tag on the AI services for a member on the free plan.
 */
export function ServicesNavItem({
  className,
  showPremium,
  children,
}: {
  className: string;
  showPremium: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      onBlur={(e) => {
        // Tabbing out of the button and its list closes it (only when focus lands on something else).
        const to = e.relatedTarget as Node | null;
        if (open && to && !e.currentTarget.contains(to)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "services-menu" : undefined}
        className={className}
        onClick={() => setOpen((o) => !o)}
      >
        {children}
      </button>
      {open && (
        <nav
          id="services-menu"
          aria-label="Services"
          className="fixed z-30 inset-x-3 bottom-[88px] max-h-[65dvh] overflow-y-auto rounded-2xl border border-rule bg-white p-2 text-ink shadow-[0_8px_24px_rgba(4,22,50,0.18)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-3 sm:w-80 sm:max-h-[70dvh]"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) setOpen(false);
          }}
        >
          <ServicesList
            showPremium={showPremium}
            linkClassName="block w-full rounded-xl px-3 py-2.5 min-h-11 text-left text-ink hover:bg-brand-blue-soft"
          />
        </nav>
      )}
    </div>
  );
}
