// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const authMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signOut: vi.fn(),
  listener: null,
}))

vi.mock('./auth', () => ({
  authClient: {
    auth: {
      getSession: authMocks.getSession,
      onAuthStateChange: authMocks.onAuthStateChange,
      signOut: authMocks.signOut,
    },
  },
}))

describe('authenticated app session', () => {
  afterEach(cleanup)

  const session = {
    user: { id: 'user-1', email: 'learner@example.com' },
    access_token: 'access-token',
  }

  beforeEach(() => {
    authMocks.listener = null
    authMocks.getSession.mockResolvedValue({ data: { session }, error: null })
    authMocks.onAuthStateChange.mockImplementation((listener) => {
      authMocks.listener = listener
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    authMocks.signOut.mockImplementation(async () => {
      authMocks.listener('SIGNED_OUT', null)
      return { error: null }
    })
  })

  it('restores a persisted session and returns to login after logout', async () => {
    render(<App />)
    expect((await screen.findAllByText('Web Search')).length).toBeGreaterThan(0)
    expect(screen.getByText('learner@example.com')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /log out/i }))

    await waitFor(() => {
      expect(screen.getByText('Sign in to your study library')).toBeTruthy()
    })
    expect(authMocks.signOut).toHaveBeenCalled()
  })

  it('shows the login screen when no persisted session exists', async () => {
    authMocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
    render(<App />)
    expect(await screen.findByText('Sign in to your study library')).toBeTruthy()
  })

  it('enters the app when Supabase reports a completed OAuth session', async () => {
    authMocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
    render(<App />)
    expect(await screen.findByText('Sign in to your study library')).toBeTruthy()

    authMocks.listener('SIGNED_IN', session)

    expect(await screen.findByText('learner@example.com')).toBeTruthy()
  })
})
