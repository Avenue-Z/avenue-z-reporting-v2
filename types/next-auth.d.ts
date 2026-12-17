import 'next-auth'

declare module 'next-auth' {
  interface Session {
    user: {
      id?: string
      name?: string | null
      email?: string | null
      image?: string | null
      role: string
      clientSlug: string | null
    }
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    role?: string
    clientSlug?: string | null
    /** Set only on the minted service cookie (lib/auth/service-cookie.ts). */
    service?: true
    /** Set at sign-in with Google; the role lookup reads it (lib/auth/jwt-callback.ts). */
    google?: true
  }
}
