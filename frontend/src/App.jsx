import { useEffect, useState } from 'react'
import Navbar from './components/Navbar'
import AuthScreen from './components/AuthScreen'
import SearchArea from './components/SearchArea'
import SuggestedPrompts from './components/SuggestedPrompts'
import Footer from './components/Footer'
import { Sparkles, Compass, BookOpenCheck, ShieldCheck } from 'lucide-react'
import { authClient } from './auth'

export default function App() {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState('web')
  const [searchNotification, setSearchNotification] = useState(null)
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(Boolean(authClient))
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!authClient) {
      return undefined
    }

    let active = true
    const { data: { subscription } } = authClient.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthLoading(false)
      setAuthError('')
      if (!nextSession) {
        setQuery('')
        setMode('web')
        setSearchNotification(null)
      }
    })

    authClient.auth.getSession().then(({ data, error }) => {
      if (!active) return
      setSession(data.session)
      setAuthLoading(false)
      if (error) setAuthError(error.message)
    }).catch((error) => {
      if (!active) return
      setAuthError(error.message || 'Unable to restore your session.')
      setAuthLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const handleLogout = async () => {
    if (!authClient) return
    try {
      const { error } = await authClient.auth.signOut()
      if (error) setAuthError(error.message)
    } catch (error) {
      setAuthError(error.message || 'Unable to log out. Please try again.')
    }
  }

  const handleSearch = ({ query: searchQuery }) => {
    if (!searchQuery || !searchQuery.trim()) {
      setSearchNotification({
        type: 'info',
        message: 'Please enter a search query to explore.',
      })
      return
    }

    setSearchNotification({
      type: 'info',
      message: `Web search submitted: "${searchQuery}". Web crawler and summarization engine can be connected next.`,
    })

    // Auto-dismiss notification after 5 seconds
    setTimeout(() => {
      setSearchNotification(null)
    }, 5000)
  }

  const handleSelectPrompt = (promptText) => {
    setQuery(promptText)
    setMode('web')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAF8] text-sm text-[#616E66]">
        Loading your session...
      </div>
    )
  }

  if (!session?.user) {
    return <AuthScreen client={authClient} errorMessage={authError} />
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF8] text-[#4B5550]">
      {/* Top Navigation */}
      <Navbar
        user={session.user}
        onLogout={handleLogout}
        errorMessage={authError}
        onNavigateToLibrary={() => {
          setMode('library')
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
        onNavigateHome={() => {
          setMode('web')
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 pt-14 pb-20 flex flex-col items-center">
        
        {/* Subtle Welcome Badge */}
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EBF3ED] text-[#3A644B] border border-[#D5E5DA] text-[12.5px] font-medium mb-6">
          <Sparkles className="w-3.5 h-3.5 stroke-[2]" />
          <span>Intelligent study assistant for thoughtful learners</span>
        </div>

        {/* Welcoming Headline */}
        <h1 className="text-3xl sm:text-5xl font-medium tracking-tight text-[#1A231E] text-center max-w-2xl leading-[1.18]">
          A clearer way to learn and explore.
        </h1>

        {/* Short Subtitle */}
        <p className="mt-4 text-base sm:text-lg text-[#616E66] text-center max-w-xl font-normal leading-relaxed">
          Search the web with verifiable depth, comprehend complex PDFs with ease,
          and synthesize study notes designed for deep focus.
        </p>

        {/* Interactive Notification / Feedback Banner */}
        {searchNotification && (
          <div className="w-full max-w-2xl mt-6 p-3.5 rounded-xl bg-[#F0F6F2] border border-[#CFE1D4] text-[#284935] text-[13.5px] flex items-center justify-between">
            <span>{searchNotification.message}</span>
            <button
              onClick={() => setSearchNotification(null)}
              className="text-[#597A66] hover:text-[#213F2C] text-xs font-medium ml-3 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Central Search & PDF Assistant Workspace */}
        <div className="w-full mt-9">
          <SearchArea
            query={query}
            setQuery={setQuery}
            onSearch={handleSearch}
            mode={mode}
            onModeChange={setMode}
          />
        </div>

        {/* Understated Suggested Prompts */}
        <SuggestedPrompts onSelectPrompt={handleSelectPrompt} />

        {/* Calm Value Pillars (Quiet & Minimal) */}
        <section id="features" className="w-full max-w-2xl mx-auto mt-16 pt-12 border-t border-[#ECEEE9]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-center sm:text-left">
            <div className="flex flex-col items-center sm:items-start">
              <div className="w-8 h-8 rounded-lg bg-[#F0F5F1] text-[#386248] flex items-center justify-center mb-2.5 border border-[#DEEADE]">
                <Compass className="w-4 h-4 stroke-[2]" />
              </div>
              <h4 className="text-[14px] font-semibold text-[#202B24]">Clear Web Search</h4>
              <p className="text-[12.5px] text-[#717E76] mt-1 leading-normal">
                Synthesizes academic papers and primary web sources with zero clutter.
              </p>
            </div>

            <div className="flex flex-col items-center sm:items-start">
              <div className="w-8 h-8 rounded-lg bg-[#F0F5F1] text-[#386248] flex items-center justify-center mb-2.5 border border-[#DEEADE]">
                <BookOpenCheck className="w-4 h-4 stroke-[2]" />
              </div>
              <h4 className="text-[14px] font-semibold text-[#202B24]">PDF Understanding</h4>
              <p className="text-[12.5px] text-[#717E76] mt-1 leading-normal">
                Extracts key definitions, clarifies dense formulas, and builds chapter outlines.
              </p>
            </div>

            <div className="flex flex-col items-center sm:items-start">
              <div className="w-8 h-8 rounded-lg bg-[#F0F5F1] text-[#386248] flex items-center justify-center mb-2.5 border border-[#DEEADE]">
                <ShieldCheck className="w-4 h-4 stroke-[2]" />
              </div>
              <h4 className="text-[14px] font-semibold text-[#202B24]">Calm & Private</h4>
              <p className="text-[12.5px] text-[#717E76] mt-1 leading-normal">
                Designed for distraction-free study sessions without loud bells and whistles.
              </p>
            </div>
          </div>
        </section>

      </main>

      {/* Small, Subtle Footer */}
      <Footer />
    </div>
  )
}
