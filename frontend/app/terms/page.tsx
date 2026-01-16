"use client";

import React from "react";
import Link from "next/link";
import { Logo } from "@/components/brand";
import { ArrowLeft } from "lucide-react";

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 bg-background/80 backdrop-blur-xl border-b border-border">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex justify-between items-center h-16">
            <Link href="/">
              <Logo />
            </Link>
            <Link
              href="/"
              className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </Link>
          </div>
        </div>
      </nav>

      <main className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-8">
          Terms of Service
        </h1>
        <p className="text-muted-foreground mb-8">
          Last updated: January 2026
        </p>

        <div className="prose prose-neutral dark:prose-invert max-w-none space-y-8">
          <section>
            <h2 className="text-xl font-semibold mb-4">
              1. Acceptance of Terms
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              By accessing or using SMTP INFRA (&quot;Service&quot;), you agree to be
              bound by these Terms of Service. If you disagree with any part of
              these terms, you may not access the Service.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              2. Description of Service
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              SMTP INFRA provides enterprise SMTP infrastructure services,
              including server management, IP reputation monitoring, email
              warm-up, campaign sending, and analytics. We reserve the right to
              modify or discontinue the Service at any time with reasonable
              notice.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              3. Account Responsibilities
            </h2>
            <p className="text-muted-foreground leading-relaxed mb-4">
              You are responsible for:
            </p>
            <ul className="list-disc pl-6 text-muted-foreground space-y-2">
              <li>
                Maintaining the confidentiality of your account credentials
              </li>
              <li>All activities that occur under your account</li>
              <li>
                Ensuring your use complies with applicable laws and regulations
              </li>
              <li>Providing accurate and complete registration information</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">4. Acceptable Use</h2>
            <p className="text-muted-foreground leading-relaxed mb-4">
              You agree not to use the Service to:
            </p>
            <ul className="list-disc pl-6 text-muted-foreground space-y-2">
              <li>Send unsolicited bulk email (spam)</li>
              <li>Violate CAN-SPAM, GDPR, or other applicable laws</li>
              <li>
                Transmit malware, viruses, or other malicious code
              </li>
              <li>Harvest email addresses or personal data</li>
              <li>
                Engage in phishing, fraud, or deceptive practices
              </li>
              <li>Interfere with or disrupt the Service</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              5. Email Compliance
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              You must comply with all applicable email regulations, including
              obtaining proper consent from recipients, providing clear
              unsubscribe mechanisms, and accurately identifying yourself as the
              sender. We may suspend accounts that violate email best practices
              or generate excessive complaints.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              6. Payment Terms
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              Subscription fees are billed in advance on a monthly or annual
              basis. All fees are non-refundable except as required by law.
              We may change pricing with 30 days notice. Failure to pay may
              result in service suspension.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              7. Intellectual Property
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              The Service and its original content, features, and functionality
              are owned by SMTP INFRA and are protected by copyright,
              trademark, and other intellectual property laws. You retain
              ownership of content you transmit through the Service.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              8. Limitation of Liability
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              To the maximum extent permitted by law, SMTP INFRA shall not be
              liable for any indirect, incidental, special, consequential, or
              punitive damages, including loss of profits, data, or goodwill,
              arising from your use of the Service. Our total liability shall
              not exceed the fees paid in the twelve months preceding the claim.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              9. Service Level Agreement
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              We strive for 99.9% uptime availability. In the event of
              downtime exceeding this threshold, eligible customers may receive
              service credits as outlined in our SLA documentation.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">10. Termination</h2>
            <p className="text-muted-foreground leading-relaxed">
              We may terminate or suspend your account immediately, without
              prior notice, for conduct that we believe violates these Terms or
              is harmful to other users, us, or third parties. You may
              terminate your account at any time by contacting support.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">11. Governing Law</h2>
            <p className="text-muted-foreground leading-relaxed">
              These Terms shall be governed by and construed in accordance with
              the laws of the State of Delaware, without regard to its conflict
              of law provisions.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">
              12. Changes to Terms
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              We reserve the right to modify these Terms at any time. We will
              provide notice of significant changes by email or through the
              Service. Continued use of the Service after changes constitutes
              acceptance of the new Terms.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-4">13. Contact Us</h2>
            <p className="text-muted-foreground leading-relaxed">
              If you have any questions about these Terms, please contact us
              at legal@smtpinfra.com.
            </p>
          </section>
        </div>
      </main>

      {/* Footer */}
      <footer className="py-12 border-t border-border mt-auto">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <div className="text-sm text-muted-foreground">
              © {new Date().getFullYear()} SMTP INFRA
            </div>
            <div className="flex gap-6 text-sm text-muted-foreground">
              <Link
                href="/privacy"
                className="hover:text-foreground transition-colors"
              >
                Privacy
              </Link>
              <Link
                href="/waitlist"
                className="hover:text-foreground transition-colors"
              >
                Waitlist
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
