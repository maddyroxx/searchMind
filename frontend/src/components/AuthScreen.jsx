import { useState } from 'react'
import { BookOpen, Loader2 } from 'lucide-react'

export default function AuthScreen({ client, errorMessage }) {
  const [isSignUp, setIsSignUp] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!client) {
      setError('Authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
      return
    }

    setIsSubmitting(true)
    try {
      const result = isSignUp
        ? await client.auth.signUp({ email: email.trim(), password })
        : await client.auth.signInWithPassword({ email: email.trim(), password })
      if (result.error) throw result.error
      if (isSignUp && !result.data.session) {
        setNotice('Check your email to confirm your account, then sign in.')
      }
    } catch (submitError) {
      setError(submitError.message || 'Unable to authenticate. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setError('')
    setNotice('')
    if (!client) {
      setError('Authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
      return
    }

    setIsGoogleSubmitting(true)
    try {
      const { error: oauthError } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
      if (oauthError) throw oauthError
    } catch (oauthError) {
      setError(oauthError.message || 'Unable to start Google sign-in. Please try again.')
      setIsGoogleSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#FAFAF8] px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-[#E4E8E2] bg-white p-7 shadow-[0_4px_24px_-4px_rgba(25,35,28,0.04)]">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D7E6DB] bg-[#EBF3ED] text-[#345D44]">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#1E2621]">SearchMind AI</h1>
            <p className="text-xs text-[#717E76]">Sign in to your study library</p>
          </div>
        </div>

        <div className="mb-5 flex rounded-lg bg-[#F5F6F3] p-1">
          <button
            type="button"
            onClick={() => { setIsSignUp(false); setError(''); setNotice('') }}
            className={`flex-1 rounded-md py-2 text-sm font-medium ${!isSignUp ? 'bg-white text-[#1F2B23] shadow-xs' : 'text-[#69756E]'}`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => { setIsSignUp(true); setError(''); setNotice('') }}
            className={`flex-1 rounded-md py-2 text-sm font-medium ${isSignUp ? 'bg-white text-[#1F2B23] shadow-xs' : 'text-[#69756E]'}`}
          >
            Sign up
          </button>
        </div>

        {(errorMessage || error || !client) && (
          <p role="alert" className="mb-4 rounded-lg border border-[#F3D5D5] bg-[#FFF6F6] px-3 py-2.5 text-sm text-[#9A2D2D]">
            {error || errorMessage || 'Authentication is not configured. Set the Supabase frontend environment variables.'}
          </p>
        )}
        {notice && (
          <p role="status" className="mb-4 rounded-lg border border-[#CFE1D4] bg-[#F0F6F2] px-3 py-2.5 text-sm text-[#284935]">
            {notice}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block text-sm font-medium text-[#36443B]">
            Email
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDE3DC] bg-[#FAFBF9] px-3 py-2.5 text-sm text-[#222B25] outline-none focus:border-[#9AB9A2] focus:ring-3 focus:ring-[#E5EFE8]"
            />
          </label>
          <label className="block text-sm font-medium text-[#36443B]">
            Password
            <input
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              minLength={6}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDE3DC] bg-[#FAFBF9] px-3 py-2.5 text-sm text-[#222B25] outline-none focus:border-[#9AB9A2] focus:ring-3 focus:ring-[#E5EFE8]"
            />
          </label>
          <button
            type="submit"
            disabled={isSubmitting || isGoogleSubmitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#375B45] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#2F4F3B] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSubmitting ? 'Please wait...' : isSignUp ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <div className="my-5 flex items-center gap-3 text-xs text-[#87918A]">
          <span className="h-px flex-1 bg-[#E5E9E4]" />
          <span>Or continue with</span>
          <span className="h-px flex-1 bg-[#E5E9E4]" />
        </div>
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isSubmitting || isGoogleSubmitting}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#DDE3DC] bg-white px-4 py-2.5 text-sm font-medium text-[#36443B] transition-colors hover:bg-[#FAFBF9] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isGoogleSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <span aria-hidden="true" className="text-base font-bold text-[#4285F4]">G</span>
          )}
          {isGoogleSubmitting ? 'Connecting to Google...' : 'Continue with Google'}
        </button>
      </section>
    </main>
  )
}
