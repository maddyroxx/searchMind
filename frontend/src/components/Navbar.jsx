import { BookOpen, FolderOpen, LogOut } from 'lucide-react'

export default function Navbar({ onNavigateToLibrary, onNavigateHome, user, onLogout, errorMessage }) {
  return (
    <header className="w-full border-b border-[#ECEEE9] bg-[#FAFAF8]/80 backdrop-blur-sm sticky top-0 z-30 transition-colors">
      <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
        {/* Logo */}
        <button
          type="button"
          onClick={onNavigateHome}
          className="flex items-center gap-2.5 group cursor-pointer text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-[#EBF3ED] text-[#345D44] flex items-center justify-center border border-[#D7E6DB] group-hover:bg-[#E3EFE6] transition-colors">
            <BookOpen className="w-4 h-4 stroke-[2.2]" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="font-semibold text-lg tracking-tight text-[#1E2621]">
              SearchMind
            </span>
            <span className="text-[11px] font-medium tracking-wide uppercase px-1.5 py-0.5 rounded bg-[#EBF3ED] text-[#3F684F] border border-[#D6E6DB]">
              AI
            </span>
          </div>
        </button>

        {/* Minimal Navigation */}
        <nav className="hidden sm:flex items-center gap-7 text-[14px] text-[#5C6660]">
          {onNavigateToLibrary && (
            <button
              type="button"
              onClick={onNavigateToLibrary}
              className="hover:text-[#1E2621] transition-colors font-medium flex items-center gap-1.5 cursor-pointer text-[#375B45]"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#4D7B5D]" />
              <span>Saved Library</span>
            </button>
          )}
          <a
            href="#features"
            className="hover:text-[#1E2621] transition-colors font-normal"
          >
            How it works
          </a>
          <a
            href="#prompts"
            className="hover:text-[#1E2621] transition-colors font-normal"
          >
            Study prompts
          </a>
          <a
            href="#about"
            className="hover:text-[#1E2621] transition-colors font-normal"
          >
            About
          </a>
        </nav>

        {/* Right CTA */}
        <div className="flex items-center gap-3">
          {errorMessage && (
            <span role="alert" className="max-w-40 truncate text-xs text-[#9A2D2D] sm:max-w-48">
              {errorMessage}
            </span>
          )}
          <span className="hidden max-w-36 truncate text-xs text-[#717E76] sm:inline" title={user?.email}>
            {user?.email}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium text-[#4D5A53] transition-colors hover:bg-[#F0F3EF] hover:text-[#1E2621]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log out</span>
          </button>
        </div>
      </div>
    </header>
  )
}
