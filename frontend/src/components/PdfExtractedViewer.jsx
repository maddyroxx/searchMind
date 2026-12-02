import React, { useState } from 'react'
import { FileText, Copy, Check, AlertCircle, ArrowUpRight, RotateCcw } from 'lucide-react'

export default function PdfExtractedViewer({
  data,
  onReset,
  initialActivePage = 1,
  onPageChange,
}) {
  const [copiedPageIndex, setCopiedPageIndex] = useState(null)
  const [activeTab, setActiveTab] = useState(
    initialActivePage ? String(initialActivePage) : 'all'
  ) // 'all' or specific page number

  const handleTabChange = (newTab) => {
    setActiveTab(newTab)
    if (onPageChange && newTab !== 'all') {
      onPageChange(Number(newTab))
    }
  }

  const handleCopyPage = (text, pageNumber) => {
    navigator.clipboard.writeText(text)
    setCopiedPageIndex(pageNumber)
    setTimeout(() => setCopiedPageIndex(null), 2000)
  }

  const { filename, total_pages, pages, has_extractable_text, message } = data

  const displayedPages =
    activeTab === 'all'
      ? pages
      : pages.filter((p) => p.page_number === Number(activeTab))

  return (
    <div className="w-full mt-6 transition-all animate-fade-in">
      {/* Overview Card */}
      <div className="bg-white rounded-2xl border border-[#E3E7E0] p-5 shadow-[0_2px_16px_-4px_rgba(20,30,22,0.04)] mb-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#EEF1EC]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] shrink-0">
              <FileText className="w-5 h-5 stroke-[2]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-[15px] text-[#1E2721] truncate max-w-sm">
                  {filename}
                </h3>
                <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-full bg-[#EAF2ED] text-[#386248] border border-[#D6E6DC]">
                  {total_pages} {total_pages === 1 ? 'page' : 'pages'}
                </span>
              </div>
              <p className="text-[12.5px] text-[#717E77] mt-0.5">
                Successfully extracted by PyMuPDF • Ready for review
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#4F5D54] hover:text-[#1F2922] bg-[#F4F6F3] hover:bg-[#EAECE7] rounded-lg transition-colors self-start sm:self-auto cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Upload another PDF</span>
          </button>
        </div>

        {/* OCR / Scanned Warning Banner if applicable */}
        {!has_extractable_text && message && (
          <div className="mt-4 p-3.5 rounded-xl bg-[#FFFBF2] border border-[#F3E7C4] text-[#825F18] text-[13px] flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B8851B]" />
            <div>
              <p className="font-medium text-[#7A5712]">Notice regarding document text</p>
              <p className="mt-0.5 text-[#8F6A1E] leading-relaxed">{message}</p>
            </div>
          </div>
        )}

        {/* Page Filter Tabs (if multiple pages) */}
        {total_pages > 1 && (
          <div className="flex items-center gap-1.5 mt-4 overflow-x-auto pb-1 pt-1 scrollbar-none">
            <span className="text-[12px] font-medium text-[#7E8B83] mr-1.5 shrink-0">
              View:
            </span>
            <button
              type="button"
              onClick={() => handleTabChange('all')}
              className={`px-2.5 py-1 text-[12px] font-medium rounded-lg transition-colors shrink-0 cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-[#3A624A] text-white shadow-xs'
                  : 'bg-[#F3F5F1] text-[#55635B] hover:bg-[#E9EDE7]'
              }`}
            >
              All Pages ({total_pages})
            </button>
            {pages.map((p) => (
              <button
                key={p.page_number}
                type="button"
                onClick={() => handleTabChange(String(p.page_number))}
                className={`px-2.5 py-1 text-[12px] font-medium rounded-lg transition-colors shrink-0 cursor-pointer ${
                  activeTab === String(p.page_number)
                    ? 'bg-[#3A624A] text-white shadow-xs'
                    : 'bg-[#F3F5F1] text-[#55635B] hover:bg-[#E9EDE7]'
                }`}
              >
                Page {p.page_number}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Pages List */}
      <div className="space-y-4">
        {displayedPages.map((page) => {
          const isCopied = copiedPageIndex === page.page_number
          const pageCharCount = page.text ? page.text.trim().length : 0

          return (
            <div
              key={page.page_number}
              id={`pdf-page-${page.page_number}`}
              className="bg-white rounded-2xl border border-[#E4E8E1] p-5 shadow-[0_2px_12px_-4px_rgba(20,30,22,0.03)] hover:border-[#D5DDD3] transition-all scroll-mt-24"
            >
              {/* Page Card Header */}
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#F0F2EE]">
                <div className="flex items-center gap-2">
                  <span className="text-[12.5px] font-semibold tracking-wide text-[#233127] bg-[#EEF4EF] px-2.5 py-0.5 rounded-md border border-[#D9E6DC]">
                    Page {page.page_number}
                  </span>
                  <span className="text-[11.5px] text-[#7F8D85]">
                    {pageCharCount > 0
                      ? `${pageCharCount} characters`
                      : 'No text extracted on this page'}
                  </span>
                </div>

                {pageCharCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleCopyPage(page.text, page.page_number)}
                    className="inline-flex items-center gap-1.5 text-[12px] text-[#57675D] hover:text-[#1E2922] px-2.5 py-1 rounded-md hover:bg-[#F3F6F3] transition-colors cursor-pointer"
                    title="Copy text of this page"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#37694A]" />
                        <span className="text-[#37694A] font-medium">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#88968E]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Page Content */}
              {pageCharCount > 0 ? (
                <div className="text-[13.5px] leading-relaxed text-[#2C3730] whitespace-pre-wrap font-sans bg-[#FAFBF9] p-4 rounded-xl border border-[#EFF2ED] max-h-96 overflow-y-auto selection:bg-[#DCEDE0]">
                  {page.text}
                </div>
              ) : (
                <div className="text-[12.5px] text-[#88958D] italic py-3 px-4 bg-[#FAFBF9] rounded-xl border border-[#EFF2ED]">
                  Empty page or image-only content (no text characters found).
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

