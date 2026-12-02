import React, { useState, useEffect } from 'react'
import {
  GraduationCap,
  Sparkles,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  FileText,
  ExternalLink,
  Award,
  Layers,
  ChevronRight,
  Send,
  Sliders,
  CheckSquare,
} from 'lucide-react'
import { API_BASE_URL } from '../config'
import { apiFetch } from '../api'

export default function PdfExamViewer({
  documentId,
  filename,
  totalPages,
  onNavigateToPage,
  onAskDoubt,
  initialExamState = null,
  onExamStateChange = null,
}) {
  // Phase of exam: 'setup' | 'taking' | 'review'
  const [examPhase, setExamPhase] = useState('setup')

  // Setup options
  const [questionType, setQuestionType] = useState('mixed')
  const [difficulty, setDifficulty] = useState('mixed')
  const [questionCount, setQuestionCount] = useState(10)

  // API state
  const [isLoading, setIsLoading] = useState(false)
  const [examError, setExamError] = useState(null)
  const [examData, setExamData] = useState(null)

  // Taking state
  const [currentIndex, setCurrentIndex] = useState(0)
  const [userAnswers, setUserAnswers] = useState({})
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false)

  // Review filter
  const [reviewFilter, setReviewFilter] = useState('all') // 'all' | 'mcq' | 'self-review'

  // Restore exam state if initialExamState or documentId changes
  useEffect(() => {
    if (initialExamState && (initialExamState.examData || initialExamState.questions)) {
      const data = initialExamState.examData || {
        questions: initialExamState.questions,
        question_type: initialExamState.question_type || 'mixed',
        difficulty: initialExamState.difficulty || 'mixed',
        total_generated: initialExamState.questions?.length || 0,
      }
      setExamData(data)
      setExamPhase(initialExamState.examPhase || (initialExamState.isSubmitted ? 'review' : 'taking'))
      setCurrentIndex(initialExamState.currentIndex || 0)
      setUserAnswers(initialExamState.userAnswers || {})
      if (data.question_type) setQuestionType(data.question_type)
      if (data.difficulty) setDifficulty(data.difficulty)
    } else if (!initialExamState) {
      setExamPhase('setup')
      setExamData(null)
      setUserAnswers({})
      setCurrentIndex(0)
      setExamError(null)
    }
  }, [documentId, initialExamState])

  // Synchronize exam state changes back to parent for persistence
  useEffect(() => {
    if (examData && onExamStateChange) {
      onExamStateChange({
        examData,
        examPhase,
        currentIndex,
        userAnswers,
        isSubmitted: examPhase === 'review',
      })
    }
  }, [examData, examPhase, currentIndex, userAnswers])

  const handleGenerateExam = async () => {
    if (!documentId) {
      setExamError('Document ID is missing. Please re-upload the PDF.')
      return
    }

    if (isLoading) return

    setIsLoading(true)
    setExamError(null)

    try {
      const response = await apiFetch(`${API_BASE_URL}/api/pdf/exam`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          document_id: documentId,
          question_type: questionType,
          difficulty: difficulty,
          question_count: questionCount,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Failed to generate exam questions.')
      }

      if (!data.questions || data.questions.length === 0) {
        throw new Error(
          data.limitation_note ||
            'The uploaded document does not contain enough extractable content to generate questions.'
        )
      }

      setExamData(data)
      setUserAnswers({})
      setCurrentIndex(0)
      setExamPhase('taking')
    } catch (err) {
      if (err.name === 'TypeError' && err.message.includes('Failed to fetch')) {
        setExamError(
          `Unable to reach backend at ${API_BASE_URL}. Please ensure the FastAPI server is running with: uvicorn main:app --reload`
        )
      } else {
        setExamError(err.message || 'An unexpected error occurred while generating the exam.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  const handleSelectAnswer = (qId, answerValue) => {
    setUserAnswers((prev) => ({
      ...prev,
      [qId]: answerValue,
    }))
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

  // Scoring logic for MCQs
  const isMcqCorrect = (q) => {
    if (q.type !== 'mcq') return false
    const userAns = (userAnswers[q.id] || '').trim()
    const correctAns = (q.correct_answer || '').trim()
    if (!userAns || !correctAns) return false

    // Compare letter prefix if present (e.g. "A)")
    const userLetter = userAns.match(/^([A-D])\)/i)?.[1]?.toUpperCase()
    const correctLetter = correctAns.match(/^([A-D])\)/i)?.[1]?.toUpperCase()
    if (userLetter && correctLetter) {
      return userLetter === correctLetter
    }

    // Direct text normalization
    const cleanUser = userAns.replace(/^[A-D]\)\s*/i, '').trim().toLowerCase()
    const cleanCorrect = correctAns.replace(/^[A-D]\)\s*/i, '').trim().toLowerCase()
    return cleanUser === cleanCorrect || cleanCorrect.includes(cleanUser) || cleanUser.includes(cleanCorrect)
  }

  const questions = examData?.questions || []
  const currentQuestion = questions[currentIndex]

  const totalQuestions = questions.length
  const answeredCount = Object.keys(userAnswers).filter(
    (k) => userAnswers[k] && userAnswers[k].trim() !== ''
  ).length

  // Stats for review screen
  const mcqQuestions = questions.filter((q) => q.type === 'mcq')
  const selfReviewQuestions = questions.filter((q) => q.type !== 'mcq')
  const mcqScore = mcqQuestions.reduce((acc, q) => (isMcqCorrect(q) ? acc + 1 : acc), 0)
  const mcqPercentage = mcqQuestions.length > 0 ? Math.round((mcqScore / mcqQuestions.length) * 100) : null

  // -------------------------------------------------------------
  // VIEW 1: EXAM SETUP SCREEN
  // -------------------------------------------------------------
  if (examPhase === 'setup') {
    return (
      <div className="w-full mt-6 space-y-4">
        {/* Setup Configuration Card */}
        <div className="bg-white rounded-2xl border border-[#E3E8E1] p-6 sm:p-7 shadow-[0_2px_16px_-4px_rgba(20,30,22,0.03)] transition-all">
          <div className="flex items-start gap-4 pb-5 border-b border-[#EEF2EC]">
            <div className="w-12 h-12 rounded-xl bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] shrink-0 shadow-2xs">
              <GraduationCap className="w-6 h-6 stroke-[1.9]" />
            </div>
            <div>
              <h3 className="font-semibold text-[17px] text-[#1D2821]">
                Exam Preparation Mode
              </h3>
              <p className="text-[13px] text-[#69786F] mt-1 leading-relaxed max-w-xl">
                Generate a custom assessment grounded strictly in <strong>"{filename}"</strong>. Test your knowledge with Multiple Choice, Short Answer, or Long Analysis questions with verified page citations.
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

          {/* Setup Controls Grid */}
          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* 1. Question Type Selection */}
            <div>
              <label className="block text-[13px] font-semibold text-[#25332A] mb-2.5">
                Question Format
              </label>
              <div className="space-y-2">
                {[
                  { id: 'mixed', label: 'Mixed Format', desc: 'Balanced mix of MCQs, Short & Long' },
                  { id: 'mcq', label: 'Multiple Choice (MCQ)', desc: '4 options with 1 correct answer' },
                  { id: 'short', label: 'Short Answer', desc: 'Direct factual & conceptual questions' },
                  { id: 'long', label: 'Long Answer', desc: 'Deep synthesis & structured outlines' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setQuestionType(item.id)}
                    className={`w-full text-left p-3 rounded-xl border text-[12.5px] transition-all cursor-pointer ${
                      questionType === item.id
                        ? 'bg-[#EBF3EE] border-[#B7D4C1] text-[#1D3626] font-medium shadow-2xs'
                        : 'bg-white border-[#E2E7E0] hover:bg-[#FAFBF9] text-[#48564D]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[13px]">{item.label}</span>
                      {questionType === item.id && (
                        <span className="w-2 h-2 rounded-full bg-[#375B45]" />
                      )}
                    </div>
                    <p className="text-[11.5px] text-[#718177] mt-0.5 leading-snug">{item.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Difficulty Level */}
            <div>
              <label className="block text-[13px] font-semibold text-[#25332A] mb-2.5">
                Difficulty Level
              </label>
              <div className="space-y-2">
                {[
                  { id: 'mixed', label: 'Adaptive / Mixed', desc: 'Natural blend of easy to hard' },
                  { id: 'easy', label: 'Easy (Recall)', desc: 'Direct definitions & explicit facts' },
                  { id: 'medium', label: 'Medium (Application)', desc: 'Comprehension & comparisons' },
                  { id: 'hard', label: 'Hard (Analytical)', desc: 'Multi-step joins & calculations' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDifficulty(item.id)}
                    className={`w-full text-left p-3 rounded-xl border text-[12.5px] transition-all cursor-pointer ${
                      difficulty === item.id
                        ? 'bg-[#EBF3EE] border-[#B7D4C1] text-[#1D3626] font-medium shadow-2xs'
                        : 'bg-white border-[#E2E7E0] hover:bg-[#FAFBF9] text-[#48564D]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[13px]">{item.label}</span>
                      {difficulty === item.id && (
                        <span className="w-2 h-2 rounded-full bg-[#375B45]" />
                      )}
                    </div>
                    <p className="text-[11.5px] text-[#718177] mt-0.5 leading-snug">{item.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Number of Questions */}
            <div>
              <label className="block text-[13px] font-semibold text-[#25332A] mb-2.5">
                Number of Questions: <span className="text-[#2C533A] font-bold">{questionCount}</span>
              </label>
              <div className="p-4 rounded-xl border border-[#E2E7E0] bg-[#FAFBF9] space-y-4">
                <input
                  type="range"
                  min="5"
                  max="30"
                  step="1"
                  value={questionCount}
                  onChange={(e) => setQuestionCount(parseInt(e.target.value, 10))}
                  className="w-full accent-[#375B45] cursor-pointer"
                />
                <div className="flex justify-between text-[11.5px] text-[#7A8A80] font-medium">
                  <span>5 (Quick Quiz)</span>
                  <span>10 (Standard)</span>
                  <span>20</span>
                  <span>30 (Full Exam)</span>
                </div>

                {/* Quick preset buttons */}
                <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-[#E8EDE5]">
                  {[5, 10, 15, 20].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setQuestionCount(num)}
                      className={`py-1.5 text-center text-[12px] font-semibold rounded-lg transition-all cursor-pointer ${
                        questionCount === num
                          ? 'bg-[#375B45] text-white'
                          : 'bg-white hover:bg-[#EFF3EF] text-[#47574E] border border-[#D5E0D7]'
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                </div>
              </div>

              {/* Summary Pill */}
              <div className="mt-4 p-3 rounded-xl bg-[#F4F7F4] border border-[#DEE7E0] text-[12px] text-[#55675C] flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-[#375B45] shrink-0 mt-0.5" />
                <span>
                  Synthesizes questions across all pages of the document, referencing exact table entries, formulas, and facts.
                </span>
              </div>
            </div>
          </div>

          {/* Action Footer */}
          <div className="mt-7 pt-4 border-t border-[#EEF2EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-[12px] text-[#78887F]">
              Strictly grounded assessment • Source citations included on every question
            </span>

            <button
              type="button"
              onClick={handleGenerateExam}
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-2 px-7 py-3 text-[14px] font-medium bg-[#375B45] hover:bg-[#2C4A37] text-white rounded-xl transition-all shadow-xs cursor-pointer active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Synthesizing Exam Questions...</span>
                </>
              ) : (
                <>
                  <GraduationCap className="w-4 h-4" />
                  <span>Generate Exam</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Loading Banner */}
        {isLoading && (
          <div className="bg-white rounded-2xl border border-[#DCE4DD] p-7 shadow-xs flex flex-col items-center justify-center text-center animate-pulse">
            <div className="w-12 h-12 rounded-full bg-[#EBF3EE] text-[#345E44] flex items-center justify-center mb-3.5">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <h4 className="text-[15px] font-semibold text-[#1F2B23]">
              Generating Personalized Exam Questions...
            </h4>
            <p className="text-[13px] text-[#6E7E74] max-w-md mt-1.5 leading-relaxed">
              Reading all {totalPages} {totalPages === 1 ? 'page' : 'pages'} of "{filename}", analyzing tables, formulating options, and creating verified answer rubrics.
            </p>
          </div>
        )}

        {/* Error Alert with Retry */}
        {examError && (
          <div className="p-4 rounded-xl bg-[#FFF6F6] border border-[#F3D5D5] text-[#9A2D2D] text-[13px] flex items-start gap-3 shadow-2xs">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-[#B83E3E]" />
            <div className="flex-1">
              <p className="font-semibold text-[#8F2525]">Failed to generate exam</p>
              <p className="mt-0.5 text-[#9E3939] leading-relaxed">{examError}</p>
              <button
                type="button"
                onClick={handleGenerateExam}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium bg-[#9A2D2D] text-white hover:bg-[#832424] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Generating Exam</span>
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  // -------------------------------------------------------------
  // VIEW 2: EXAM TAKING EXPERIENCE (One question at a time)
  // -------------------------------------------------------------
  if (examPhase === 'taking' && currentQuestion) {
    const isAnswered =
      userAnswers[currentQuestion.id] &&
      userAnswers[currentQuestion.id].trim() !== ''

    return (
      <div className="w-full mt-6 space-y-4">
        {/* Exam Navigation Header */}
        <div className="bg-white rounded-2xl border border-[#E3E8E1] p-4 sm:p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#3D694E]" />
                <h3 className="font-semibold text-[15px] text-[#1E2822]">
                  Exam in Progress
                </h3>
                <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#EAF2ED] text-[#345E44] border border-[#D5E6DC]">
                  {examData.difficulty || 'mixed'}
                </span>
              </div>
              <p className="text-[12px] text-[#718076] mt-0.5">
                {filename} • {totalQuestions} {totalQuestions === 1 ? 'question' : 'questions'}
              </p>
            </div>

            {/* Answered Progress Pill & Submit Action */}
            <div className="flex items-center gap-3">
              <span className="text-[12px] font-medium text-[#46574D] bg-[#F4F6F3] px-3 py-1.5 rounded-lg border border-[#E5EAE3]">
                Answered: <strong className="text-[#2C533A]">{answeredCount}</strong> / {totalQuestions}
              </span>

              <button
                type="button"
                onClick={() => {
                  if (answeredCount < totalQuestions) {
                    setShowSubmitConfirm(true)
                  } else {
                    setExamPhase('review')
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[13px] font-medium bg-[#375B45] hover:bg-[#2C4A37] text-white shadow-2xs transition-all cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Submit Exam</span>
              </button>
            </div>
          </div>

          {/* Progress Bar & Question Step Navigation Pills */}
          <div className="mt-4 pt-3 border-t border-[#EEF2EC]">
            <div className="flex items-center justify-between text-[12px] text-[#63746A] mb-2 font-medium">
              <span>
                Question <strong>{currentIndex + 1}</strong> of {totalQuestions}
              </span>
              <span>{Math.round(((currentIndex + 1) / totalQuestions) * 100)}% through exam</span>
            </div>

            {/* Question Quick Jump Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {questions.map((q, idx) => {
                const answered = userAnswers[q.id] && userAnswers[q.id].trim() !== ''
                const isCurrent = idx === currentIndex
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`w-7 h-7 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer flex items-center justify-center ${
                      isCurrent
                        ? 'bg-[#375B45] text-white shadow-xs ring-2 ring-[#B9D5C3]'
                        : answered
                        ? 'bg-[#EBF3EE] text-[#2C533A] border border-[#CFE1D6]'
                        : 'bg-[#F5F7F4] text-[#7E8E84] hover:bg-[#EAEFEA] border border-[#E4E9E2]'
                    }`}
                    title={`Go to Question ${idx + 1} (${q.type.toUpperCase()})`}
                  >
                    {idx + 1}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Limitation Note Banner if fewer questions were generated */}
        {examData.limitation_note && (
          <div className="p-3 rounded-xl bg-[#F7F9F7] border border-[#DCE4DE] text-[12px] text-[#47574D] flex items-center gap-2 shadow-2xs">
            <Sparkles className="w-3.5 h-3.5 text-[#375B45] shrink-0" />
            <span>{examData.limitation_note}</span>
          </div>
        )}

        {/* Active Question Card */}
        <div className="bg-white rounded-2xl border border-[#E3E8E1] p-6 sm:p-7 shadow-[0_2px_18px_-4px_rgba(20,30,22,0.04)] transition-all">
          {/* Question Meta Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b border-[#EEF2EC]">
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-bold px-2.5 py-0.5 rounded-md uppercase bg-[#EBF3EE] text-[#2C533A] border border-[#CFE1D6]">
                {currentQuestion.type === 'mcq'
                  ? 'Multiple Choice'
                  : currentQuestion.type === 'short'
                  ? 'Short Answer'
                  : 'Long Answer'}
              </span>

              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded capitalize ${
                  currentQuestion.difficulty === 'easy'
                    ? 'bg-[#EEF7F0] text-[#2E6B3E]'
                    : currentQuestion.difficulty === 'hard'
                    ? 'bg-[#FFF3E8] text-[#9A4C1C]'
                    : 'bg-[#F2F4F8] text-[#3D5275]'
                }`}
              >
                {currentQuestion.difficulty}
              </span>
            </div>

            {/* Clickable Source Pages & Contextual Doubt Action */}
            <div className="flex flex-wrap items-center gap-2">
              {onAskDoubt && (
                <button
                  type="button"
                  onClick={() =>
                    onAskDoubt({
                      type: 'question',
                      title: `Question ${currentIndex + 1} (${currentQuestion.type.toUpperCase()})`,
                      text:
                        currentQuestion.question +
                        (currentQuestion.options
                          ? '\nOptions:\n' + currentQuestion.options.join('\n')
                          : ''),
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium text-[#2F583F] hover:text-[#183622] bg-[#EAF2ED] hover:bg-[#DDEAE0] rounded-lg border border-[#CCE0D3] transition-all cursor-pointer shadow-2xs"
                  title="Ask a doubt about this question in the side panel"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#325E42]" />
                  <span>Ask about this question</span>
                </button>
              )}

              {currentQuestion.source_pages && currentQuestion.source_pages.length > 0 && (
                <div className="flex items-center gap-1 text-[12px] text-[#627368]">
                  <span>Source:</span>
                  {currentQuestion.source_pages.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handlePageClick(p)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#F5F8F5] hover:bg-[#EAF2ED] text-[#2F583F] border border-[#D5E4D8] transition-all cursor-pointer shadow-2xs"
                      title={`Click to scroll to Page ${p} in the document viewer`}
                    >
                      <FileText className="w-2.5 h-2.5 text-[#3E674E]" />
                      <span>Page {p}</span>
                      <ExternalLink className="w-2 h-2 opacity-60 ml-0.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Question Text */}
          <div className="mb-6">
            <span className="text-[12px] font-bold text-[#375B45] tracking-wide uppercase">
              Question {currentIndex + 1}
            </span>
            <h4 className="text-[16px] sm:text-[17px] font-semibold text-[#18251D] mt-1 leading-snug">
              {currentQuestion.question}
            </h4>
          </div>

          {/* Answer Input Area Based on Question Type */}
          <div className="space-y-4">
            {/* 1. Multiple Choice Options */}
            {currentQuestion.type === 'mcq' && (
              <div className="space-y-2.5">
                {(currentQuestion.options || []).map((opt, idx) => {
                  const isSelected = userAnswers[currentQuestion.id] === opt
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelectAnswer(currentQuestion.id, opt)}
                      className={`w-full text-left p-3.5 sm:p-4 rounded-xl border text-[13.5px] transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? 'bg-[#EBF3EE] border-[#375B45] text-[#192A1F] font-semibold shadow-xs'
                          : 'bg-white border-[#E2E7E0] hover:bg-[#FAFBF9] text-[#2C3830]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'border-[#375B45] bg-[#375B45] text-white'
                              : 'border-[#CBD5CD] bg-white'
                          }`}
                        >
                          {isSelected && <span className="w-2 h-2 rounded-full bg-white" />}
                        </span>
                        <span>{opt}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}

            {/* 2. Short Answer Input */}
            {currentQuestion.type === 'short' && (
              <div>
                <label className="block text-[12px] font-medium text-[#5B6D62] mb-1.5">
                  Your Answer (Concise, factual response):
                </label>
                <textarea
                  rows={3}
                  value={userAnswers[currentQuestion.id] || ''}
                  onChange={(e) => handleSelectAnswer(currentQuestion.id, e.target.value)}
                  placeholder="Type your short answer here..."
                  className="w-full p-3.5 text-[13.5px] text-[#1D2921] bg-[#FAFBF9] border border-[#DCE4DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#375B45] focus:bg-white transition-all resize-y"
                />
              </div>
            )}

            {/* 3. Long Answer Input */}
            {currentQuestion.type === 'long' && (
              <div>
                <label className="block text-[12px] font-medium text-[#5B6D62] mb-1.5">
                  Your Answer (Structured analysis, key points, calculations):
                </label>
                <textarea
                  rows={6}
                  value={userAnswers[currentQuestion.id] || ''}
                  onChange={(e) => handleSelectAnswer(currentQuestion.id, e.target.value)}
                  placeholder="Write your comprehensive analysis here. Include structured points, IDs, or calculations where relevant..."
                  className="w-full p-3.5 text-[13.5px] text-[#1D2921] bg-[#FAFBF9] border border-[#DCE4DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#375B45] focus:bg-white transition-all resize-y"
                />
              </div>
            )}
          </div>

          {/* Navigation Controls */}
          <div className="mt-8 pt-5 border-t border-[#EEF2EC] flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              disabled={currentIndex === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-[#46574D] hover:text-[#1E2922] bg-white hover:bg-[#F2F5F1] rounded-lg border border-[#D8E1D9] transition-all cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>

            {currentIndex < totalQuestions - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.min(totalQuestions - 1, prev + 1))}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-medium bg-[#375B45] hover:bg-[#2C4A37] text-white rounded-lg transition-all shadow-xs cursor-pointer active:scale-98"
              >
                <span>Next Question</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (answeredCount < totalQuestions) {
                    setShowSubmitConfirm(true)
                  } else {
                    setExamPhase('review')
                  }
                }}
                className="inline-flex items-center gap-1.5 px-6 py-2 text-[13px] font-medium bg-[#2C533A] hover:bg-[#203D2A] text-white rounded-lg transition-all shadow-xs cursor-pointer active:scale-98"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Finish & Review</span>
              </button>
            )}
          </div>
        </div>

        {/* Submit Confirmation Dialog (if questions remain unanswered) */}
        {showSubmitConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl border border-[#DCE4DD] p-6 max-w-md w-full shadow-lg animate-scale-up">
              <div className="w-10 h-10 rounded-full bg-[#FFF3E8] text-[#9A4C1C] flex items-center justify-center mb-3">
                <AlertCircle className="w-5 h-5" />
              </div>
              <h3 className="text-[16px] font-semibold text-[#1F2B23]">
                Submit Exam with Unanswered Questions?
              </h3>
              <p className="text-[13px] text-[#69796F] mt-1.5 leading-relaxed">
                You have answered <strong>{answeredCount}</strong> of <strong>{totalQuestions}</strong> questions ({totalQuestions - answeredCount} unanswered). Are you ready to submit and view the answers?
              </p>

              <div className="mt-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(false)}
                  className="px-4 py-2 rounded-lg text-[13px] font-medium text-[#46574D] bg-[#F4F6F3] hover:bg-[#EAEFEA] transition-colors cursor-pointer"
                >
                  Continue Answering
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSubmitConfirm(false)
                    setExamPhase('review')
                  }}
                  className="px-4 py-2 rounded-lg text-[13px] font-medium bg-[#375B45] hover:bg-[#2C4A37] text-white transition-colors cursor-pointer"
                >
                  Yes, Submit Exam
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  // -------------------------------------------------------------
  // VIEW 3: RESULTS & QUESTION-BY-QUESTION REVIEW
  // -------------------------------------------------------------
  if (examPhase === 'review') {
    const filteredQuestions = questions.filter((q) => {
      if (reviewFilter === 'mcq') return q.type === 'mcq'
      if (reviewFilter === 'self-review') return q.type !== 'mcq'
      return true
    })

    return (
      <div className="w-full mt-6 space-y-4">
        {/* Results Overview Header Card */}
        <div className="bg-white rounded-2xl border border-[#E3E8E1] p-6 sm:p-7 shadow-[0_2px_18px_-4px_rgba(20,30,22,0.04)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#EEF2EC]">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#EAF2ED] text-[#345E44] flex items-center justify-center border border-[#D5E6DC] shrink-0 shadow-2xs">
                <Award className="w-6 h-6 stroke-[1.9]" />
              </div>
              <div>
                <h3 className="font-semibold text-[17px] text-[#1D2821]">
                  Exam Results & Answers Review
                </h3>
                <p className="text-[13px] text-[#69786F] mt-1 leading-relaxed">
                  Review your answers against the official answer keys, explanations, and model answers grounded in <strong>"{filename}"</strong>.
                </p>
              </div>
            </div>

            {/* Retake Button */}
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setExamPhase('setup')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-[#2C533A] bg-[#EAF2ED] hover:bg-[#DCEDE1] rounded-lg border border-[#CCE0D3] transition-all cursor-pointer shadow-2xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retake Exam</span>
              </button>
            </div>
          </div>

          {/* Performance Summary Metrics */}
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* 1. MCQ Score (Objective Grading) */}
            <div className="p-4 rounded-xl bg-[#FAFBF9] border border-[#E3E8E1]">
              <span className="text-[11.5px] font-semibold text-[#6E7F74] uppercase tracking-wide">
                MCQ Objective Score
              </span>
              {mcqQuestions.length > 0 ? (
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-[#1D2B22]">
                    {mcqScore} / {mcqQuestions.length}
                  </span>
                  <span
                    className={`text-[12.5px] font-semibold ${
                      mcqPercentage >= 70 ? 'text-[#2E6B3E]' : 'text-[#8F3B3B]'
                    }`}
                  >
                    ({mcqPercentage}%)
                  </span>
                </div>
              ) : (
                <p className="mt-1 text-[13px] text-[#718076]">No MCQs in this assessment</p>
              )}
            </div>

            {/* 2. Self-Review Questions Count */}
            <div className="p-4 rounded-xl bg-[#FAFBF9] border border-[#E3E8E1]">
              <span className="text-[11.5px] font-semibold text-[#6E7F74] uppercase tracking-wide">
                Self-Review Questions
              </span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-[#1D2B22]">
                  {selfReviewQuestions.length}
                </span>
                <span className="text-[12px] text-[#69796F]">
                  ({selfReviewQuestions.filter((q) => q.type === 'short').length} Short,{' '}
                  {selfReviewQuestions.filter((q) => q.type === 'long').length} Long)
                </span>
              </div>
              <p className="text-[11px] text-[#78887F] mt-0.5">
                Compare with model answers below
              </p>
            </div>

            {/* 3. Overall Completion */}
            <div className="p-4 rounded-xl bg-[#FAFBF9] border border-[#E3E8E1]">
              <span className="text-[11.5px] font-semibold text-[#6E7F74] uppercase tracking-wide">
                Completion Rate
              </span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-[#1D2B22]">
                  {answeredCount} / {totalQuestions}
                </span>
                <span className="text-[12.5px] font-semibold text-[#2C533A]">
                  ({Math.round((answeredCount / totalQuestions) * 100)}%)
                </span>
              </div>
              <p className="text-[11px] text-[#78887F] mt-0.5">
                {totalQuestions - answeredCount === 0
                  ? 'All questions attempted'
                  : `${totalQuestions - answeredCount} unattempted`}
              </p>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="mt-6 flex flex-wrap items-center gap-1.5 pt-3 border-t border-[#EEF2EC]">
            <span className="text-[12px] text-[#627368] font-medium mr-1">Filter Review:</span>
            {[
              { id: 'all', label: `All Questions (${totalQuestions})` },
              { id: 'mcq', label: `MCQs (${mcqQuestions.length})` },
              { id: 'self-review', label: `Self-Review (${selfReviewQuestions.length})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReviewFilter(f.id)}
                className={`px-3 py-1 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
                  reviewFilter === f.id
                    ? 'bg-[#375B45] text-white shadow-2xs'
                    : 'bg-[#F4F6F3] hover:bg-[#EAEFEA] text-[#47574E] border border-[#E0E6DF]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Question-by-Question Detailed Review List */}
        <div className="space-y-4">
          {filteredQuestions.map((q) => {
            const userAns = userAnswers[q.id]
            const hasAnswered = userAns && userAns.trim() !== ''
            const mcqPassed = isMcqCorrect(q)

            return (
              <div
                key={q.id}
                className="bg-white rounded-2xl border border-[#E3E8E1] p-5 sm:p-6 shadow-2xs space-y-4"
              >
                {/* Review Header Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EEF2EC]">
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] font-bold text-[#1D2821]">
                      Question {q.id}
                    </span>
                    <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded bg-[#EAF2ED] text-[#2F583F] border border-[#D5E5DA]">
                      {q.type}
                    </span>
                    <span className="text-[11px] font-medium capitalize text-[#6F7F75] bg-[#F5F7F4] px-2 py-0.5 rounded border border-[#E4EAE3]">
                      {q.difficulty}
                    </span>
                  </div>

                  {/* Status Badge & Doubt Action */}
                  <div className="flex items-center gap-2">
                    {onAskDoubt && (
                      <button
                        type="button"
                        onClick={() =>
                          onAskDoubt({
                            type: 'review',
                            title: `Question ${q.id} Review (${q.type.toUpperCase()})`,
                            text: `Question: ${q.question}\n${
                              q.options ? 'Options:\n' + q.options.join('\n') + '\n' : ''
                            }Correct Key / Model Answer: ${
                              q.correct_answer || q.model_answer || ''
                            }`,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium text-[#2F583F] hover:text-[#183622] bg-[#EAF2ED] hover:bg-[#DDEAE0] rounded-md border border-[#CCE0D3] transition-all cursor-pointer shadow-2xs"
                        title="Ask a doubt about this question or explanation"
                      >
                        <HelpCircle className="w-3 h-3 text-[#325E42]" />
                        <span>Ask Doubt</span>
                      </button>
                    )}

                    {q.type === 'mcq' ? (
                      mcqPassed ? (
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#256835] bg-[#EAF5EC] px-2.5 py-0.5 rounded-full border border-[#CDE5D2]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#256835]" />
                          <span>Correct (+1)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#9A2D2D] bg-[#FFF2F2] px-2.5 py-0.5 rounded-full border border-[#F2D0D0]">
                          <XCircle className="w-3.5 h-3.5 text-[#B83E3E]" />
                          <span>Incorrect (0)</span>
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#3D5C75] bg-[#EFF5FA] px-2.5 py-0.5 rounded-full border border-[#D0E2F0]">
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>Self-Review</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Question Text */}
                <h4 className="text-[15px] sm:text-[15.5px] font-semibold text-[#18251E] leading-snug">
                  {q.question}
                </h4>

                {/* User Answer vs Correct Answer Presentation */}
                {q.type === 'mcq' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12.5px]">
                      {(q.options || []).map((opt, oIdx) => {
                        const isUserChoice = userAns === opt
                        const isCorrectOption =
                          q.correct_answer === opt ||
                          q.correct_answer.toLowerCase().includes(opt.toLowerCase()) ||
                          opt.toLowerCase().includes(q.correct_answer.toLowerCase())

                        let cardStyle = 'bg-white border-[#E2E7E0] text-[#47574E]'
                        if (isCorrectOption) {
                          cardStyle = 'bg-[#EDF7F0] border-[#A8D4B3] text-[#1A4B27] font-semibold'
                        } else if (isUserChoice && !isCorrectOption) {
                          cardStyle = 'bg-[#FFF3F3] border-[#F2C4C4] text-[#8F2626] font-medium'
                        }

                        return (
                          <div
                            key={oIdx}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${cardStyle}`}
                          >
                            <span>{opt}</span>
                            {isCorrectOption && (
                              <span className="text-[11px] font-bold text-[#236834] uppercase tracking-wider shrink-0">
                                ✓ Correct Key
                              </span>
                            )}
                            {isUserChoice && !isCorrectOption && (
                              <span className="text-[11px] font-bold text-[#A82828] uppercase tracking-wider shrink-0">
                                ✗ Your Pick
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Short Answer Review */}
                {q.type === 'short' && (
                  <div className="space-y-3 text-[13px]">
                    <div className="p-3.5 rounded-xl bg-[#FAFBF9] border border-[#E4EAE2]">
                      <span className="text-[11.5px] font-bold text-[#627368] uppercase tracking-wide block mb-1">
                        Your Submitted Answer:
                      </span>
                      <p className="text-[#202E24] whitespace-pre-wrap">
                        {hasAnswered ? userAns : <em className="text-[#8D9B91]">No answer submitted</em>}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#EDF6F0] border border-[#CDE5D4]">
                      <span className="text-[11.5px] font-bold text-[#255C33] uppercase tracking-wide block mb-1">
                        Official Model Answer:
                      </span>
                      <p className="text-[#193F23] font-medium leading-relaxed">
                        {q.model_answer}
                      </p>
                    </div>
                  </div>
                )}

                {/* Long Answer Review */}
                {q.type === 'long' && (
                  <div className="space-y-3 text-[13px]">
                    <div className="p-3.5 rounded-xl bg-[#FAFBF9] border border-[#E4EAE2]">
                      <span className="text-[11.5px] font-bold text-[#627368] uppercase tracking-wide block mb-1">
                        Your Submitted Response:
                      </span>
                      <p className="text-[#202E24] whitespace-pre-wrap">
                        {hasAnswered ? userAns : <em className="text-[#8D9B91]">No answer submitted</em>}
                      </p>
                    </div>

                    {/* Structured Answer Outline */}
                    {q.answer_outline && q.answer_outline.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#FAFBF9] border border-[#DCE4DD]">
                        <span className="text-[11.5px] font-bold text-[#355B41] uppercase tracking-wide block mb-1.5">
                          Structured Answer Outline:
                        </span>
                        <ul className="list-disc pl-5 space-y-1 text-[#2A3B30] text-[12.5px]">
                          {q.answer_outline.map((step, sIdx) => (
                            <li key={sIdx}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Key Expected Points */}
                    {q.key_points && q.key_points.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#EDF6F0] border border-[#CDE5D4]">
                        <span className="text-[11.5px] font-bold text-[#245C32] uppercase tracking-wide block mb-1.5">
                          Key Evaluation Points Expected:
                        </span>
                        <ul className="list-disc pl-5 space-y-1 text-[#1B4325] text-[12.5px] font-medium">
                          {q.key_points.map((pt, pIdx) => (
                            <li key={pIdx}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* Explanation & Source References */}
                {q.explanation && (
                  <div className="pt-3 border-t border-[#EEF2EC] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
                    <div className="text-[#596B60] leading-relaxed">
                      <strong className="text-[#26372D]">Explanation:</strong> {q.explanation}
                    </div>

                    {q.source_pages && q.source_pages.length > 0 && (
                      <div className="flex items-center gap-1 shrink-0">
                        {q.source_pages.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => handlePageClick(p)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#F4F7F4] hover:bg-[#EAF2ED] text-[#2F583F] border border-[#D5E4D8] transition-all cursor-pointer shadow-2xs"
                            title={`Jump to Page ${p} in document`}
                          >
                            <FileText className="w-2.5 h-2.5 text-[#3E674E]" />
                            <span>Page {p}</span>
                            <ExternalLink className="w-2 h-2 opacity-60 ml-0.5" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Bottom Retake Exam Action */}
        <div className="pt-4 flex items-center justify-center">
          <button
            type="button"
            onClick={() => setExamPhase('setup')}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-[13.5px] font-medium bg-[#375B45] hover:bg-[#2C4A37] text-white shadow-xs transition-all cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Retake or Configure New Exam</span>
          </button>
        </div>
      </div>
    )
  }

  return null
}
