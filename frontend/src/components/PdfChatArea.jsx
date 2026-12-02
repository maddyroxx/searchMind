import React, { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Sparkles,
  Send,
  Loader2,
  AlertCircle,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  BookOpen,
  RotateCcw,
  FileText,
  Trash2,
  ExternalLink,
} from 'lucide-react'
import { API_BASE_URL } from '../config'
import { apiFetch } from '../api'

export default function PdfChatArea({ documentId, filename, hasExtractableText }) {
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [askError, setAskError] = useState(null)
  const [lastQuestion, setLastQuestion] = useState('')
  const [expandedSources, setExpandedSources] = useState({})
  const [copiedId, setCopiedId] = useState(null)

  const scrollToPage = (pageNum) => {
    if (!pageNum) return
    const el = document.getElementById(`pdf-page-${pageNum}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      el.classList.add('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]')
      setTimeout(() => {
        el.classList.remove('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]')
      }, 2200)
    }
  }

  const handleAsk = async (questionToAsk) => {
    const q = (questionToAsk || question).trim()
    if (!q) {
      setAskError('Please enter a question about the document.')
      return
    }

    if (!documentId) {
      setAskError('Document ID is missing. Please re-upload the PDF.')
      return
    }

    if (isLoading) return

    setIsLoading(true)
    setAskError(null)
    setLastQuestion(q)

    try {
      const response = await apiFetch(`${API_BASE_URL}/api/pdf/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          document_id: documentId,
          question: q,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to generate an answer from the PDF.')
      }

      const newMessage = {
        id: Date.now(),
        question: q,
        answer: data.answer || 'No answer generated.',
        sources: data.sources || [],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }

      setMessages((prev) => [...prev, newMessage])
      setQuestion('')
    } catch (err) {
      if (err.name === 'TypeError' && err.message.includes('Failed to fetch')) {
        setAskError(
          `Unable to reach backend at ${API_BASE_URL}. Please verify the FastAPI server is running with: uvicorn main:app --reload`
        )
      } else {
        setAskError(err.message || 'An error occurred while answering your question.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  const handleCopy = (text, id) => {
    navigator.clipboard.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const toggleSources = (msgId) => {
    setExpandedSources((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }))
  }

  const handleClearHistory = () => {
    setMessages([])
    setAskError(null)
  }

  const quickPrompts = [
    'Which passengers have Waiting tickets?',
    'Which passengers booked the train with the highest fare?',
    'Which passengers paid more than the average fare?',
  ]

  // Renders inline clickable citation pills for [Page X] tokens in markdown text
  const renderInlineCitations = (content) => {
    if (typeof content !== 'string') return content
    const parts = content.split(/(\[Page\s+\d+\])/g)
    if (parts.length === 1) return content

    return parts.map((part, idx) => {
      const match = part.match(/^\[Page\s+(\d+)\]$/)
      if (match) {
        const pageNum = parseInt(match[1], 10)
        return (
          <button
            key={idx}
            type="button"
            onClick={() => scrollToPage(pageNum)}
            className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[#EBF3EE] hover:bg-[#DCEAE1] text-[#2F583F] border border-[#CFE1D6] mx-0.5 align-baseline cursor-pointer transition-colors active:scale-95 shadow-2xs"
            title={`Click to scroll to Page ${pageNum}`}
          >
            <span>{part}</span>
          </button>
        )
      }
      return part
    })
  }

  // Recursive handler for React elements to process citations within markdown node children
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

  if (!hasExtractableText) {
    return (
      <div className="mt-5 p-4 rounded-xl bg-[#FFFBF2] border border-[#F3E7C4] text-[#825F18] text-[13px] flex items-center gap-2.5">
        <AlertCircle className="w-4 h-4 shrink-0 text-[#B8851B]" />
        <span>
          This document does not have extractable text (e.g. scanned image). Text questions cannot be answered until OCR is available.
        </span>
      </div>
    )
  }

  return (
    <div className="w-full mt-6 space-y-4">
      {/* Ask Anything Input Card */}
      <div className="bg-white rounded-2xl border border-[#E3E8E1] p-3.5 sm:p-4 shadow-[0_2px_14px_-3px_rgba(20,30,22,0.03)]">
        <div className="flex items-center justify-between gap-2 mb-2 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-[#3E674E] shrink-0" />
            <span className="text-[12.5px] font-medium text-[#2F3D34] truncate">
              Ask Anything about <span className="font-semibold text-[#1E2621]">"{filename}"</span>
            </span>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1 text-[11.5px] text-[#78887F] hover:text-[#9A2D2D] px-2 py-0.5 rounded hover:bg-[#FDF4F4] transition-colors cursor-pointer shrink-0"
              title="Clear Q&A history"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear chat</span>
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleAsk()
          }}
          className="relative flex items-center gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value)
              if (askError) setAskError(null)
            }}
            disabled={isLoading}
            placeholder="Ask anything about this PDF (e.g., Which passengers booked the train with the highest fare?)..."
            className="w-full pl-3.5 pr-24 py-3 text-[14px] text-[#202A23] placeholder-[#8F9E94] bg-[#FAFBF9] hover:bg-[#F7F9F6] focus:bg-white rounded-xl border border-transparent focus:border-[#C4D9CA] focus:outline-none focus:ring-3 focus:ring-[#E5EFE8] transition-all disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={isLoading || !question.trim()}
            className="absolute right-1.5 inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium bg-[#375B45] hover:bg-[#2E4E3A] text-white rounded-lg transition-all shadow-xs cursor-pointer active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Thinking...</span>
              </>
            ) : (
              <>
                <span>Ask</span>
                <Send className="w-3 h-3 stroke-[2.2]" />
              </>
            )}
          </button>
        </form>

        {/* Quick Suggestion Chips */}
        {messages.length === 0 && (
          <div className="mt-2.5 pt-2 border-t border-[#F0F2EE] flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <span className="text-[11.5px] text-[#88968E] shrink-0 mr-1">Suggested:</span>
            {quickPrompts.map((promptText, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setQuestion(promptText)
                  handleAsk(promptText)
                }}
                disabled={isLoading}
                className="text-[11.5px] text-[#4F6255] hover:text-[#1E2922] bg-[#F4F6F3] hover:bg-[#EAF0EB] px-2.5 py-1 rounded-md transition-colors shrink-0 cursor-pointer disabled:opacity-50"
              >
                {promptText}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Loading Indicator when question is processing */}
      {isLoading && (
        <div className="p-4 rounded-xl bg-white border border-[#E3E8E1] flex items-center gap-3 animate-pulse shadow-xs">
          <div className="w-8 h-8 rounded-lg bg-[#EAF2ED] text-[#345E44] flex items-center justify-center shrink-0">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
          <div>
            <p className="text-[13px] font-medium text-[#253229]">
              Consulting document knowledge base...
            </p>
            <p className="text-[11.5px] text-[#798880] mt-0.5">
              Analyzing context chunks from "{filename}" and connecting table relationships.
            </p>
          </div>
        </div>
      )}

      {/* Error Card with Retry Button */}
      {askError && (
        <div className="p-3.5 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[13px] flex items-start gap-2.5 animate-fade-in">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B83E3E]" />
          <div className="flex-1">
            <p className="font-medium text-[#8F2525]">Unable to complete request</p>
            <p className="mt-0.5 text-[#9E3939] leading-relaxed">{askError}</p>
            {lastQuestion && (
              <button
                type="button"
                onClick={() => handleAsk(lastQuestion)}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[12px] font-medium bg-[#9A2D2D] text-white hover:bg-[#832424] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retry question</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Conversation / Q&A Messages Area */}
      {messages.length > 0 && (
        <div className="space-y-4">
          {messages.map((msg) => {
            const isSourcesExpanded = !!expandedSources[msg.id]
            const isCopied = copiedId === msg.id

            // Extract unique page numbers from returned source metadata (without inventing citations)
            const uniqueSourcePages = Array.from(
              new Set(
                (msg.sources || [])
                  .map((s) => s.page_number)
                  .filter((p) => typeof p === 'number' && p > 0)
              )
            ).sort((a, b) => a - b)

            return (
              <div
                key={msg.id}
                className="bg-white rounded-2xl border border-[#E3E7E0] shadow-[0_2px_14px_-4px_rgba(20,30,22,0.03)] p-4 sm:p-5 transition-all"
              >
                {/* User's Question */}
                <div className="flex items-start gap-2.5 pb-3 border-b border-[#F0F2EE]">
                  <div className="w-6 h-6 rounded-md bg-[#F0F3EF] text-[#4F5E55] flex items-center justify-center text-[11px] font-semibold shrink-0 mt-0.5">
                    Q
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-medium text-[#1E2721] leading-snug">
                      {msg.question}
                    </p>
                    <span className="text-[11px] text-[#8A978F] mt-0.5 block">
                      {msg.timestamp}
                    </span>
                  </div>
                </div>

                {/* Assistant Answer */}
                <div className="mt-3.5 flex items-start gap-2.5">
                  <div className="w-6 h-6 rounded-md bg-[#EAF2ED] text-[#345E44] flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-3.5 h-3.5 stroke-[2.2]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[12px] font-semibold text-[#345E44]">
                        SearchMind AI
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.answer, msg.id)}
                        className="inline-flex items-center gap-1 text-[11.5px] text-[#718076] hover:text-[#212E25] px-2 py-0.5 rounded hover:bg-[#F3F6F3] transition-colors cursor-pointer"
                        title="Copy answer"
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3 h-3 text-[#37694A]" />
                            <span className="text-[#37694A]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Preserves paragraphs, lists, bold text, and markdown tables */}
                    <div className="text-[13.5px] leading-relaxed text-[#232F28] font-sans overflow-x-auto">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          h1: ({ children }) => (
                            <h1 className="text-[15px] font-bold text-[#1E2621] mt-3.5 mb-2">
                              {wrapChildrenWithCitations(children)}
                            </h1>
                          ),
                          h2: ({ children }) => (
                            <h2 className="text-[14px] font-bold text-[#1E2621] mt-3 mb-1.5">
                              {wrapChildrenWithCitations(children)}
                            </h2>
                          ),
                          h3: ({ children }) => (
                            <h3 className="text-[13.5px] font-semibold text-[#1E2621] mt-2.5 mb-1">
                              {wrapChildrenWithCitations(children)}
                            </h3>
                          ),
                          p: ({ children }) => (
                            <p className="mb-2.5 last:mb-0 leading-relaxed text-[#232F28]">
                              {wrapChildrenWithCitations(children)}
                            </p>
                          ),
                          ul: ({ children }) => (
                            <ul className="list-disc pl-5 my-2 space-y-1 text-[#2F3D34]">
                              {children}
                            </ul>
                          ),
                          ol: ({ children }) => (
                            <ol className="list-decimal pl-5 my-2 space-y-1 text-[#2F3D34]">
                              {children}
                            </ol>
                          ),
                          li: ({ children }) => (
                            <li className="leading-relaxed">
                              {wrapChildrenWithCitations(children)}
                            </li>
                          ),
                          strong: ({ children }) => (
                            <strong className="font-semibold text-[#1B251E]">
                              {wrapChildrenWithCitations(children)}
                            </strong>
                          ),
                          table: ({ children }) => (
                            <div className="my-3 overflow-x-auto rounded-xl border border-[#DCE4DD] shadow-2xs">
                              <table className="w-full text-[12.5px] border-collapse bg-white">
                                {children}
                              </table>
                            </div>
                          ),
                          thead: ({ children }) => (
                            <thead className="bg-[#EAF2ED] text-[#1E3024] font-semibold border-b border-[#D5E2D7]">
                              {children}
                            </thead>
                          ),
                          th: ({ children }) => (
                            <th className="px-3 py-2 text-left font-semibold">
                              {children}
                            </th>
                          ),
                          td: ({ children }) => (
                            <td className="px-3 py-2 border-b border-[#EEF2EC] text-[#29362E]">
                              {wrapChildrenWithCitations(children)}
                            </td>
                          ),
                          code: ({ children }) => (
                            <code className="font-mono text-[12px] bg-[#EEF2EC] text-[#284935] px-1.5 py-0.5 rounded">
                              {children}
                            </code>
                          ),
                          blockquote: ({ children }) => (
                            <blockquote className="pl-3 py-1 my-2 border-l-2 border-[#4A795B] text-[#55675D] italic">
                              {children}
                            </blockquote>
                          ),
                        }}
                      >
                        {msg.answer}
                      </ReactMarkdown>
                    </div>

                    {/* Clickable Source Page Badges from Metadata */}
                    {uniqueSourcePages.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-[#EEF2EC] flex flex-wrap items-center gap-1.5">
                        <span className="text-[11.5px] font-medium text-[#65786D] mr-1">
                          Source Pages:
                        </span>
                        {uniqueSourcePages.map((pageNum) => (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => scrollToPage(pageNum)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-[#EAF2ED] hover:bg-[#D9EADF] text-[#2E583E] border border-[#CFE1D5] transition-all cursor-pointer active:scale-95 shadow-2xs"
                            title={`Click to scroll to Page ${pageNum} in the document viewer`}
                          >
                            <FileText className="w-3 h-3 text-[#3E674E]" />
                            <span>Page {pageNum}</span>
                            <ExternalLink className="w-2.5 h-2.5 opacity-60 ml-0.5" />
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Collapsible Source Chunks Detail */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() => toggleSources(msg.id)}
                          className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#4D6254] hover:text-[#213527] transition-colors cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-[#3E674E]" />
                          <span>
                            {msg.sources.length} source {msg.sources.length === 1 ? 'chunk' : 'chunks'} retrieved
                          </span>
                          {isSourcesExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5 text-[#88988E]" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-[#88988E]" />
                          )}
                        </button>

                        {/* Collapsible Source Excerpt Cards */}
                        {isSourcesExpanded && (
                          <div className="mt-2.5 space-y-2">
                            {msg.sources.map((src, sIdx) => (
                              <div
                                key={sIdx}
                                className="p-3 rounded-xl bg-[#FAFBF9] border border-[#E9EEE7] text-[12px]"
                              >
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <button
                                    type="button"
                                    onClick={() => scrollToPage(src.page_number)}
                                    className="font-semibold text-[#293A2F] bg-[#EAF2ED] hover:bg-[#DCEAE1] px-2 py-0.5 rounded text-[11px] border border-[#D5E6DC] inline-flex items-center gap-1 cursor-pointer"
                                    title={`Click to view Page ${src.page_number}`}
                                  >
                                    <span>Page {src.page_number}</span>
                                    <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                                  </button>
                                  {src.similarity !== undefined && (
                                    <span className="text-[11px] text-[#7C8B82]">
                                      Match confidence: {Math.round(src.similarity * 100)}%
                                    </span>
                                  )}
                                </div>
                                <p className="text-[#415047] whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                                  {src.text}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
