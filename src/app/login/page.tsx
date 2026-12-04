import { Suspense } from "react";
import AuthForm from "@/components/AuthForm";

import type { Metadata } from "next";
export const metadata: Metadata = { title: "Login or Sign up – PlayNora", robots: { index: false, follow: true } };
export default function LoginPage() {
  return <Suspense fallback={null}><AuthForm /></Suspense>;
}
