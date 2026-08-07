"use client";
import { useAuth } from "@clerk/nextjs";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

function AuthLayoutContent({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Pages a signed-in user is still allowed to sit on.
  const isAcceptInvitationPage = pathname?.startsWith("/accept-invitation");
  const isVerifyWithInvitation =
    pathname?.startsWith("/verify") && searchParams.has("inviteId");

  const shouldRedirect =
    isLoaded && isSignedIn && !isAcceptInvitationPage && !isVerifyWithInvitation;

  useEffect(() => {
    if (shouldRedirect) {
      router.push("/dashboard");
    }
  }, [shouldRedirect, router]);

  // Never unmount children while Clerk is still loading — doing so destroys
  // in-progress form state (e.g. the OTP step) when the session revalidates on
  // tab focus.
  if (shouldRedirect) {
    return null;
  }

  return <>{children}</>;
}

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<>{children}</>}>
      <AuthLayoutContent>{children}</AuthLayoutContent>
    </Suspense>
  );
}
