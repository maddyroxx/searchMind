import React from 'react'
import { Sparkles, Heart } from 'lucide-react'

export default function Footer() {
  return (
    <footer className="w-full border-t border-[#ECEEE9] bg-[#FAFAF8] mt-auto py-8">
      <div className="max-w-5xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[13px] text-[#7C8880]">
        
        {/* Brand / Copyright */}
        <div className="flex items-center gap-2">
          <span className="font-medium text-[#2C3831]">SearchMind AI</span>
          <span>•</span>
          <span>Crafted for calm, thoughtful learning</span>
        </div>

        {/* Minimal Quiet Links */}
        <div className="flex items-center gap-6">
          <a href="#" className="hover:text-[#232F28] transition-colors">
            Privacy
          </a>
          <a href="#" className="hover:text-[#232F28] transition-colors">
            Terms
          </a>
          <a href="#" className="hover:text-[#232F28] transition-colors">
            Study guide
          </a>
          <a href="#" className="hover:text-[#232F28] transition-colors">
            Feedback
          </a>
        </div>
      </div>
    </footer>
  )
}

