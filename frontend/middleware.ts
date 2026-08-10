import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'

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

  const { userId } = await auth()

  // Redirect rather than `auth.protect()`, which renders a 404 when the instance
  // has no Clerk-hosted sign-in page. Sign-in lives at /login here, and that page
  // already reads `redirect` to return the user where they were headed.
  if (!userId) {
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('redirect', request.nextUrl.pathname)
    return NextResponse.redirect(loginUrl)
  }
})

export const config = {
  matcher: [
    // Skip Next internals and static files unless they appear as search params.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
}
