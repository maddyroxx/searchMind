import React, { useState, useRef, useEffect } from 'react'
import {
  HelpCircle,
  Send,
  Loader2,
  AlertCircle,
  X,
  RotateCcw,
  Sparkles,
  FileText,
  ExternalLink,
  MessageSquareText,
  ChevronRight,
  PanelRightClose,
  PanelRightOpen,
  ArrowUpRight,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { API_BASE_URL } from '../config'
import { apiFetch } from '../api'

export default function PdfDoubtPanel({
  documentId,
  filename,
  activeContext,
  onClearContext,
  messages = [],
  setMessages,
  isOpen = true,
  onClose,
  onToggle,
  onNavigateToPage,
}) {
  const [inputText, setInputText] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [panelError, setPanelError] = useState(null)

  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)

  // Auto-scroll to bottom of conversation when new messages arrive
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, isLoading])

  // Focus input when activeContext is set or panel opens
  useEffect(() => {
    if (activeContext && isOpen) {
      inputRef.current?.focus()
    }
  }, [activeContext, isOpen])

  const handleSendMessage = async (textToSend = null) => {
    const question = (textToSend !== null ? textToSend : inputText).trim()
    if (!question || isLoading || !documentId) return

    setPanelError(null)

    // Build user message
    const userMsgId = Date.now().toString()
    const userMsg = {
      id: userMsgId,
      role: 'user',
      content: question,
      contextSnippet: activeContext ? `${activeContext.title}: ${activeContext.text}` : null,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    const updatedMessages = [...messages, userMsg]
    setMessages(updatedMessages)
    setInputText('')

    setIsLoading(true)

    try {
      // Build conversation history for multi-turn follow-ups
      const historyPayload = messages.map((m) => ({
        role: m.role,
        content: m.content,
      }))

      const response = await apiFetch(`${API_BASE_URL}/api/pdf/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          document_id: documentId,
          question: question,
          context_snippet: activeContext
            ? `[${activeContext.title}]\n${activeContext.text}`
            : null,
          conversation_history: historyPayload,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to resolve doubt.')
      }

      // Extract unique source page numbers from returned chunks
      const sourcePages = Array.from(
        new Set(
          (data.sources || [])
            .map((s) => s.page_number)
            .filter((p) => typeof p === 'number')
        )
      ).sort((a, b) => a - b)

      const assistantMsg = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: data.answer || 'The document does not provide enough information on this question.',
        sources: sourcePages,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }

      setMessages([...updatedMessages, assistantMsg])
    } catch (err) {
      console.error('[Doubt Panel] Error:', err)
      setPanelError(err.message || 'Failed to get answer. Please retry.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSendMessage()
    }
  }

  const handleClearChat = () => {
    setMessages([])
    setPanelError(null)
    if (onClearContext) onClearContext()
  }

  const handlePageClick = (pageNum) => {
    if (onNavigateToPage) {
      onNavigateToPage(pageNum)
    } else {
      const el = document.getElementById(`pdf-page-${pageNum}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        el.classList.add('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]')
        setTimeout(() => el.classList.remove('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]'), 2200)
      }
    }
  }

  // Clickable citations inside assistant markdown
  const renderInlineCitations = (content) => {
    if (typeof content !== 'string') return content
    const parts = content.split(/(\[Page\s+\d+(?:,\s*\d+)*\])/g)
    if (parts.length === 1) return content

    return parts.map((part, idx) => {
      const match = part.match(/^\[Page\s+(\d+)\]$/)
      if (match) {
        const pageNum = parseInt(match[1], 10)
        return (
          <button
            key={idx}
            type="button"
            onClick={() => handlePageClick(pageNum)}
            className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[#EBF3EE] hover:bg-[#DCEAE1] text-[#2F583F] border border-[#CFE1D6] mx-0.5 align-baseline cursor-pointer transition-colors shadow-2xs"
            title={`Scroll to Page ${pageNum}`}
          >
            <span>{part}</span>
          </button>
        )
      }
      return part
    })
  }

  const wrapChildrenWithCitations = (children) => {
    if (typeof children === 'string') {
      return renderInlineCitations(children)
    }
    if (Array.isArray(children)) {
      return React.Children.map(children, (child) => {
        if (typeof child === 'string') {
          return renderInlineCitations(child)
        }
        return child
      })
    }
    return children
  }

  // Inner Chat UI (shared across desktop sticky panel and mobile drawer)
  const renderChatContent = () => (
    <div className="flex flex-col h-full bg-[#FAFBF9]">
      {/* Header Bar */}
      <div className="p-3.5 sm:p-4 border-b border-[#E3E8E1] bg-white flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] shadow-2xs">
            <MessageSquareText className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="font-semibold text-[13.5px] text-[#1E2822]">
                Ask a Doubt
              </h3>
              <span className="w-1.5 h-1.5 rounded-full bg-[#3D694E]" />
            </div>
            <p className="text-[11px] text-[#718076] truncate max-w-[180px] sm:max-w-[220px]">
              {filename || 'Active Document'}
            </p>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium text-[#627368] hover:text-[#212E25] hover:bg-[#F2F5F1] rounded-md transition-all cursor-pointer"
              title="Clear conversation history"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#728378] hover:text-[#1E2922] hover:bg-[#F0F4F1] rounded-md transition-all cursor-pointer"
              title="Close panel"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Active Context Bar (if attached by "Ask about this section/question") */}
      {activeContext && (
        <div className="px-3.5 py-2 bg-[#EAF2ED] border-b border-[#D5E5DA] flex items-center justify-between gap-2 text-[11.5px] shrink-0 animate-fade-in">
          <div className="flex items-center gap-1.5 truncate text-[#234B32]">
            <Sparkles className="w-3.5 h-3.5 text-[#325E42] shrink-0" />
            <span className="font-semibold truncate">
              {activeContext.title}:
            </span>
            <span className="text-[#3F5E4B] truncate max-w-[200px]">
              "{activeContext.text}"
            </span>
          </div>

          <button
            type="button"
            onClick={onClearContext}
            className="text-[#325E42] hover:text-[#183622] p-0.5 rounded hover:bg-[#D7E8DC] cursor-pointer shrink-0"
            title="Detach active context"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5 text-[13px]">
        {/* Empty State with Helpful Starters */}
        {messages.length === 0 && !isLoading && (
          <div className="h-full flex flex-col items-center justify-center text-center p-4">
            <div className="w-11 h-11 rounded-2xl bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] mb-3 shadow-2xs">
              <HelpCircle className="w-5 h-5" />
            </div>
            <h4 className="font-semibold text-[14px] text-[#1E2922]">
              Have a doubt while studying?
            </h4>
            <p className="text-[12px] text-[#6E7F75] max-w-[240px] mt-1 leading-relaxed">
              Ask anything about the notes or MCQs. Answers are grounded in <strong>"{filename}"</strong>.
            </p>

            {/* Quick Prompt Suggestions */}
            <div className="w-full mt-4 space-y-1.5 text-left">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7A8C81] px-1">
                Suggested Doubts:
              </span>
              {[
                'Explain the core definitions in simple terms',
                'How do the tables connect with each other?',
                'Give an example of this concept',
              ].map((promptText, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(promptText)}
                  className="w-full text-left p-2.5 rounded-xl border border-[#E2E7E0] bg-white hover:bg-[#F2F6F3] hover:border-[#CCD9D0] text-[#36493D] text-[12px] transition-all cursor-pointer flex items-center justify-between group shadow-2xs"
                >
                  <span className="truncate">{promptText}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#768A7D] group-hover:text-[#2D563C] shrink-0 ml-1" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Message History */}
        {messages.map((msg) => {
          const isUser = msg.role === 'user'

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              {/* Context Pill (if user message was tied to a section or question) */}
              {isUser && msg.contextSnippet && (
                <span className="text-[10.5px] text-[#55695D] bg-[#E8EFEA] border border-[#D0DFD4] px-2 py-0.5 rounded-md mb-1 max-w-[260px] truncate">
                  Context: {msg.contextSnippet}
                </span>
              )}

              <div
                className={`max-w-[90%] sm:max-w-[85%] rounded-2xl p-3 sm:p-3.5 leading-relaxed transition-all shadow-2xs ${
                  isUser
                    ? 'bg-[#375B45] text-white rounded-tr-xs'
                    : 'bg-white border border-[#E3E8E1] text-[#223027] rounded-tl-xs'
                }`}
              >
                {isUser ? (
                  <p className="whitespace-pre-wrap text-[13px]">{msg.content}</p>
                ) : (
                  <div className="text-[12.5px] space-y-1.5 selection:bg-[#DCEDE0]">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        h1: ({ children }) => (
                          <h1 className="font-bold text-[14px] text-[#15241B] mt-2 mb-1">
                            {wrapChildrenWithCitations(children)}
                          </h1>
                        ),
                        h2: ({ children }) => (
                          <h2 className="font-bold text-[13.5px] text-[#1A2E22] mt-2 mb-1">
                            {wrapChildrenWithCitations(children)}
                          </h2>
                        ),
                        h3: ({ children }) => (
                          <h3 className="font-semibold text-[13px] text-[#1E3427] mt-1.5 mb-0.5">
                            {wrapChildrenWithCitations(children)}
                          </h3>
                        ),
                        p: ({ children }) => (
                          <p className="leading-relaxed mb-1.5 last:mb-0">
                            {wrapChildrenWithCitations(children)}
                          </p>
                        ),
                        ul: ({ children }) => (
                          <ul className="list-disc pl-4 space-y-1 my-1 text-[#223027]">
                            {children}
                          </ul>
                        ),
                        ol: ({ children }) => (
                          <ol className="list-decimal pl-4 space-y-1 my-1 text-[#223027]">
                            {children}
                          </ol>
                        ),
                        li: ({ children }) => (
                          <li>{wrapChildrenWithCitations(children)}</li>
                        ),
                        strong: ({ children }) => (
                          <strong className="font-semibold text-[#14261B]">
                            {wrapChildrenWithCitations(children)}
                          </strong>
                        ),
                        code: ({ children }) => (
                          <code className="font-mono text-[11px] bg-[#EEF3EF] text-[#20412B] px-1 py-0.5 rounded font-medium">
                            {children}
                          </code>
                        ),
                        blockquote: ({ children }) => (
                          <blockquote className="pl-2.5 py-1 my-1.5 border-l-2 border-[#4A795B] bg-[#F7FAF7] text-[#425448] italic text-[11.5px]">
                            {children}
                          </blockquote>
                        ),
                      }}
                    >
                      {msg.content}
                    </ReactMarkdown>

                    {/* Source Pages Pill Bar */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="pt-2 mt-2 border-t border-[#EEF2EC] flex flex-wrap items-center gap-1 text-[11px]">
                        <span className="text-[#687C70] font-medium mr-0.5">
                          Sources:
                        </span>
                        {msg.sources.map((pageNum) => (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => handlePageClick(pageNum)}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#F5F8F5] hover:bg-[#EAF2ED] text-[#2F583F] border border-[#D5E4D8] transition-all cursor-pointer shadow-2xs"
                            title={`Jump to Page ${pageNum}`}
                          >
                            <FileText className="w-2.5 h-2.5 text-[#3E674E]" />
                            <span>Page {pageNum}</span>
                            <ExternalLink className="w-2 h-2 opacity-60 ml-0.5" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <span className="text-[10px] text-[#86968B] px-1 mt-0.5">
                {msg.timestamp}
              </span>
            </div>
          )
        })}

        {/* Loading Indicator Bubble */}
        {isLoading && (
          <div className="flex flex-col items-start">
            <div className="bg-white border border-[#E2E7E0] rounded-2xl rounded-tl-xs p-3 shadow-2xs flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-[#375B45]" />
              <span className="text-[12px] text-[#55675C] font-medium">
                Searching PDF & formulating answer...
              </span>
            </div>
          </div>
        )}

        {/* Error Alert */}
        {panelError && (
          <div className="p-3 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[12px] flex items-start gap-2 shadow-2xs">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B83E3E]" />
            <div className="flex-1">
              <p className="font-semibold text-[#8F2525]">Unable to answer</p>
              <p className="mt-0.5 leading-snug">{panelError}</p>
            </div>
            <button
              type="button"
              onClick={() => handleSendMessage()}
              className="text-[11px] underline font-semibold text-[#9A2D2D] hover:text-[#7A1D1D] cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Fixed Bottom Input Area */}
      <div className="p-3 sm:p-3.5 bg-white border-t border-[#E3E8E1] shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleSendMessage()
          }}
          className="relative flex items-end gap-2"
        >
          <textarea
            ref={inputRef}
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              activeContext
                ? `Ask a doubt about ${activeContext.title}... (Enter to send)`
                : 'Ask a doubt about this document... (Enter to send)'
            }
            disabled={isLoading}
            className="flex-1 p-2.5 text-[12.5px] leading-relaxed text-[#1F2B23] bg-[#F7F9F7] border border-[#DCE4DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#375B45] focus:bg-white transition-all resize-none placeholder:text-[#88988E]"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isLoading}
            className="w-9 h-9 rounded-xl bg-[#375B45] hover:bg-[#2C4A37] text-white flex items-center justify-center transition-all shadow-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            title="Send doubt (Enter)"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>

        <div className="flex items-center justify-between text-[10.5px] text-[#86978C] mt-1.5 px-1">
          <span>Shift+Enter for newline</span>
          <span>Grounded in document</span>
        </div>
      </div>
    </div>
  )

  // 1. DESKTOP VIEW: Persistent side column
  // 2. MOBILE VIEW: Slide-over drawer when open, or small floating pill when collapsed
  return (
    <>
      {/* Desktop Column Container (Persistent when open) */}
      <div
        className={`hidden lg:flex flex-col sticky top-4 h-[calc(100vh-140px)] min-h-[580px] max-h-[820px] bg-white rounded-2xl border border-[#E3E8E1] shadow-[0_2px_16px_-4px_rgba(20,30,22,0.04)] overflow-hidden transition-all duration-200 ${
          isOpen ? 'w-[32%] shrink-0' : 'hidden'
        }`}
      >
        {renderChatContent()}
      </div>

      {/* Desktop Reopen Pill Button (when collapsed) */}
      {!isOpen && (
        <button
          type="button"
          onClick={onToggle}
          className="hidden lg:inline-flex fixed right-5 bottom-6 z-40 items-center gap-2 px-4 py-2.5 bg-[#375B45] hover:bg-[#2C4A37] text-white rounded-full shadow-lg transition-all cursor-pointer hover:scale-105 active:scale-95"
          title="Open Doubt Assistant"
        >
          <HelpCircle className="w-4 h-4" />
          <span className="text-[13px] font-medium">Ask a Doubt</span>
          {messages.length > 0 && (
            <span className="w-2 h-2 rounded-full bg-[#85DDA0]" />
          )}
        </button>
      )}

      {/* Mobile Drawer (Slide-over when open) */}
      {isOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md h-full bg-white flex flex-col shadow-2xl animate-slide-left">
            {renderChatContent()}
          </div>
        </div>
      )}

      {/* Mobile Floating Action Button (when closed) */}
      {!isOpen && (
        <button
          type="button"
          onClick={onToggle}
          className="lg:hidden fixed right-4 bottom-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 bg-[#375B45] hover:bg-[#2C4A37] text-white rounded-full shadow-lg transition-all cursor-pointer active:scale-95"
        >
          <HelpCircle className="w-4 h-4" />
          <span className="text-[12.5px] font-medium">Ask a Doubt</span>
          {messages.length > 0 && (
            <span className="w-2 h-2 rounded-full bg-[#85DDA0]" />
          )}
        </button>
      )}
    </>
  )
}
