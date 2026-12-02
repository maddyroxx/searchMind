import { useState, useRef, useCallback } from 'react'
import {
  Search,
  FileText,
  Globe,
  UploadCloud,
  X,
  ArrowRight,
  CheckCircle2,
  Loader2,
  AlertCircle,
  BookOpen,
  Sparkles,
  GraduationCap,
  FolderOpen,
  Pencil,
  Check,
  Download,
} from 'lucide-react'
import PdfExtractedViewer from './PdfExtractedViewer'
import PdfChatArea from './PdfChatArea'
import PdfNotesViewer from './PdfNotesViewer'
import PdfExamViewer from './PdfExamViewer'
import PdfDoubtPanel from './PdfDoubtPanel'
import PdfLibrary from './PdfLibrary'
import { API_BASE_URL } from '../config'
import { apiFetch } from '../api'

export default function SearchArea({
  query,
  setQuery,
  onSearch,
  mode: externalMode,
  onModeChange,
}) {
  const [internalMode, setInternalMode] = useState('web') // 'web' | 'pdf' | 'library'
  const mode = externalMode !== undefined ? externalMode : internalMode
  const setMode = (newMode) => {
    if (onModeChange) {
      onModeChange(newMode)
    } else {
      setInternalMode(newMode)
    }
  }

  const [activePdfTab, setActivePdfTab] = useState('notes') // 'notes' | 'exam' | 'qa' | 'pages'
  const [selectedFile, setSelectedFile] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isDownloadingOriginal, setIsDownloadingOriginal] = useState(false)
  const [uploadError, setUploadError] = useState(null)
  const [extractedPdfData, setExtractedPdfData] = useState(null)
  const fileInputRef = useRef(null)

  // Document metadata & study state
  const [documentTitle, setDocumentTitle] = useState('')
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [isSavingTitle, setIsSavingTitle] = useState(false)

  // Restored persistent study data
  const [savedNotesData, setSavedNotesData] = useState(null)
  const [savedExamState, setSavedExamState] = useState(null)
  const [savedActivePage, setSavedActivePage] = useState(1)

  // Persistent Doubt Assistant State
  const [doubtMessages, setDoubtMessages] = useState([])
  const [activeDoubtContext, setActiveDoubtContext] = useState(null)
  const [isDoubtPanelOpen, setIsDoubtPanelOpen] = useState(true)

  // Loading document from library state
  const [isLoadingDoc, setIsLoadingDoc] = useState(false)
  const [docLoadError, setDocLoadError] = useState(null)

  // Debounce timer for auto-saving progress
  const autoSaveTimerRef = useRef(null)

  const syncProgressToBackend = useCallback((updates) => {
    const docId = extractedPdfData?.document_id
    if (!docId) return

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current)
    }

    autoSaveTimerRef.current = setTimeout(async () => {
      try {
        await apiFetch(`${API_BASE_URL}/api/pdf/library/${docId}/progress`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updates),
        })
      } catch (err) {
        console.warn('[SearchArea] Autosave error:', err)
      }
    }, 800)
  }, [extractedPdfData?.document_id])

  const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const validateAndSetFile = (file) => {
    setUploadError(null)
    if (!file) return

    const isPdf =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf')

    if (!isPdf) {
      setUploadError('Unsupported file type. Please select a valid PDF (.pdf) file.')
      setSelectedFile(null)
      return
    }

    setSelectedFile(file)
    setExtractedPdfData(null)
    setDocumentTitle(file.name.replace(/\.[^/.]+$/, ''))
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0])
    }
  }

  const handleFileSelect = (e) => {
    if (e.target.files && e.target.files[0]) {
      validateAndSetFile(e.target.files[0])
    }
  }

  const handleDownloadOriginal = async () => {
    const docId = extractedPdfData?.document_id
    if (!docId || isDownloadingOriginal) return

    setIsDownloadingOriginal(true)
    setUploadError(null)
    try {
      const response = await apiFetch(`${API_BASE_URL}/api/pdf/library/${docId}/file`)
      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.detail || 'Failed to download the original PDF.')
      }

      const objectUrl = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = selectedFile?.name || 'document.pdf'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch (err) {
      setUploadError(err.message || 'Unable to download the original PDF.')
    } finally {
      setIsDownloadingOriginal(false)
    }
  }

  const handleUploadAndRead = async () => {
    if (!selectedFile) {
      setUploadError('Please select a PDF file first.')
      return
    }

    setIsUploading(true)
    setUploadError(null)

    try {
      const formData = new FormData()
      formData.append('file', selectedFile)

      const response = await apiFetch(`${API_BASE_URL}/api/pdf/upload`, {
        method: 'POST',
        body: formData,
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to process the PDF document.')
      }

      setExtractedPdfData(data)
      setDocumentTitle(data.title || data.filename.replace(/\.[^/.]+$/, ''))
      setSavedNotesData(null)
      setSavedExamState(null)
      setSavedActivePage(1)
      setDoubtMessages([])
      setActivePdfTab('notes')
    } catch (err) {
      if (err.name === 'TypeError' && err.message.includes('Failed to fetch')) {
        setUploadError(
          `Unable to reach backend at ${API_BASE_URL}. Please verify that the FastAPI server is running with: uvicorn main:app --reload`
        )
      } else {
        setUploadError(err.message || 'An unexpected error occurred while reading the PDF.')
      }
    } finally {
      setIsUploading(false)
    }
  }

  // Load a saved document and its study progress from the library
  const handleOpenDocumentFromLibrary = async (docId) => {
    setIsLoadingDoc(true)
    setDocLoadError(null)

    try {
      const response = await apiFetch(`${API_BASE_URL}/api/pdf/library/${docId}`)
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to load document from library.')
      }

      const { document: docMeta, extracted_data: extData, progress } = data

      setExtractedPdfData(extData)
      setDocumentTitle(docMeta.title || extData.filename.replace(/\.[^/.]+$/, ''))
      setSelectedFile({ name: extData.filename, size: 0 })

      // Restore saved study progress
      if (progress) {
        if (progress.notes_markdown) {
          setSavedNotesData({
            document_id: docId,
            notes_markdown: progress.notes_markdown,
            source_pages: progress.notes_source_pages || [],
            total_pages: extData.total_pages,
          })
        } else {
          setSavedNotesData(null)
        }

        if (progress.exam_state) {
          setSavedExamState(progress.exam_state)
        } else {
          setSavedExamState(null)
        }

        if (Array.isArray(progress.doubt_messages)) {
          setDoubtMessages(progress.doubt_messages)
        } else {
          setDoubtMessages([])
        }

        if (progress.last_page) {
          setSavedActivePage(progress.last_page)
        }

        if (progress.active_tab) {
          setActivePdfTab(progress.active_tab)
        }
      }

      // Switch to PDF workspace view
      setMode('pdf')
    } catch (err) {
      console.error('[SearchArea] Error loading saved document:', err)
      setDocLoadError(err.message || 'Unable to open saved document.')
    } finally {
      setIsLoadingDoc(false)
    }
  }

  // Handle inline document title rename
  const handleStartEditTitle = () => {
    setTitleDraft(documentTitle)
    setIsEditingTitle(true)
  }

  const handleSaveTitle = async () => {
    const trimmed = titleDraft.trim()
    if (!trimmed || !extractedPdfData?.document_id || trimmed === documentTitle) {
      setIsEditingTitle(false)
      return
    }

    setIsSavingTitle(true)
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/api/pdf/library/${extractedPdfData.document_id}/rename`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: trimmed }),
        }
      )
      const data = await response.json()
      if (response.ok) {
        setDocumentTitle(data.title)
      }
    } catch (err) {
      console.warn('[SearchArea] Title rename error:', err)
    } finally {
      setIsSavingTitle(false)
      setIsEditingTitle(false)
    }
  }

  const handleWebSubmit = (e) => {
    e.preventDefault()
    if (onSearch) {
      onSearch({ mode: 'web', query })
    }
  }

  const handleResetPdf = () => {
    setSelectedFile(null)
    setExtractedPdfData(null)
    setDocumentTitle('')
    setSavedNotesData(null)
    setSavedExamState(null)
    setSavedActivePage(1)
    setUploadError(null)
    setActivePdfTab('notes')
    setDoubtMessages([])
    setActiveDoubtContext(null)
    setIsDoubtPanelOpen(true)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleAskDoubt = (contextObj) => {
    setActiveDoubtContext(contextObj)
    setIsDoubtPanelOpen(true)
  }

  const handleNavigateToPage = (pageNum) => {
    setActivePdfTab('pages')
    setSavedActivePage(pageNum)
    syncProgressToBackend({ last_page: pageNum, active_tab: 'pages' })

    setTimeout(() => {
      const el = document.getElementById(`pdf-page-${pageNum}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        el.classList.add('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]')
        setTimeout(() => el.classList.remove('ring-2', 'ring-[#3D694E]', 'bg-[#F2F7F3]'), 2200)
      }
    }, 120)
  }

  // Study progress change handlers
  const handleTabChange = (newTab) => {
    setActivePdfTab(newTab)
    syncProgressToBackend({ active_tab: newTab })
  }

  const handleNotesGenerated = (notesData) => {
    setSavedNotesData(notesData)
    syncProgressToBackend({
      notes_markdown: notesData.notes_markdown,
      notes_source_pages: notesData.source_pages,
      active_tab: 'notes',
    })
  }

  const handleExamStateChange = (newExamState) => {
    setSavedExamState(newExamState)
    syncProgressToBackend({
      exam_state: newExamState,
      active_tab: 'exam',
    })
  }

  const handleDoubtMessagesChange = (newMessages) => {
    setDoubtMessages(newMessages)
    syncProgressToBackend({
      doubt_messages: newMessages,
    })
  }

  const handlePageChange = (pageNum) => {
    setSavedActivePage(pageNum)
    syncProgressToBackend({
      last_page: pageNum,
      active_tab: 'pages',
    })
  }

  return (
    <div className="w-full max-w-6xl mx-auto">
      {/* Top Search / Workspace Container Card */}
      <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-[#E4E8E2] shadow-[0_4px_24px_-4px_rgba(25,35,28,0.04)] p-2 sm:p-2.5 transition-all">
        {/* Mode Switcher Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-[#F5F6F3] rounded-xl mb-2 sm:mb-3">
          <button
            type="button"
            onClick={() => setMode('web')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 text-[13.5px] font-medium rounded-lg transition-all cursor-pointer ${
              mode === 'web'
                ? 'bg-white text-[#1F2B23] shadow-xs border border-[#E3E8E1]'
                : 'text-[#69756E] hover:text-[#28362D] hover:bg-[#ECEEE8]'
            }`}
          >
            <Globe className={`w-4 h-4 ${mode === 'web' ? 'text-[#3E674E]' : 'text-[#87948D]'}`} />
            <span>Web Search</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('pdf')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 text-[13.5px] font-medium rounded-lg transition-all cursor-pointer ${
              mode === 'pdf'
                ? 'bg-white text-[#1F2B23] shadow-xs border border-[#E3E8E1]'
                : 'text-[#69756E] hover:text-[#28362D] hover:bg-[#ECEEE8]'
            }`}
          >
            <FileText className={`w-4 h-4 ${mode === 'pdf' ? 'text-[#3E674E]' : 'text-[#87948D]'}`} />
            <span>PDF Assistant</span>
            {selectedFile && (
              <span className="w-2 h-2 rounded-full bg-[#427053]" title="Document selected" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMode('library')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 text-[13.5px] font-medium rounded-lg transition-all cursor-pointer ${
              mode === 'library'
                ? 'bg-white text-[#1F2B23] shadow-xs border border-[#E3E8E1]'
                : 'text-[#69756E] hover:text-[#28362D] hover:bg-[#ECEEE8]'
            }`}
          >
            <FolderOpen className={`w-4 h-4 ${mode === 'library' ? 'text-[#3E674E]' : 'text-[#87948D]'}`} />
            <span>Saved Library</span>
          </button>
        </div>

        {/* 1. WEB SEARCH MODE */}
        {mode === 'web' && (
          <form onSubmit={handleWebSubmit} className="relative flex items-center">
            <div className="absolute left-3.5 text-[#7F8D84] flex items-center pointer-events-none">
              <Search className="w-4 h-4" />
            </div>

            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any topic, question, or study concept..."
              className="w-full pl-10 pr-28 py-3.5 text-[14.5px] text-[#222B25] placeholder-[#909D95] bg-[#FAFBF9] hover:bg-[#F7F9F6] focus:bg-white rounded-xl border border-transparent focus:border-[#C4D9CA] focus:outline-none focus:ring-3 focus:ring-[#E5EFE8] transition-all"
            />

            <button
              type="submit"
              className="absolute right-1.5 inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium bg-[#375B45] hover:bg-[#2E4E3A] text-white rounded-lg transition-all shadow-xs cursor-pointer active:scale-[0.98]"
            >
              <span>Search</span>
              <ArrowRight className="w-3.5 h-3.5 stroke-[2.2]" />
            </button>
          </form>
        )}

        {/* 2. PDF ASSISTANT MODE (Upload & Active Document Header) */}
        {mode === 'pdf' && (
          <div className="flex flex-col gap-3">
            {/* Hidden native file input */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              accept=".pdf,application/pdf"
              className="hidden"
            />

            {/* Document Loading Banner */}
            {isLoadingDoc && (
              <div className="p-4 rounded-xl bg-[#F0F5F2] border border-[#D3E4DA] text-[#2C523C] text-[13px] flex items-center justify-center gap-2.5">
                <Loader2 className="w-4 h-4 animate-spin text-[#375E46]" />
                <span>Opening saved document & restoring your study session...</span>
              </div>
            )}

            {/* Document Load Error */}
            {docLoadError && (
              <div className="p-3.5 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[13px] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B83E3E]" />
                <div className="flex-1">
                  <p className="font-medium text-[#8F2525]">Failed to open document</p>
                  <p className="mt-0.5 text-[#9E3939] leading-relaxed">{docLoadError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDocLoadError(null)}
                  className="text-[#9A2D2D] hover:text-[#641A1A] p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* State A: No file chosen yet */}
            {!selectedFile ? (
              <div>
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-7 text-center transition-all cursor-pointer flex flex-col items-center justify-center group ${
                    isDragging
                      ? 'border-[#375B45] bg-[#F2F6F3]'
                      : 'border-[#DFE4DD] hover:border-[#BED6C5] bg-[#FAFBF9] hover:bg-[#F5F8F5]'
                  }`}
                >
                  <div className="w-11 h-11 rounded-full bg-[#EBF3ED] text-[#345E44] flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
                    <UploadCloud className="w-5 h-5 stroke-[2]" />
                  </div>
                  <p className="text-[14px] font-medium text-[#222E26]">
                    Drop your PDF here, or{' '}
                    <span className="text-[#375B45] underline decoration-[#A9C8B4] underline-offset-2">
                      browse
                    </span>
                  </p>
                  <p className="text-[12px] text-[#78887F] mt-1">
                    Lectures, research papers, study guides & notes (.pdf)
                  </p>
                </div>

                {/* Quick Link to Saved Library */}
                <div className="mt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setMode('library')}
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#3E6C4E] hover:text-[#254A33] hover:underline transition-colors py-1 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Or choose from your Saved PDF Library</span>
                  </button>
                </div>
              </div>
            ) : (
              /* State B: Document Selected or Indexed */
              <div className="bg-[#FAFBF9] border border-[#E3E8E1] rounded-xl p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#EBF3ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] shrink-0">
                      <FileText className="w-4.5 h-4.5 stroke-[2]" />
                    </div>
                    <div className="min-w-0">
                      {isEditingTitle ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={titleDraft}
                            onChange={(e) => setTitleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveTitle()
                              if (e.key === 'Escape') setIsEditingTitle(false)
                            }}
                            autoFocus
                            className="text-[13.5px] font-semibold text-[#1F2C24] bg-white border border-[#3E6C4E] rounded px-2 py-0.5 outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={handleSaveTitle}
                            disabled={isSavingTitle}
                            className="p-1 rounded bg-[#3E6C4E] text-white hover:bg-[#2F533C]"
                            title="Save title"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <p
                            className="text-[13.5px] font-semibold text-[#1F2C24] truncate"
                            title={documentTitle || selectedFile.name}
                          >
                            {documentTitle || selectedFile.name}
                          </p>
                          {extractedPdfData?.document_id && (
                            <button
                              type="button"
                              onClick={handleStartEditTitle}
                              className="text-[#7F9185] hover:text-[#223328] p-0.5"
                              title="Rename document"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                      <p className="text-[11.5px] text-[#75847B]">
                        {selectedFile.size > 0 ? formatFileSize(selectedFile.size) : selectedFile.name}
                        {extractedPdfData?.document_id && ' • Saved in Library'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setMode('library')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium text-[#3E6C4E] hover:text-[#21432E] hover:bg-[#EBF3ED] rounded-lg transition-colors cursor-pointer"
                      title="Return to Saved Library"
                    >
                      <FolderOpen className="w-3 h-3" />
                      <span>Library</span>
                    </button>

                    {extractedPdfData?.has_original_pdf && (
                      <button
                        type="button"
                        onClick={handleDownloadOriginal}
                        disabled={isDownloadingOriginal}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium text-[#3E6C4E] hover:text-[#21432E] hover:bg-[#EBF3ED] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                        title="Download original PDF"
                      >
                        {isDownloadingOriginal ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        <span>Original PDF</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleResetPdf}
                      className="p-1.5 text-[#73847B] hover:text-[#232F27] hover:bg-[#ECEEE8] rounded-lg transition-colors cursor-pointer"
                      title="Upload a different PDF"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* State B.1: Upload action button if not indexed yet */}
                {!extractedPdfData ? (
                  <div className="mt-3 pt-3 border-t border-[#E8EDE6] flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleUploadAndRead}
                      disabled={isUploading}
                      className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-medium bg-[#375B45] hover:bg-[#2F4F3B] disabled:opacity-60 text-white rounded-lg transition-all shadow-xs cursor-pointer active:scale-[0.98]"
                    >
                      {isUploading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Reading and indexing PDF...</span>
                        </>
                      ) : (
                        <>
                          <BookOpen className="w-4 h-4" />
                          <span>Upload and Index</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  /* State B.2: Quick Study Actions after indexing */
                  <div className="mt-3.5 pt-3 border-t border-[#E8EDE6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium bg-[#EBF3ED] text-[#345E44] border border-[#D5E5DA]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#375F46]" />
                      <span>{extractedPdfData.total_pages} {extractedPdfData.total_pages === 1 ? 'page' : 'pages'} • Progress synced</span>
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleTabChange('notes')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-all cursor-pointer ${
                          activePdfTab === 'notes'
                            ? 'bg-[#375B45] text-white shadow-xs'
                            : 'bg-white hover:bg-[#F2F5F1] text-[#375B45] border border-[#D2E2D6]'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Study Notes</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTabChange('exam')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-all cursor-pointer ${
                          activePdfTab === 'exam'
                            ? 'bg-[#375B45] text-white shadow-xs'
                            : 'bg-white hover:bg-[#F2F5F1] text-[#375B45] border border-[#D2E2D6]'
                        }`}
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>Exam Prep</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTabChange('qa')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-all cursor-pointer ${
                          activePdfTab === 'qa'
                            ? 'bg-[#375B45] text-white shadow-xs'
                            : 'bg-white hover:bg-[#F2F5F1] text-[#47574E] border border-[#D8E1D9]'
                        }`}
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>Ask Anything</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Error Message Display */}
            {uploadError && (
              <div className="p-3.5 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[13px] flex items-start gap-2.5 animate-fade-in">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B83E3E]" />
                <div className="flex-1">
                  <p className="font-medium text-[#8F2525]">Upload error</p>
                  <p className="mt-0.5 text-[#9E3939] leading-relaxed">{uploadError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setUploadError(null)}
                  className="text-[#9A2D2D] hover:text-[#641A1A] p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3. SAVED LIBRARY MODE (Embedded in workspace) */}
        {mode === 'library' && (
          <div className="p-1">
            <PdfLibrary
              onOpenDocument={handleOpenDocumentFromLibrary}
              onUploadNewPdf={() => setMode('pdf')}
              currentDocumentId={extractedPdfData?.document_id}
            />
          </div>
        )}
      </div>

      {/* Helpful Hint (for web or pdf when no doc active) */}
      {mode !== 'library' && (
        <div className="max-w-2xl mx-auto flex items-center justify-center gap-2 mt-3 text-[12px] text-[#7F8D85]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#528263]"></span>
          <span>
            {mode === 'web'
              ? 'Web mode gathers clear answers and synthesizes verified sources.'
              : extractedPdfData
              ? 'Document indexed. Notes, exams, and doubts are saved continuously.'
              : 'PDF Assistant parses your document locally to extract pages, synthesize study notes, and answer questions.'}
          </span>
        </div>
      )}

      {/* PDF Assistant Workspace Sub-Navigation Tabs */}
      {mode === 'pdf' && extractedPdfData?.document_id && (
        <div className="flex items-center gap-1.5 p-1 bg-[#F1F3EE] rounded-xl mt-5 mb-2 max-w-md sm:max-w-xl mx-auto shadow-2xs">
          <button
            type="button"
            onClick={() => handleTabChange('notes')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 sm:px-3 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
              activePdfTab === 'notes'
                ? 'bg-white text-[#1D2921] shadow-xs border border-[#E1E6DF]'
                : 'text-[#65736B] hover:text-[#212E25]'
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 ${activePdfTab === 'notes' ? 'text-[#375B45]' : 'text-[#829288]'}`} />
            <span>Study Notes</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('exam')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 sm:px-3 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
              activePdfTab === 'exam'
                ? 'bg-white text-[#1D2921] shadow-xs border border-[#E1E6DF]'
                : 'text-[#65736B] hover:text-[#212E25]'
            }`}
          >
            <GraduationCap className={`w-3.5 h-3.5 ${activePdfTab === 'exam' ? 'text-[#375B45]' : 'text-[#829288]'}`} />
            <span>Exam Prep</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('qa')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 sm:px-3 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
              activePdfTab === 'qa'
                ? 'bg-white text-[#1D2921] shadow-xs border border-[#E1E6DF]'
                : 'text-[#65736B] hover:text-[#212E25]'
            }`}
          >
            <Search className={`w-3.5 h-3.5 ${activePdfTab === 'qa' ? 'text-[#375B45]' : 'text-[#829288]'}`} />
            <span>Ask Anything</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('pages')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 sm:px-3 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
              activePdfTab === 'pages'
                ? 'bg-white text-[#1D2921] shadow-xs border border-[#E1E6DF]'
                : 'text-[#65736B] hover:text-[#212E25]'
            }`}
          >
            <FileText className={`w-3.5 h-3.5 ${activePdfTab === 'pages' ? 'text-[#375B45]' : 'text-[#829288]'}`} />
            <span>Pages ({extractedPdfData.total_pages})</span>
          </button>
        </div>
      )}

      {/* PDF Workspace Views Container */}
      {mode === 'pdf' && extractedPdfData?.document_id && (
        <div className="w-full mt-4">
          {/* Side-by-Side Two-Column Layout for Study Notes & Exam Prep with Persistent Doubt Assistant */}
          {activePdfTab === 'notes' || activePdfTab === 'exam' ? (
            <div className="flex flex-col lg:flex-row items-start gap-5 w-full relative">
              {/* Main Reading / Exam Column (~68% on desktop if doubt panel open, 100% if collapsed) */}
              <div
                className={`transition-all duration-200 ${
                  isDoubtPanelOpen ? 'w-full lg:w-[68%]' : 'w-full'
                }`}
              >
                {/* 1. PDF Notes Generator & Viewer */}
                <div className={activePdfTab === 'notes' ? 'block' : 'hidden'}>
                  <PdfNotesViewer
                    documentId={extractedPdfData.document_id}
                    filename={extractedPdfData.filename}
                    totalPages={extractedPdfData.total_pages}
                    onNavigateToPage={handleNavigateToPage}
                    onAskDoubt={handleAskDoubt}
                    initialNotesData={savedNotesData}
                    onNotesChange={handleNotesGenerated}
                  />
                </div>

                {/* 2. PDF Exam Preparation Mode */}
                <div className={activePdfTab === 'exam' ? 'block' : 'hidden'}>
                  <PdfExamViewer
                    documentId={extractedPdfData.document_id}
                    filename={extractedPdfData.filename}
                    totalPages={extractedPdfData.total_pages}
                    onNavigateToPage={handleNavigateToPage}
                    onAskDoubt={handleAskDoubt}
                    initialExamState={savedExamState}
                    onExamStateChange={handleExamStateChange}
                  />
                </div>
              </div>

              {/* Persistent Side-by-Side Doubt Assistant Panel (~32% on desktop, slide-over drawer on mobile) */}
              <PdfDoubtPanel
                documentId={extractedPdfData.document_id}
                filename={extractedPdfData.filename}
                activeContext={activeDoubtContext}
                onClearContext={() => setActiveDoubtContext(null)}
                messages={doubtMessages}
                setMessages={handleDoubtMessagesChange}
                isOpen={isDoubtPanelOpen}
                onClose={() => setIsDoubtPanelOpen(false)}
                onToggle={() => setIsDoubtPanelOpen((prev) => !prev)}
                onNavigateToPage={handleNavigateToPage}
              />
            </div>
          ) : activePdfTab === 'qa' ? (
            /* 3. Interactive AI Question-Answering Area (Full Width Centered) */
            <div className="max-w-2xl mx-auto">
              <PdfChatArea
                documentId={extractedPdfData.document_id}
                filename={extractedPdfData.filename}
                hasExtractableText={extractedPdfData.has_extractable_text}
              />
            </div>
          ) : (
            /* 4. Extracted PDF Results Viewer (Pages & Text, Full Width Centered) */
            <div className="max-w-3xl mx-auto">
              <PdfExtractedViewer
                data={extractedPdfData}
                onReset={handleResetPdf}
                initialActivePage={savedActivePage}
                onPageChange={handlePageChange}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
