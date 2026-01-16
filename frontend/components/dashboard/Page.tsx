type PageProps = {
  title: React.ReactNode
  subtitle?: string
  description?: string  // Alias for subtitle
  actions?: React.ReactNode
  children: React.ReactNode
}

export function Page({ title, subtitle, description, actions, children }: PageProps) {
  const displaySubtitle = subtitle || description;
  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
      <header className="mb-4 sm:mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          {displaySubtitle && (
            <p className="mt-1 text-sm text-muted-foreground">
              {displaySubtitle}
            </p>
          )}
        </div>
        {actions && <div className="flex-shrink-0">{actions}</div>}
      </header>

      <section>
        {children}
      </section>
    </div>
  )
}
