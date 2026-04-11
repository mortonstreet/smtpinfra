// ==============================================
// THEME CONFIG - Single source of truth
// Edit this file to change your app's layout and theme
// ==============================================

export type LayoutType = "sidebar" | "topnavWithSidebar" | "sidebarWithTopbar";

export const themeConfig = {
  // Layout: "sidebar" | "topnavWithSidebar" | "sidebarWithTopbar"
  layout: "sidebarWithTopbar" as LayoutType,

  // Theme colors (hex values) - Light Black & White Theme
  colors: {
    // Core - Clean white backgrounds with black primary
    primary: "#000000",
    primaryForeground: "#ffffff",
    secondary: "#f5f5f5",
    secondaryForeground: "#262626",
    background: "#ffffff",
    foreground: "#0a0a0a",
    card: "#ffffff",
    cardForeground: "#0a0a0a",
    muted: "#f5f5f5",
    mutedForeground: "#737373",
    accent: "#f5f5f5",
    accentForeground: "#0a0a0a",
    destructive: "#dc2626",
    destructiveForeground: "#ffffff",
    border: "#e5e5e5",
    input: "#e5e5e5",
    ring: "#000000",
    // Charts - Grayscale palette
    chart1: "#0a0a0a",
    chart2: "#404040",
    chart3: "#737373",
    chart4: "#a3a3a3",
    chart5: "#d4d4d4",
    // Sidebar - Light gray sidebar
    sidebar: "#fafafa",
    sidebarForeground: "#262626",
    sidebarPrimary: "#000000",
    sidebarPrimaryForeground: "#ffffff",
    sidebarAccent: "#f5f5f5",
    sidebarAccentForeground: "#0a0a0a",
    sidebarBorder: "#e5e5e5",
  },

  // Border radius (in pixels)
  radius: {
    sm: 6,
    md: 8,
    lg: 12,
    xl: 14,
  },

  // Typography - Geist for UI, Geist Mono for code
  typography: {
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
    fontMono: "'Geist Mono', 'JetBrains Mono', 'Fira Code', 'SF Mono', Monaco, Consolas, monospace",
  },
};

// Helper to generate CSS variables from config
export function generateCSSVariables(config: typeof themeConfig) {
  return {
    // Colors
    "--color-background": config.colors.background,
    "--color-foreground": config.colors.foreground,
    "--color-card": config.colors.card,
    "--color-card-foreground": config.colors.cardForeground,
    "--color-popover": config.colors.card,
    "--color-popover-foreground": config.colors.cardForeground,
    "--color-primary": config.colors.primary,
    "--color-primary-foreground": config.colors.primaryForeground,
    "--color-secondary": config.colors.secondary,
    "--color-secondary-foreground": config.colors.secondaryForeground,
    "--color-muted": config.colors.muted,
    "--color-muted-foreground": config.colors.mutedForeground,
    "--color-accent": config.colors.accent,
    "--color-accent-foreground": config.colors.accentForeground,
    "--color-destructive": config.colors.destructive,
    "--color-destructive-foreground": config.colors.destructiveForeground,
    "--color-border": config.colors.border,
    "--color-input": config.colors.input,
    "--color-ring": config.colors.ring,
    "--color-chart-1": config.colors.chart1,
    "--color-chart-2": config.colors.chart2,
    "--color-chart-3": config.colors.chart3,
    "--color-chart-4": config.colors.chart4,
    "--color-chart-5": config.colors.chart5,
    "--color-sidebar": config.colors.sidebar,
    "--color-sidebar-foreground": config.colors.sidebarForeground,
    "--color-sidebar-primary": config.colors.sidebarPrimary,
    "--color-sidebar-primary-foreground": config.colors.sidebarPrimaryForeground,
    "--color-sidebar-accent": config.colors.sidebarAccent,
    "--color-sidebar-accent-foreground": config.colors.sidebarAccentForeground,
    "--color-sidebar-border": config.colors.sidebarBorder,
    "--color-sidebar-ring": config.colors.ring,
    // Radius
    "--radius-sm": `${config.radius.sm / 16}rem`,
    "--radius-md": `${config.radius.md / 16}rem`,
    "--radius-lg": `${config.radius.lg / 16}rem`,
    "--radius-xl": `${config.radius.xl / 16}rem`,
    // Typography
    "--font-sans": config.typography.fontFamily,
    "--font-mono": config.typography.fontMono,
  } as React.CSSProperties;
}
