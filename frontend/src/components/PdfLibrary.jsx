import React, { useState, useEffect, useCallback } from 'react'
import {
  BookOpen,
  FileText,
  Search,
  UploadCloud,
  Clock,
  Calendar,
  Sparkles,
  GraduationCap,
  MessageSquare,
  ArrowRight,
  MoreVertical,
  Pencil,
  Trash2,
  AlertCircle,
  Loader2,
  CheckCircle2,
  X,
  SlidersHorizontal,
  FolderOpen,
} from 'lucide-react'
import { API_BASE_URL } from '../config'
import { apiFetch } from '../api'

export default function PdfLibrary({
  onOpenDocument,
  onUploadNewPdf,
  currentDocumentId = null,
}) {
  const [documents, setDocuments] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [libraryError, setLibraryError] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState('recent_studied') // 'recent_studied' | 'recent_uploaded' | 'title'

  // Rename modal state
  const [renamingDoc, setRenamingDoc] = useState(null)
  const [newTitle, setNewTitle] = useState('')
  const [isRenaming, setIsRenaming] = useState(false)
  const [renameError, setRenameError] = useState(null)

  // Delete modal state
  const [deletingDoc, setDeletingDoc] = useState(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState(null)

  // Fetch saved documents from backend
  const fetchLibrary = useCallback(async () => {
    setIsLoading(true)
    setLibraryError(null)

    try {
      const params = new URLSearchParams()
      if (searchQuery.trim()) {
        params.append('search', searchQuery.trim())
      }
      if (sortBy) {
        params.append('sort_by', sortBy)
      }

      const response = await apiFetch(`${API_BASE_URL}/api/pdf/library?${params.toString()}`)
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to load saved PDF library.')
      }

      setDocuments(data.documents || [])
    } catch (err) {
      console.error('[PdfLibrary] Fetch error:', err)
      setLibraryError(err.message || 'Unable to connect to the library service.')
    } finally {
      setIsLoading(false)
    }
  }, [searchQuery, sortBy])

  useEffect(() => {
    fetchLibrary()
  }, [fetchLibrary])

  // Format dates cleanly
  const formatDate = (isoString) => {
    if (!isoString) return 'Never'
    try {
      const date = new Date(isoString)
      const now = new Date()
      const diffMs = now - date
      const diffMins = Math.floor(diffMs / 60000)
      const diffHours = Math.floor(diffMins / 60)
      const diffDays = Math.floor(diffHours / 24)

      if (diffMins < 1) return 'Just now'
      if (diffMins < 60) return `${diffMins}m ago`
      if (diffHours < 24) return `${diffHours}h ago`
      if (diffDays === 1) return 'Yesterday'
      if (diffDays < 7) return `${diffDays}d ago`

      return date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
      })
    } catch {
      return isoString
    }
  }

  // Handle document rename
  const handleStartRename = (doc, e) => {
    e?.stopPropagation()
    setRenamingDoc(doc)
    setNewTitle(doc.title || doc.original_filename)
    setRenameError(null)
  }

  const handleSaveRename = async (e) => {
    e?.preventDefault()
    if (!renamingDoc || !newTitle.trim() || isRenaming) return

    setIsRenaming(true)
    setRenameError(null)

    try {
      const response = await apiFetch(
        `${API_BASE_URL}/api/pdf/library/${renamingDoc.document_id}/rename`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: newTitle.trim() }),
        }
      )
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to rename document.')
      }

      // Update local state immediately
      setDocuments((prev) =>
        prev.map((d) =>
          d.document_id === renamingDoc.document_id
            ? { ...d, title: data.title, updated_at: data.updated_at }
            : d
        )
      )
      setRenamingDoc(null)
    } catch (err) {
      setRenameError(err.message || 'Error saving new title.')
    } finally {
      setIsRenaming(false)
    }
  }

  // Handle document deletion
  const handleStartDelete = (doc, e) => {
    e?.stopPropagation()
    setDeletingDoc(doc)
    setDeleteError(null)
  }

  const handleConfirmDelete = async () => {
    if (!deletingDoc || isDeleting) return

    setIsDeleting(true)
    setDeleteError(null)

    try {
      const response = await apiFetch(
        `${API_BASE_URL}/api/pdf/library/${deletingDoc.document_id}`,
        { method: 'DELETE' }
      )
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to delete document.')
      }

      // Remove from list
      setDocuments((prev) => prev.filter((d) => d.document_id !== deletingDoc.document_id))
      setDeletingDoc(null)
    } catch (err) {
      setDeleteError(err.message || 'Error deleting document.')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="w-full max-w-5xl mx-auto py-2">
      {/* Top Header Card */}
      <div className="bg-white rounded-2xl border border-[#E4E8E2] p-5 sm:p-6 shadow-[0_2px_16px_-4px_rgba(20,30,22,0.03)] mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC]">
                <BookOpen className="w-4.5 h-4.5 stroke-[2.2]" />
              </div>
              <h2 className="text-xl font-semibold text-[#18231C] tracking-tight">
                Saved PDF Library
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#EAF2ED] text-[#2F583F] border border-[#D3E4D7]">
                {documents.length} {documents.length === 1 ? 'Document' : 'Documents'}
              </span>
            </div>
            <p className="text-[13px] text-[#69776E] mt-1.5">
              Return to your indexed documents anytime. Study notes, exam attempts, and doubt discussions are saved automatically.
            </p>
          </div>

          <button
            type="button"
            onClick={onUploadNewPdf}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#375B45] hover:bg-[#2F4F3B] text-white text-[13.5px] font-medium transition-all shadow-xs cursor-pointer shrink-0"
          >
            <UploadCloud className="w-4 h-4 stroke-[2]" />
            <span>Upload New PDF</span>
          </button>
        </div>

        {/* Search & Sort Controls Toolbar */}
        <div className="flex flex-col sm:flex-row items-center gap-3 mt-6 pt-5 border-t border-[#EEF2EC]">
          {/* Search Input */}
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#809187]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search documents by title or filename..."
              className="w-full pl-9 pr-9 py-2 text-[13.5px] bg-[#F7F9F6] focus:bg-white text-[#1E2922] placeholder-[#8C9C93] rounded-xl border border-[#DDE4DC] focus:border-[#4B7C5C] focus:ring-2 focus:ring-[#DDEEE2] transition-all outline-hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#809187] hover:text-[#212E25] p-0.5 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sort Selector */}
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            <span className="text-[12px] font-medium text-[#738279] flex items-center gap-1">
              <SlidersHorizontal className="w-3 h-3 text-[#87998F]" />
              <span>Sort:</span>
            </span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="py-1.5 px-3 text-[12.5px] font-medium bg-[#F7F9F6] text-[#243329] border border-[#DCE4DB] rounded-xl focus:border-[#4B7C5C] focus:ring-2 focus:ring-[#DDEEE2] transition-all outline-hidden cursor-pointer"
            >
              <option value="recent_studied">Recently Studied</option>
              <option value="recent_uploaded">Recently Uploaded</option>
              <option value="title">Title (A – Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {libraryError && (
        <div className="mb-6 p-4 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[13px] flex items-start gap-3">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B83E3E]" />
          <div className="flex-1">
            <p className="font-semibold text-[#8F2525]">Unable to load library</p>
            <p className="mt-0.5 text-[#9E3939] leading-relaxed">{libraryError}</p>
          </div>
          <button
            type="button"
            onClick={fetchLibrary}
            className="px-3 py-1 bg-white border border-[#E9C4C4] text-[#8F2525] rounded-lg text-xs font-semibold hover:bg-[#FDF2F2] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-[#E8EDE6] p-5 animate-pulse flex flex-col justify-between h-48"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EBF0EA]" />
                <div className="flex-1">
                  <div className="w-3/4 h-4 bg-[#EBF0EA] rounded-md mb-2" />
                  <div className="w-1/2 h-3 bg-[#F0F4EF] rounded-md" />
                </div>
              </div>
              <div className="flex gap-2">
                <div className="w-16 h-5 bg-[#F0F4EF] rounded-full" />
                <div className="w-20 h-5 bg-[#F0F4EF] rounded-full" />
              </div>
              <div className="w-full h-8 bg-[#EBF0EA] rounded-xl" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !libraryError && documents.length === 0 && (
        <div className="bg-white rounded-2xl border border-[#E4E8E2] p-10 text-center flex flex-col items-center justify-center shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-[#F0F5F1] text-[#3B664C] flex items-center justify-center border border-[#D8E6DC] mb-4">
            <FolderOpen className="w-7 h-7 stroke-[1.8]" />
          </div>
          {searchQuery ? (
            <>
              <h3 className="text-base font-semibold text-[#1F2C24]">No documents match your search</h3>
              <p className="text-[13px] text-[#69776E] max-w-sm mt-1 mb-5">
                No saved PDFs found matching <span className="font-semibold text-[#1F2C24]">"{searchQuery}"</span>.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#EAF2ED] text-[#2F583F] border border-[#D5E5DA] hover:bg-[#DDECE1] transition-all cursor-pointer"
              >
                Clear Search
              </button>
            </>
          ) : (
            <>
              <h3 className="text-base font-semibold text-[#1F2C24]">Your Study Library is empty</h3>
              <p className="text-[13px] text-[#69776E] max-w-sm mt-1.5 mb-6">
                Upload your first lecture, textbook chapter, or assignment PDF to generate study notes, practice exams, and get instant answers.
              </p>
              <button
                type="button"
                onClick={onUploadNewPdf}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#375B45] hover:bg-[#2F4F3B] text-white text-[13px] font-medium transition-all shadow-xs cursor-pointer"
              >
                <UploadCloud className="w-4 h-4 stroke-[2]" />
                <span>Upload your first PDF</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Document Cards Grid */}
      {!isLoading && !libraryError && documents.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {documents.map((doc) => {
            const isCurrentlyActive = currentDocumentId === doc.document_id

            return (
              <div
                key={doc.document_id}
                onClick={() => onOpenDocument(doc.document_id)}
                className={`group bg-white rounded-2xl border transition-all duration-200 p-5 flex flex-col justify-between cursor-pointer hover:shadow-[0_6px_24px_-4px_rgba(25,38,29,0.08)] hover:-translate-y-0.5 ${
                  isCurrentlyActive
                    ? 'border-[#3D694E] ring-2 ring-[#E3EFE7] shadow-xs'
                    : 'border-[#E4E8E2] hover:border-[#BED6C5]'
                }`}
              >
                {/* Card Top: Icon, Title & Quick Actions */}
                <div>
                  <div className="flex items-start justify-between gap-3 mb-2.5">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] shrink-0 group-hover:bg-[#DEEFE3] transition-colors">
                        <FileText className="w-5 h-5 stroke-[2]" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3
                            className="font-semibold text-[15px] text-[#1B271F] group-hover:text-[#255037] transition-colors truncate"
                            title={doc.title}
                          >
                            {doc.title}
                          </h3>
                          {isCurrentlyActive && (
                            <span className="shrink-0 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#E6F3EA] text-[#29543A] border border-[#C5E3CE]">
                              Active
                            </span>
                          )}
                        </div>
                        <p
                          className="text-[11.5px] text-[#808F85] truncate font-mono mt-0.5"
                          title={doc.original_filename}
                        >
                          {doc.original_filename}
                        </p>
                      </div>
                    </div>

                    {/* Rename & Delete Action Buttons */}
                    <div className="flex items-center gap-1 shrink-0 -mt-1 -mr-1">
                      <button
                        type="button"
                        onClick={(e) => handleStartRename(doc, e)}
                        className="p-1.5 rounded-lg text-[#7A8A80] hover:text-[#1F2E24] hover:bg-[#F2F6F3] transition-colors cursor-pointer"
                        title="Rename document"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleStartDelete(doc, e)}
                        className="p-1.5 rounded-lg text-[#9E7B7B] hover:text-[#B33535] hover:bg-[#FDF2F2] transition-colors cursor-pointer"
                        title="Delete document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Study Status Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-3 border-t border-[#F2F5F0]">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F3F6F2] text-[#47574D] border border-[#DEE6DD]">
                      <FileText className="w-3 h-3 text-[#778A7F]" />
                      <span>{doc.page_count} {doc.page_count === 1 ? 'page' : 'pages'}</span>
                    </span>

                    {doc.has_notes ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#EBF4ED] text-[#2F583F] border border-[#CCE2D2]">
                        <Sparkles className="w-3 h-3 text-[#3E6C4E]" />
                        <span>Notes Ready</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#FAFBF9] text-[#8B9890] border border-[#E9EFE7]">
                        <span>No Notes Yet</span>
                      </span>
                    )}

                    {doc.exam_questions_count > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#EBF2F7] text-[#2D536B] border border-[#CCE0ED]">
                        <GraduationCap className="w-3 h-3 text-[#3A6B88]" />
                        <span>{doc.exam_questions_count} Qs {doc.exam_submitted ? '• Reviewed' : ''}</span>
                      </span>
                    )}

                    {doc.doubt_messages_count > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F7F2EC] text-[#694F32] border border-[#EADDCF]">
                        <MessageSquare className="w-3 h-3 text-[#876743]" />
                        <span>{doc.doubt_messages_count} doubts</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Bottom: Timestamps & Open Button */}
                <div className="flex items-center justify-between gap-3 mt-4 pt-3 border-t border-[#EEF2EC]">
                  <div className="flex items-center gap-3 text-[11.5px] text-[#78887F]">
                    <span className="flex items-center gap-1" title={`Last studied: ${doc.last_studied_at}`}>
                      <Clock className="w-3 h-3 text-[#92A398]" />
                      <span>Studied {formatDate(doc.last_studied_at)}</span>
                    </span>
                    <span className="hidden sm:inline-block text-[#D1DDD5]">•</span>
                    <span className="hidden sm:flex items-center gap-1" title={`Uploaded: ${doc.upload_date}`}>
                      <Calendar className="w-3 h-3 text-[#92A398]" />
                      <span>{formatDate(doc.upload_date)}</span>
                    </span>
                  </div>

                  <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#325940] group-hover:text-[#1B3C26] transition-colors">
                    <span>Open</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* RENAME MODAL */}
      {renamingDoc && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4">
          <div
            className="bg-white rounded-2xl border border-[#DCE4DB] shadow-xl w-full max-w-md p-6 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#EEF2EB]">
              <div className="flex items-center gap-2 text-[#1E2922]">
                <Pencil className="w-4 h-4 text-[#3E6A4F]" />
                <h3 className="font-semibold text-base">Rename Document</h3>
              </div>
              <button
                type="button"
                onClick={() => setRenamingDoc(null)}
                className="text-[#7D8F84] hover:text-[#212E26] p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRename} className="mt-4">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#697970] mb-1.5">
                Document Title
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                autoFocus
                placeholder="Enter document title..."
                className="w-full px-3.5 py-2 text-[14px] bg-[#F7F9F6] text-[#1E2922] rounded-xl border border-[#D5E0D4] focus:border-[#4B7C5C] focus:ring-2 focus:ring-[#DDEEE2] transition-all outline-hidden"
              />
              <p className="text-[11.5px] text-[#86968D] mt-1.5">
                Original file: <span className="font-mono">{renamingDoc.original_filename}</span>
              </p>

              {renameError && (
                <div className="mt-3 p-2.5 rounded-lg bg-[#FFF5F5] border border-[#F4D1D1] text-[#9A2D2D] text-xs">
                  {renameError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 mt-6 pt-3 border-t border-[#EEF2EB]">
                <button
                  type="button"
                  onClick={() => setRenamingDoc(null)}
                  disabled={isRenaming}
                  className="px-3.5 py-2 rounded-xl text-[13px] font-medium text-[#54645B] hover:bg-[#F2F5F1] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRenaming || !newTitle.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-medium bg-[#375B45] hover:bg-[#2F4F3B] disabled:opacity-50 text-white transition-all shadow-xs cursor-pointer"
                >
                  {isRenaming ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Title</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deletingDoc && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4">
          <div
            className="bg-white rounded-2xl border border-[#F3D5D5] shadow-xl w-full max-w-md p-6 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDF0F0] text-[#B83E3E] flex items-center justify-center border border-[#F3CECE] shrink-0">
                <Trash2 className="w-5 h-5 stroke-[2]" />
              </div>
              <div>
                <h3 className="font-semibold text-base text-[#1E2922]">Delete Document?</h3>
                <p className="text-xs text-[#808F85] mt-0.5">This action cannot be undone.</p>
              </div>
            </div>

            <p className="text-[13px] text-[#4E5C54] leading-relaxed mt-3">
              Are you sure you want to delete <span className="font-semibold text-[#1F2C24]">"{deletingDoc.title}"</span>?
              All associated study notes, exam question progress, vector chunks, and doubt discussions will be removed.
            </p>

            {deleteError && (
              <div className="mt-3 p-2.5 rounded-lg bg-[#FFF5F5] border border-[#F4D1D1] text-[#9A2D2D] text-xs">
                {deleteError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 mt-6 pt-3 border-t border-[#EEF2EB]">
              <button
                type="button"
                onClick={() => setDeletingDoc(null)}
                disabled={isDeleting}
                className="px-3.5 py-2 rounded-xl text-[13px] font-medium text-[#54645B] hover:bg-[#F2F5F1] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-medium bg-[#B83E3E] hover:bg-[#9B2F2F] disabled:opacity-50 text-white transition-all shadow-xs cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Document</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
