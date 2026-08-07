import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'

/**
 * Everything under /dashboard requires a Clerk session; the marketing pages,
 * auth pages and the theme route stay public. Listing the public routes rather
 * than the private ones means a newly added dashboard route is protected by
 * default instead of accidentally shipping open.
 */
const isPublicRoute = createRouteMatcher([
  '/',
  '/login(.*)',
  '/signup(.*)',
  '/verify(.*)',
  '/reset-password(.*)',
  '/accept-invitation(.*)',
  '/waitlist',
  '/privacy',
  '/terms',
  '/api/theme',
])

export default clerkMiddleware(async (auth, request) => {
  if (isPublicRoute(request)) return

  await auth.protect()
})

export const config = {
  matcher: [
    // Skip Next internals and static files unless they appear as search params.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
}
