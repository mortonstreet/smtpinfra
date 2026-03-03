"use client";
import { useSession } from "@/lib/auth-client";
import { useRouter, usePathname } from "next/navigation";
import { useEffect } from "react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  // Check if user is on a page that allows logged-in users
  const isAcceptInvitationPage = pathname?.startsWith("/accept-invitation");
  const isVerifyWithInvitation = pathname?.startsWith("/verify") && 
    typeof window !== "undefined" && window.location.search.includes("inviteId");

  useEffect(() => {
    // Redirect logged-in users to dashboard unless they're on specific pages
    if (!isPending && session && !isAcceptInvitationPage && !isVerifyWithInvitation) {
      router.push("/dashboard");
    }
  }, [session, isPending, router, isAcceptInvitationPage, isVerifyWithInvitation]);

  // Never unmount children during isPending — doing so destroys in-progress form
  // state (e.g. the OTP step) when better-auth refetches the session on tab focus.
  // Logged-in users will be redirected by the useEffect above once isPending settles.
  if (!isPending && session && !isAcceptInvitationPage && !isVerifyWithInvitation) {
    return null; // Will redirect, so return nothing
  }

  return <>{children}</>;
}
