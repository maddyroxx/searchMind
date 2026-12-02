import React from 'react'
import { FileText, HelpCircle, BookOpen, Globe, ArrowUpRight } from 'lucide-react'

const SUGGESTIONS = [
  {
    text: 'Turn my PDF into detailed notes',
    category: 'PDF Study',
    icon: FileText,
  },
  {
    text: 'Explain a difficult concept simply',
    category: 'Concept',
    icon: HelpCircle,
  },
  {
    text: 'Summarize a chapter for revision',
    category: 'Revision',
    icon: BookOpen,
  },
  {
    text: 'Search the web and explain a topic',
    category: 'Web Search',
    icon: Globe,
  },
]

export default function SuggestedPrompts({ onSelectPrompt }) {
  return (
    <section id="prompts" className="w-full max-w-2xl mx-auto mt-7">
      <div className="flex items-center justify-between mb-3 px-1">
        <h3 className="text-[12.5px] uppercase tracking-wider font-semibold text-[#78857D]">
          Suggested prompts
        </h3>
        <span className="text-[12px] text-[#919D96]">Click to try</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {SUGGESTIONS.map((item, index) => {
          const Icon = item.icon
          return (
            <button
              key={index}
              type="button"
              onClick={() => onSelectPrompt(item.text)}
              className="group text-left p-3.5 rounded-xl bg-white hover:bg-[#F7FAF8] border border-[#E4E8E2] hover:border-[#CCDBCF] transition-all flex items-start gap-3 shadow-[0_1px_2px_rgba(20,30,22,0.02)]"
            >
              <div className="w-7 h-7 rounded-lg bg-[#F2F6F3] text-[#3E674F] flex items-center justify-center shrink-0 group-hover:bg-[#E3EFE6] transition-colors mt-0.5">
                <Icon className="w-3.5 h-3.5 stroke-[2]" />
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-medium text-[#232E27] group-hover:text-[#18231C] leading-snug">
                  {item.text}
                </p>
                <p className="text-[11.5px] text-[#86948C] mt-0.5">
                  {item.category}
                </p>
              </div>

              <ArrowUpRight className="w-3.5 h-3.5 text-[#A5B3AA] group-hover:text-[#3E674F] transition-colors shrink-0 mt-0.5" />
            </button>
          )
        })}
      </div>
    </section>
  )
}

