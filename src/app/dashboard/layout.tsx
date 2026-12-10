import type { Metadata } from "next";
import type { ReactNode } from "react";

// dashboard/page.tsx is a client component and cannot export metadata, so the noindex directive lives here.
export const metadata: Metadata = { title: "My Bookings – PlayNora", robots: { index: false, follow: false } };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return children;
}
