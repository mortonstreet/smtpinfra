"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { LogoIcon } from "@/components/brand";
import Button from "@/components/ui/button";
import Input from "@/components/ui/input";
import { toast } from "sonner";
import { useRouter, useSearchParams } from "next/navigation";
import { useSignInSocial } from "@/hooks/api/useAuth";
import { authClient } from "@/lib/auth-client";
import { ArrowRight, Pencil } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [isLoading, setIsLoading] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const socialSignInMutation = useSignInSocial();

  const inviteId = searchParams.get("inviteId");
  const redirectUrl = searchParams.get("redirect");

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

      setIsLoading(true);
      try {
        const result = await authClient.emailOtp.sendVerificationOtp({
          email,
          type: "sign-in",
        });
        if (result.error) {
          toast.error(result.error.message || "Failed to send verification code");
        } else {
          setStep("otp");
          setResendCountdown(30);
        }
      } catch {
        toast.error("An error occurred. Please try again.");
      } finally {
        setIsLoading(false);
      }
    },
    [email]
  );

  async function handleVerifyOTP() {
    const code = otp.join("");
    if (code.length !== 6) return toast.error("Please enter the full 6-digit code.");

    setIsLoading(true);
    try {
      const result = await authClient.signIn.emailOtp({
        email,
        otp: code,
      });
      if (result.error) {
        toast.error(result.error.message || "Invalid verification code");
        setOtp(["", "", "", "", "", ""]);
        inputRefs.current[0]?.focus();
      } else {
        toast.success("Signed in successfully!");
        if (redirectUrl) {
          router.push(redirectUrl);
        } else {
          router.push("/dashboard");
        }
      }
    } catch {
      toast.error("An error occurred. Please try again.");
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
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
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

  function handleGoogleSignIn() {
    let callbackURL = `${window.location.origin}/dashboard`;
    if (redirectUrl) {
      callbackURL = `${window.location.origin}${redirectUrl}`;
    }
    socialSignInMutation.mutate(
      { provider: "google", callbackURL },
      { onError: () => toast.error("Failed to sign in with Google") }
    );
  }

  function handleEditEmail() {
    setStep("email");
    setOtp(["", "", "", "", "", ""]);
    setResendCountdown(0);
  }

  // ─── Step 2: OTP Verification ───
  if (step === "otp") {
    return (
      <div className="min-h-screen grid place-items-center bg-background p-6">
        <div className="w-full max-w-sm mx-auto text-center">
          <h1 className="text-2xl font-bold text-foreground">Check your email</h1>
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

        <h1 className="text-2xl font-bold text-foreground">Sign in to SMTP INFRA</h1>
        <p className="text-muted-foreground mt-1 mb-8">
          Welcome back! Please sign in to continue
        </p>

        {inviteId && (
          <div className="mb-6 p-3 bg-muted border border-border rounded-lg text-sm text-foreground text-left">
            Please sign in to accept the invitation.
          </div>
        )}

        {/* Google Sign In */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={socialSignInMutation.isPending}
          className="w-full flex items-center justify-center gap-3 px-4 py-3 border-2 border-border rounded-lg hover:bg-muted transition-colors font-medium text-foreground"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
          </svg>
          Continue with Google
        </button>

        {/* Divider */}
        <div className="relative flex items-center py-6">
          <div className="flex-grow border-t border-border" />
          <span className="flex-shrink mx-4 text-sm text-muted-foreground">or</span>
          <div className="flex-grow border-t border-border" />
        </div>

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
          <Button type="submit" disabled={isLoading} className="w-full mt-4" size="lg">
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
