"use client";

import { SessionProvider } from "next-auth/react";
import { BirthDateGate } from "@/components/BirthDateGate";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <BirthDateGate />
    </SessionProvider>
  );
}
