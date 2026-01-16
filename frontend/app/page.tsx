"use client";

import Link from "next/link";
import React from "react";
import {
  Server,
  Shield,
  Flame,
  Send,
  Globe,
  BarChart3,
  ArrowRight,
  Check,
  Mail,
  Zap,
} from "lucide-react";
import { Logo } from "@/components/brand";
import { BentoGrid, BentoCard } from "@/components/landing/bento-grid";
import { Button } from "@/components/ui/button";
import { env } from "@/lib/config";

const stats = [
  { value: "99.9", suffix: "%", label: "Uptime SLA" },
  { value: "10", suffix: "x", label: "Better Deliverability" },
  { value: "50", suffix: "k+", label: "Emails per Day" },
  { value: "24", suffix: "/7", label: "Monitoring" },
];

const features = [
  {
    icon: Server,
    title: "Server Management",
    description:
      "Real-time monitoring of CPU, memory, disk, and mail queue. SSH access included with every server.",
    span: "2x1" as const,
  },
  {
    icon: Shield,
    title: "IP Reputation",
    description:
      "Continuous blacklist monitoring across 100+ RBLs. Automated alerts and reputation scoring.",
    span: "1x1" as const,
  },
  {
    icon: Flame,
    title: "Warm-up Sequences",
    description:
      "Hybrid seed network with smart volume ramping. Build sender reputation automatically.",
    span: "1x1" as const,
  },
  {
    icon: Send,
    title: "Campaign Sending",
    description:
      "Spintax support, smart IP rotation, and intelligent throttling. Send at scale with confidence.",
    span: "1x2" as const,
  },
  {
    icon: Globe,
    title: "Domain & DNS",
    description:
      "SPF, DKIM, DMARC verification. One-click DNS setup with automated record management.",
    span: "1x1" as const,
  },
  {
    icon: BarChart3,
    title: "Analytics Dashboard",
    description:
      "Track delivery rates, bounces, opens, and clicks. Real-time insights into your email performance.",
    span: "2x1" as const,
  },
];

const steps = [
  {
    number: "01",
    title: "Connect Your Infrastructure",
    description:
      "Provision new servers through our platform or bring your existing SMTP infrastructure. Configure IPs and domains in minutes.",
  },
  {
    number: "02",
    title: "Warm Up Your IPs",
    description:
      "Our automated warm-up sequences gradually build sender reputation using our hybrid seed network. No manual work required.",
  },
  {
    number: "03",
    title: "Send With Confidence",
    description:
      "Launch campaigns with smart distribution across your IPs. Monitor everything in real-time from a single dashboard.",
  },
];

const benefits = [
  "Dedicated IP addresses",
  "99.9% uptime guarantee",
  "Real-time monitoring",
  "Automated warm-up",
  "Blacklist protection",
  "24/7 support",
];

export default function Home() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 bg-background/95 backdrop-blur-sm border-b border-border">
        <div className="max-w-6xl mx-auto px-6">
          <div className="flex justify-between items-center h-16">
            <Logo />
            <div className="flex items-center gap-3">
              <a
                href={`${env.APP_URL}/login`}
                className="px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                Sign in
              </a>
              <Link href="/waitlist">
                <Button size="default">Get Started</Button>
              </Link>
            </div>
          </div>
        </div>
      </nav>

      <main>
        {/* Hero Section */}
        <section className="py-20 md:py-28">
          <div className="max-w-6xl mx-auto px-6">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-primary/10 text-primary mb-6">
                <Mail className="w-3.5 h-3.5" />
                Enterprise SMTP Infrastructure
              </div>

              <h1 className="text-4xl md:text-5xl lg:text-6xl font-semibold tracking-tight text-foreground mb-6 leading-[1.1]">
                SMTP infrastructure
                <br />
                <span className="text-primary">built for deliverability</span>
              </h1>

              <p className="text-lg text-muted-foreground max-w-xl mb-8 leading-relaxed">
                Managed servers, IP reputation monitoring, automated warm-up,
                and intelligent campaign distribution. Everything you need to
                send email at scale.
              </p>

              <div className="flex flex-col sm:flex-row gap-3">
                <Link href="/waitlist">
                  <Button size="lg" className="w-full sm:w-auto">
                    Join the Waitlist
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                </Link>
                <Link href="#features">
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full sm:w-auto"
                  >
                    See Features
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Stats Section */}
        <section className="py-16 border-y border-border bg-muted/50">
          <div className="max-w-6xl mx-auto px-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
              {stats.map((stat, i) => (
                <div key={i} className="text-center">
                  <div className="text-3xl md:text-4xl font-semibold text-foreground mb-1">
                    {stat.value}
                    <span className="text-primary">{stat.suffix}</span>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-20 md:py-24">
          <div className="max-w-6xl mx-auto px-6">
            <div className="text-center mb-14">
              <h2 className="text-2xl md:text-3xl font-semibold tracking-tight mb-3">
                Everything you need to send email
              </h2>
              <p className="text-muted-foreground max-w-lg mx-auto">
                Complete SMTP infrastructure with reputation management, warm-up
                sequences, and comprehensive analytics.
              </p>
            </div>

            <BentoGrid>
              {features.map((feature, i) => (
                <BentoCard
                  key={i}
                  icon={<feature.icon className="w-5 h-5" />}
                  title={feature.title}
                  description={feature.description}
                  span={feature.span}
                />
              ))}
            </BentoGrid>
          </div>
        </section>

        {/* How It Works Section */}
        <section className="py-20 md:py-24 bg-muted/30 border-y border-border">
          <div className="max-w-6xl mx-auto px-6">
            <div className="text-center mb-14">
              <h2 className="text-2xl md:text-3xl font-semibold tracking-tight mb-3">
                Get started in three steps
              </h2>
              <p className="text-muted-foreground max-w-lg mx-auto">
                From zero to sending in minutes. Our platform handles the
                complexity so you can focus on results.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {steps.map((step, i) => (
                <div
                  key={i}
                  className="relative p-6 rounded-xl border border-border bg-background"
                >
                  <div className="text-5xl font-semibold text-border mb-4">
                    {step.number}
                  </div>
                  <h3 className="text-lg font-medium mb-2">{step.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Benefits Section */}
        <section className="py-20 md:py-24">
          <div className="max-w-6xl mx-auto px-6">
            <div className="grid md:grid-cols-2 gap-12 items-center">
              <div>
                <h2 className="text-2xl md:text-3xl font-semibold tracking-tight mb-4">
                  Built for teams that take
                  <br />
                  deliverability seriously
                </h2>
                <p className="text-muted-foreground mb-8 leading-relaxed">
                  Whether you&apos;re sending transactional emails or running
                  outreach campaigns, our infrastructure ensures your messages
                  reach the inbox.
                </p>

                <div className="grid grid-cols-2 gap-3">
                  {benefits.map((benefit, i) => (
                    <div key={i} className="flex items-center gap-2 text-sm">
                      <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                        <Check className="w-3 h-3 text-primary" />
                      </div>
                      <span className="text-muted-foreground">{benefit}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="relative">
                <div className="p-6 rounded-xl border border-border bg-background">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                      <Zap className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <div className="font-medium text-sm">Server Status</div>
                      <div className="text-xs text-muted-foreground">
                        All systems operational
                      </div>
                    </div>
                    <div className="ml-auto flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-green-500"></div>
                      <span className="text-xs text-green-600 font-medium">
                        Healthy
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {[
                      { label: "CPU", value: 23 },
                      { label: "Memory", value: 45 },
                      { label: "Queue", value: 12 },
                    ].map((metric) => (
                      <div key={metric.label}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-muted-foreground">
                            {metric.label}
                          </span>
                          <span className="font-medium">{metric.value}%</span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full transition-all duration-500"
                            style={{ width: `${metric.value}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="py-20 md:py-24 bg-muted/30 border-t border-border">
          <div className="max-w-3xl mx-auto px-6 text-center">
            <h2 className="text-2xl md:text-3xl font-semibold tracking-tight mb-4">
              Ready to improve your deliverability?
            </h2>
            <p className="text-muted-foreground mb-8 max-w-lg mx-auto">
              Join the waitlist for early access to enterprise SMTP
              infrastructure that actually delivers.
            </p>
            <Link href="/waitlist">
              <Button size="lg">
                Join the Waitlist
                <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </Link>
          </div>
        </section>

        {/* Footer */}
        <footer className="py-10 border-t border-border">
          <div className="max-w-6xl mx-auto px-6">
            <div className="flex flex-col md:flex-row justify-between items-center gap-6">
              <div className="flex flex-col items-center md:items-start gap-3">
                <Logo height={28} />
                <div className="text-sm text-muted-foreground">
                  © {new Date().getFullYear()} SMTP INFRA. All rights reserved.
                </div>
              </div>
              <div className="flex gap-6 text-sm text-muted-foreground">
                <a
                  href={`${env.APP_URL}/login`}
                  className="hover:text-foreground transition-colors"
                >
                  Sign In
                </a>
                <Link
                  href="/waitlist"
                  className="hover:text-foreground transition-colors"
                >
                  Waitlist
                </Link>
                <Link
                  href="/privacy"
                  className="hover:text-foreground transition-colors"
                >
                  Privacy
                </Link>
                <Link
                  href="/terms"
                  className="hover:text-foreground transition-colors"
                >
                  Terms
                </Link>
              </div>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
