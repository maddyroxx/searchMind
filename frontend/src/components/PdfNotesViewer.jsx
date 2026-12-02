import React, { useState, useRef, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Sparkles,
  BookOpen,
  Loader2,
  AlertCircle,
  Copy,
  Check,
  RotateCcw,
  FileText,
  ExternalLink,
  Layers,
  CheckCircle2,
  Download,
  HelpCircle,
} from 'lucide-react'
import { API_BASE_URL } from '../config'
import { apiFetch } from '../api'

export default function PdfNotesViewer({
  documentId,
  filename,
  totalPages,
  onNavigateToPage,
  onAskDoubt,
  initialNotesData = null,
  onNotesChange = null,
}) {
  const [notesData, setNotesData] = useState(initialNotesData || null)
  const [isLoading, setIsLoading] = useState(false)
  const [notesError, setNotesError] = useState(null)
  const [isCopied, setIsCopied] = useState(false)
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false)
  const [pdfError, setPdfError] = useState(null)
  const [selectedTextSnippet, setSelectedTextSnippet] = useState(null)
  const [selectionCoords, setSelectionCoords] = useState(null)

  const notesContainerRef = useRef(null)

  // Sync state if initialNotesData or documentId changes
  useEffect(() => {
    if (initialNotesData && initialNotesData.notes_markdown) {
      setNotesData(initialNotesData)
    } else if (!initialNotesData) {
      setNotesData(null)
    }
  }, [documentId, initialNotesData])

  // Listen for text selection within notes to allow "Ask about selected text"
  const handleMouseUp = () => {
    const selection = window.getSelection()
    const text = selection?.toString()?.trim()
    if (text && text.length > 5 && text.length < 400) {
      try {
        const range = selection.getRangeAt(0)
        const rect = range.getBoundingClientRect()
        setSelectedTextSnippet(text)
        setSelectionCoords({
          top: Math.max(10, rect.top - 40),
          left: Math.max(10, rect.left + rect.width / 2 - 80),
        })
      } catch {
        setSelectedTextSnippet(null)
        setSelectionCoords(null)
      }
    } else {
      setSelectedTextSnippet(null)
      setSelectionCoords(null)
    }
  }

  const handleGenerateNotes = async () => {
    if (!documentId) {
      setNotesError('Document ID is missing. Please re-upload the PDF.')
      return
    }

    if (isLoading) return

    setIsLoading(true)
    setNotesError(null)

    try {
      const response = await apiFetch(`${API_BASE_URL}/api/pdf/notes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          document_id: documentId,
          notes_style: 'study',
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to generate study notes for this document.')
      }

      setNotesData(data)
      if (onNotesChange) {
        onNotesChange(data)
      }
    } catch (err) {
      if (err.name === 'TypeError' && err.message.includes('Failed to fetch')) {
        setNotesError(
          `Unable to reach backend at ${API_BASE_URL}. Please verify the FastAPI server is running with: uvicorn main:app --reload`
        )
      } else {
        setNotesError(err.message || 'An unexpected error occurred while generating notes.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  const handleCopyNotes = () => {
    if (!notesData?.notes_markdown) return
    navigator.clipboard.writeText(notesData.notes_markdown)
    setIsCopied(true)
    setTimeout(() => setIsCopied(false), 2000)
  }

  const getCleanFilename = () => {
    if (!filename) return 'SearchMind_Study_Notes.pdf'
    const base = filename.replace(/\.[^/.]+$/, '').trim()
    const sanitized = base.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_')
    return `${sanitized || 'SearchMind'}_Study_Notes.pdf`
  }

  const handleDownloadPdf = async () => {
    if (!notesData?.notes_markdown || !notesContainerRef.current) return

    setIsDownloadingPdf(true)
    setPdfError(null)

    try {
      // Dynamically load html2pdf.js to ensure client-side browser runtime
      const html2pdfModule = await import('html2pdf.js')
      const html2pdf = html2pdfModule.default || html2pdfModule

      const printElement = notesContainerRef.current
      const safeFilename = getCleanFilename()

      const opt = {
        margin: [10, 10, 12, 10], // top, left, bottom, right in mm
        filename: safeFilename,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          logging: false,
          scrollX: 0,
          scrollY: 0,
        },
        jsPDF: {
          unit: 'mm',
          format: 'a4',
          orientation: 'portrait',
        },
        pagebreak: {
          mode: ['avoid-all', 'css', 'legacy'],
          avoid: ['h1', 'h2', 'h3', 'tr', 'thead', 'blockquote', '.page-break-avoid'],
        },
      }

      await html2pdf()
        .from(printElement)
        .set(opt)
        .toPdf()
        .get('pdf')
        .then((pdf) => {
          try {
            const totalPagesCount = pdf.internal.getNumberOfPages()
            const pageWidth = pdf.internal.pageSize.getWidth()
            const pageHeight = pdf.internal.pageSize.getHeight()

            const docLabel = filename
              ? filename.length > 40
                ? filename.slice(0, 37) + '...'
                : filename
              : 'SearchMind AI'

            for (let i = 1; i <= totalPagesCount; i++) {
              pdf.setPage(i)
              pdf.setFont('helvetica', 'normal')
              pdf.setFontSize(8)
              pdf.setTextColor(125, 138, 129)
              pdf.text(
                `${docLabel}  •  Study Notes  •  Page ${i} of ${totalPagesCount}`,
                pageWidth / 2,
                pageHeight - 5,
                { align: 'center' }
              )
            }
          } catch (pageErr) {
            console.warn('Could not inject page numbering to PDF:', pageErr)
          }
        })
        .save()
    } catch (err) {
      console.error('PDF export failed:', err)
      setPdfError('Failed to generate PDF. You can still copy the Markdown notes directly.')
    } finally {
      setIsDownloadingPdf(false)
    }
  }

  const handlePageClick = (pageNum) => {
    if (onNavigateToPage) {
      onNavigateToPage(pageNum)
    } else {
      const el = document.getElementById(`pdf-page-${pageNum}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        el.classList.add('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]')
        setTimeout(() => {
          el.classList.remove('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]')
        }, 2200)
      }
    }
  }

  // Renders inline clickable citation pills for [Page X] tokens in markdown text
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

  return (
    <div className="w-full mt-6 space-y-4">
      {/* Initial Call-to-Action Card (when notes have not been generated yet) */}
      {!notesData && !isLoading && (
        <div className="bg-white rounded-2xl border border-[#E3E8E1] p-6 sm:p-7 shadow-[0_2px_16px_-4px_rgba(20,30,22,0.03)] text-center sm:text-left transition-all">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] shrink-0 mx-auto sm:mx-0 shadow-2xs">
                <BookOpen className="w-6 h-6 stroke-[1.9]" />
              </div>
              <div>
                <h3 className="font-semibold text-[16px] text-[#1D2821]">
                  AI Study Notes Generator
                </h3>
                <p className="text-[13px] text-[#69786F] mt-1 leading-relaxed max-w-lg">
                  Synthesize the entire document into comprehensive, structured Markdown study notes. Covers main topics, key definitions, formulas, and table summaries with page citations.
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-2.5 text-[12px] text-[#78887F]">
                  <span className="inline-flex items-center gap-1 bg-[#F5F7F4] px-2.5 py-0.5 rounded-md border border-[#E5EAE3]">
                    <FileText className="w-3 h-3 text-[#3E674E]" />
                    <span>{filename}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 bg-[#F5F7F4] px-2.5 py-0.5 rounded-md border border-[#E5EAE3]">
                    <Layers className="w-3 h-3 text-[#3E674E]" />
                    <span>{totalPages} {totalPages === 1 ? 'page' : 'pages'}</span>
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateNotes}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 text-[13.5px] font-medium bg-[#375B45] hover:bg-[#2C4A37] text-white rounded-xl transition-all shadow-xs cursor-pointer active:scale-[0.98] shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate Notes</span>
            </button>
          </div>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="bg-white rounded-2xl border border-[#DCE4DD] p-7 shadow-xs flex flex-col items-center justify-center text-center animate-pulse">
          <div className="w-12 h-12 rounded-full bg-[#EBF3EE] text-[#345E44] flex items-center justify-center mb-3.5">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
          <h4 className="text-[15px] font-semibold text-[#1F2B23]">
            Generating Comprehensive Study Notes...
          </h4>
          <p className="text-[13px] text-[#6E7E74] max-w-md mt-1.5 leading-relaxed">
            Reading all {totalPages} {totalPages === 1 ? 'page' : 'pages'} of "{filename}", analyzing tables, extracting formulas, and synthesizing structured notes with verified page citations.
          </p>
          <span className="text-[11.5px] text-[#8A9A90] mt-3 bg-[#F4F6F3] px-3 py-1 rounded-full border border-[#E8EDE5]">
            Processing full document content • Avoids context truncation
          </span>
        </div>
      )}

      {/* Error Alert with Retry Option */}
      {notesError && (
        <div className="p-4 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[13px] flex items-start gap-3 animate-fade-in shadow-2xs">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B83E3E]" />
          <div className="flex-1">
            <p className="font-semibold text-[#8F2525]">Unable to generate study notes</p>
            <p className="mt-0.5 text-[#9E3939] leading-relaxed">{notesError}</p>
            <button
              type="button"
              onClick={handleGenerateNotes}
              className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium bg-[#9A2D2D] text-white hover:bg-[#832424] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry Generating Notes</span>
            </button>
          </div>
        </div>
      )}

      {/* Generated Study Notes Display Card (Targeted for PDF Export) */}
      {notesData && !isLoading && (
        <div
          ref={notesContainerRef}
          id="study-notes-export-card"
          className="bg-white rounded-2xl border border-[#E3E7E0] shadow-[0_2px_18px_-4px_rgba(20,30,22,0.04)] overflow-visible transition-all"
        >
          {/* Notes Header & Toolbar */}
          <div className="p-4 sm:p-5 border-b border-[#EEF2EC] bg-[#FAFBF9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#3D694E]" />
                <h3 className="font-semibold text-[15px] text-[#1E2822]">
                  Document Study Notes
                </h3>
                <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#EAF2ED] text-[#345E44] border border-[#D5E6DC]">
                  {notesData.notes_style || 'study'}
                </span>
              </div>
              {filename && (
                <p className="text-[13.5px] font-medium text-[#203126] mt-1">
                  {filename}
                </p>
              )}
              <p className="text-[12px] text-[#718076] mt-0.5">
                Synthesized from {notesData.total_pages || totalPages} {notesData.total_pages === 1 ? 'page' : 'pages'} with verified source references
              </p>
            </div>

            {/* Actions: Copy, Download PDF & Regenerate - Hidden from PDF canvas */}
            <div
              data-html2canvas-ignore="true"
              className="flex flex-wrap items-center gap-2 self-start sm:self-auto"
            >
              {onAskDoubt && (
                <button
                  type="button"
                  onClick={() =>
                    onAskDoubt({
                      type: 'general',
                      title: 'Study Notes Overview',
                      text: `Document: ${filename || 'Study Notes'} (${notesData.total_pages || totalPages} pages)`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#2F583F] hover:text-[#193A24] bg-[#EAF2ED] hover:bg-[#DCEAE0] rounded-lg border border-[#CFE1D6] transition-all cursor-pointer shadow-2xs"
                  title="Ask a doubt about these study notes"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#325E42]" />
                  <span>Ask a Doubt</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyNotes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#46574D] hover:text-[#1E2922] bg-white hover:bg-[#F2F5F1] rounded-lg border border-[#D8E1D9] transition-all cursor-pointer shadow-2xs"
                title="Copy markdown to clipboard"
              >
                {isCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#37694A]" />
                    <span className="text-[#37694A] font-semibold">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Notes</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={isDownloadingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#2C533A] hover:text-[#1A3825] bg-[#EAF2ED] hover:bg-[#DCEDE1] rounded-lg border border-[#CCE0D3] transition-all cursor-pointer shadow-2xs disabled:opacity-60"
                title="Download formatted Study Notes as a PDF file"
              >
                {isDownloadingPdf ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2C533A]" />
                    <span>Generating PDF...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5 text-[#366346]" />
                    <span>Download PDF</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleGenerateNotes}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#375B45] hover:text-[#233B2C] bg-white hover:bg-[#F2F5F1] rounded-lg border border-[#D8E1D9] transition-all cursor-pointer disabled:opacity-50"
                title="Generate notes again for this document"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Regenerate</span>
              </button>
            </div>
          </div>

          {/* PDF Download Error Banner if any */}
          {pdfError && (
            <div
              data-html2canvas-ignore="true"
              className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[12.5px] flex items-center justify-between gap-2 shadow-2xs"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-[#B83E3E]" />
                <span>{pdfError}</span>
              </div>
              <button
                type="button"
                onClick={() => setPdfError(null)}
                className="text-[11.5px] font-semibold underline hover:text-[#7A1D1D] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Source Pages Pill Bar */}
          {notesData.source_pages && notesData.source_pages.length > 0 && (
            <div className="px-4 sm:px-5 py-2.5 bg-[#F5F8F5] border-b border-[#EEF2EC] flex flex-wrap items-center gap-1.5 text-[12px]">
              <span className="text-[#5B6D62] font-medium mr-1 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#3D694E]" />
                <span>Source Pages:</span>
              </span>
              {notesData.source_pages.map((pageNum) => (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => handlePageClick(pageNum)}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white hover:bg-[#EAF2ED] text-[#2F583F] border border-[#D5E4D8] transition-all cursor-pointer shadow-2xs"
                  title={`Scroll to Page ${pageNum} in the document viewer`}
                >
                  <FileText className="w-2.5 h-2.5 text-[#3E674E]" />
                  <span>Page {pageNum}</span>
                  <ExternalLink className="w-2 h-2 opacity-60 ml-0.5" />
                </button>
              ))}
            </div>
          )}

          {/* Notes Content with Rich Markdown Rendering */}
          <div
            onMouseUp={handleMouseUp}
            className="p-5 sm:p-7 text-[13.5px] leading-relaxed text-[#232F28] font-sans selection:bg-[#DCEDE0] relative"
          >
            {/* Floating Selection Tooltip */}
            {selectedTextSnippet && selectionCoords && onAskDoubt && (
              <button
                type="button"
                data-html2canvas-ignore="true"
                onClick={() => {
                  onAskDoubt({
                    type: 'selection',
                    title: 'Selected Passage',
                    text: selectedTextSnippet,
                  })
                  setSelectedTextSnippet(null)
                  setSelectionCoords(null)
                }}
                style={{
                  top: `${selectionCoords.top}px`,
                  left: `${selectionCoords.left}px`,
                }}
                className="fixed z-50 inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1F2B23] text-white text-[11.5px] font-medium rounded-full shadow-lg hover:bg-[#345B42] transition-all cursor-pointer animate-fade-in"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[#9DE0B6]" />
                <span>Ask doubt about selection</span>
              </button>
            )}

            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                h1: ({ children }) => (
                  <h1
                    style={{ pageBreakAfter: 'avoid', breakAfter: 'avoid' }}
                    className="text-xl sm:text-2xl font-bold text-[#19241D] pb-3 mb-4 border-b border-[#EAEFE8] tracking-tight"
                  >
                    {wrapChildrenWithCitations(children)}
                  </h1>
                ),
                h2: ({ children }) => {
                  const headingText = typeof children === 'string'
                    ? children
                    : Array.isArray(children)
                    ? children
                        .map((c) => (typeof c === 'string' ? c : ''))
                        .join('')
                    : ''

                  return (
                    <div className="flex items-center justify-between group mt-6 mb-3 pt-3 border-t border-[#F2F5F0] first:border-0 first:pt-0">
                      <h2
                        style={{ pageBreakAfter: 'avoid', breakAfter: 'avoid' }}
                        className="text-[16px] sm:text-[17px] font-bold text-[#1E2922] tracking-tight flex items-center gap-2"
                      >
                        <span className="w-1.5 h-4 rounded-full bg-[#3D694E]" />
                        <span>{wrapChildrenWithCitations(children)}</span>
                      </h2>

                      {onAskDoubt && (
                        <button
                          type="button"
                          data-html2canvas-ignore="true"
                          onClick={() =>
                            onAskDoubt({
                              type: 'section',
                              title: headingText || 'Section Details',
                              text: headingText || 'Section concept in notes',
                            })
                          }
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity inline-flex items-center gap-1 text-[11px] font-medium text-[#2F583F] hover:text-[#193A24] bg-[#EAF2ED] hover:bg-[#DDEAE0] px-2 py-0.5 rounded-md border border-[#CCE0D3] cursor-pointer shadow-2xs"
                          title="Ask a doubt about this section in the side panel"
                        >
                          <HelpCircle className="w-3 h-3 text-[#345E44]" />
                          <span>Ask about section</span>
                        </button>
                      )}
                    </div>
                  )
                },
                h3: ({ children }) => (
                  <h3
                    style={{ pageBreakAfter: 'avoid', breakAfter: 'avoid' }}
                    className="text-[14px] sm:text-[14.5px] font-semibold text-[#202E24] mt-4 mb-2"
                  >
                    {wrapChildrenWithCitations(children)}
                  </h3>
                ),
                p: ({ children }) => (
                  <p className="mb-3 leading-relaxed text-[#2C3831] text-[13.5px]">
                    {wrapChildrenWithCitations(children)}
                  </p>
                ),
                ul: ({ children }) => (
                  <ul className="list-disc pl-5 my-2.5 space-y-1.5 text-[#2C3831]">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="list-decimal pl-5 my-2.5 space-y-1.5 text-[#2C3831]">
                    {children}
                  </ol>
                ),
                li: ({ children }) => (
                  <li className="leading-relaxed">
                    {wrapChildrenWithCitations(children)}
                  </li>
                ),
                strong: ({ children }) => (
                  <strong className="font-semibold text-[#18231C]">
                    {wrapChildrenWithCitations(children)}
                  </strong>
                ),
                table: ({ children }) => (
                  <div
                    style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
                    className="my-4 overflow-x-auto rounded-xl border border-[#DCE4DD] shadow-2xs"
                  >
                    <table
                      style={{ tableLayout: 'auto', wordBreak: 'break-word' }}
                      className="w-full text-[12.5px] border-collapse bg-white"
                    >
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
                  <th className="px-3.5 py-2.5 text-left font-semibold">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="px-3.5 py-2.5 border-b border-[#EEF2EC] text-[#29362E]">
                    {wrapChildrenWithCitations(children)}
                  </td>
                ),
                tr: ({ children }) => (
                  <tr style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                    {children}
                  </tr>
                ),
                code: ({ children }) => (
                  <code className="font-mono text-[12px] bg-[#EEF2EC] text-[#24432F] px-1.5 py-0.5 rounded font-medium">
                    {children}
                  </code>
                ),
                blockquote: ({ children }) => (
                  <blockquote
                    style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
                    className="pl-3.5 py-1.5 my-3 border-l-3 border-[#4A795B] bg-[#F7FAF7] rounded-r-lg text-[#47574D] italic"
                  >
                    {children}
                  </blockquote>
                ),
              }}
            >
              {notesData.notes_markdown}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  )
}
