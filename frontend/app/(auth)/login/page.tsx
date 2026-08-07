"use client";
import { Suspense, useState, useRef, useEffect, useCallback } from "react";
import { LogoIcon } from "@/components/brand";
import Button from "@/components/ui/button";
import Input from "@/components/ui/input";
import { toast } from "sonner";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { ArrowRight, Pencil } from "lucide-react";

/**
 * Clerk's v7 flow methods return `{ error }` rather than throwing, and the error
 * carries a stable `code` plus a `longMessage` meant for end users. Prefer the
 * latter; `message` is documented as developer-facing and unstable.
 */
type MaybeClerkError = {
  code?: string;
  longMessage?: string;
  message?: string;
} | null;

function getErrorMessage(error: unknown, fallback: string) {
  const clerkError = error as MaybeClerkError;
  if (clerkError?.longMessage) return clerkError.longMessage;
  if (clerkError?.message) return clerkError.message;

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [step, setStep] = useState<"email" | "otp">("email");
  // Whether the code we sent belongs to a sign-in or a brand new sign-up, which
  // decides how the code has to be verified.
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [isLoading, setIsLoading] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const inviteId = searchParams.get("inviteId");
  const redirectUrl = searchParams.get("redirect");

  const { isLoaded: isSessionLoaded, isSignedIn } = useAuth();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();

  // Redirect to dashboard if already authenticated
  useEffect(() => {
    if (isSessionLoaded && isSignedIn) {
      router.replace(redirectUrl || "/dashboard");
    }
  }, [isSessionLoaded, isSignedIn, redirectUrl, router]);

  // Countdown timer for resend
  useEffect(() => {
    if (resendCountdown > 0) {
      const timer = setTimeout(() => setResendCountdown((c) => c - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCountdown]);

  // Auto-focus first OTP input when step changes
  useEffect(() => {
    if (step === "otp") {
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    }
  }, [step]);

  const handleSendOTP = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!email) return toast.error("Please enter your email address.");
      if (!signIn || !signUp) return;

      setIsLoading(true);
      try {
        const { error: signInError } = await signIn.emailCode.sendCode({
          emailAddress: email,
        });

        if (!signInError) {
          setMode("sign-in");
        } else if (signInError.code === "form_identifier_not_found") {
          // No Clerk account yet — create one, honouring the "one will be
          // created for you" promise on the form.
          const { error: createError } = await signUp.create({
            emailAddress: email,
          });
          if (createError) throw createError;

          const { error: sendError } = await signUp.verifications.sendEmailCode();
          if (sendError) throw sendError;

          setMode("sign-up");
        } else {
          throw signInError;
        }

        setStep("otp");
        setResendCountdown(30);
      } catch (error) {
        toast.error(
          getErrorMessage(error, "An error occurred. Please try again."),
        );
      } finally {
        setIsLoading(false);
      }
    },
    [email, signIn, signUp],
  );

  async function handleVerifyOTP() {
    const code = otp.join("");
    if (code.length !== 6)
      return toast.error("Please enter the full 6-digit code.");
    if (!signIn || !signUp) return;

    setIsLoading(true);
    try {
      const { error: verifyError } =
        mode === "sign-in"
          ? await signIn.emailCode.verifyCode({ code })
          : await signUp.verifications.verifyEmailCode({ code });

      if (verifyError) throw verifyError;

      // finalize() promotes the completed attempt to the active session.
      const { error: finalizeError } =
        mode === "sign-in" ? await signIn.finalize() : await signUp.finalize();

      if (finalizeError) throw finalizeError;

      toast.success("Signed in successfully!");
      router.push(redirectUrl || "/dashboard");
    } catch (error) {
      toast.error(getErrorMessage(error, "Invalid verification code"));
      setOtp(["", "", "", "", "", ""]);
      inputRefs.current[0]?.focus();
    } finally {
      setIsLoading(false);
    }
  }

  function handleResend() {
    if (resendCountdown > 0) return;
    setOtp(["", "", "", "", "", ""]);
    handleSendOTP();
  }

  function handleOTPChange(index: number, value: string) {
    if (!/^\d*$/.test(value)) return;
    const newOtp = [...otp];
    newOtp[index] = value.slice(-1);
    setOtp(newOtp);
    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
    // Auto-submit when all 6 digits are entered
    if (value && index === 5) {
      const code = [...newOtp].join("");
      if (code.length === 6) {
        // Small delay so the last input visually updates first
        setTimeout(() => handleVerifyOTP(), 150);
      }
    }
  }

  function handleOTPKeyDown(index: number, e: React.KeyboardEvent) {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === "Enter") {
      handleVerifyOTP();
    }
  }

  function handleOTPPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, 6);
    if (pasted.length > 0) {
      const newOtp = [...otp];
      for (let i = 0; i < pasted.length; i++) {
        newOtp[i] = pasted[i];
      }
      setOtp(newOtp);
      const focusIndex = Math.min(pasted.length, 5);
      inputRefs.current[focusIndex]?.focus();
      if (pasted.length === 6) {
        setTimeout(() => handleVerifyOTP(), 150);
      }
    }
  }

  function handleEditEmail() {
    setStep("email");
    setOtp(["", "", "", "", "", ""]);
    setResendCountdown(0);
  }

  // ─── Step 2: OTP Verification ───
  if (!isSessionLoaded) {
    return (
      <div className="min-h-screen grid place-items-center bg-background">
        <div className="text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (step === "otp") {
    return (
      <div className="min-h-screen grid place-items-center bg-background p-6">
        <div className="w-full max-w-sm mx-auto text-center">
          <h1 className="text-2xl font-bold text-foreground">
            Check your email
          </h1>
          <p className="text-muted-foreground mt-1">to continue to SMTP INFRA</p>

          <div className="flex items-center justify-center gap-2 mt-2">
            <span className="text-sm text-muted-foreground">{email}</span>
            <button
              onClick={handleEditEmail}
              className="text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Change email"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* OTP Input Boxes */}
          <div className="flex justify-center gap-3 mt-8">
            {otp.map((digit, i) => (
              <input
                key={i}
                ref={(el) => {
                  inputRefs.current[i] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={1}
                value={digit}
                onChange={(e) => handleOTPChange(i, e.target.value)}
                onKeyDown={(e) => handleOTPKeyDown(i, e)}
                onPaste={handleOTPPaste}
                className="w-12 h-14 text-center text-xl font-semibold border-2 border-border rounded-lg bg-background text-foreground focus:border-foreground focus:outline-none transition-colors"
              />
            ))}
          </div>

          {/* Resend */}
          <button
            onClick={handleResend}
            disabled={resendCountdown > 0}
            className="mt-5 text-sm text-primary hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-default"
          >
            {resendCountdown > 0
              ? `Didn't receive a code? Resend (${resendCountdown})`
              : "Didn't receive a code? Resend"}
          </button>

          {/* Continue */}
          <Button
            onClick={handleVerifyOTP}
            disabled={isLoading || otp.join("").length !== 6}
            className="w-full mt-6"
            size="lg"
          >
            {isLoading ? "Verifying..." : "Continue"}
            {!isLoading && <ArrowRight className="h-4 w-4 ml-1" />}
          </Button>
        </div>
      </div>
    );
  }

  // ─── Step 1: Email Entry ───
  return (
    <div className="min-h-screen grid place-items-center bg-background p-6">
      <div className="w-full max-w-sm mx-auto text-center">
        <div className="flex justify-center mb-6">
          <LogoIcon size={56} />
        </div>

        <h1 className="text-2xl font-bold text-foreground">
          Sign in to SMTP INFRA
        </h1>
        <p className="text-muted-foreground mt-1 mb-8">
          Welcome back! Please sign in to continue
        </p>

        {inviteId && (
          <div className="mb-6 p-3 bg-muted border border-border rounded-lg text-sm text-foreground text-left">
            Please sign in to accept the invitation.
          </div>
        )}

        {/* Email Form */}
        <form onSubmit={handleSendOTP} className="text-left">
          <Input
            label="Email address"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email address"
            required
          />
          <Button
            type="submit"
            disabled={isLoading}
            className="w-full mt-4"
            size="lg"
          >
            {isLoading ? "Sending code..." : "Continue"}
            {!isLoading && <ArrowRight className="h-4 w-4 ml-1" />}
          </Button>
        </form>

        <p className="text-sm text-muted-foreground mt-6">
          Don&apos;t have an account? One will be created for you.
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen grid place-items-center bg-background">
          <div className="text-muted-foreground">Loading...</div>
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
