import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create a free account | Lettr",
  description: "Create a free Lettr account to save and download your resume. AI writing comes with Premium.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
