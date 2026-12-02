// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AuthScreen from './AuthScreen'

afterEach(cleanup)

function createClient() {
  return {
    auth: {
      signInWithPassword: vi.fn().mockResolvedValue({ data: { session: {} }, error: null }),
      signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      signInWithOAuth: vi.fn().mockResolvedValue({ data: {}, error: null }),
    },
  }
}

describe('AuthScreen', () => {
  it('submits email/password login through Supabase Auth', async () => {
    const client = createClient()
    render(<AuthScreen client={client} />)

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'learner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secure-pass' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[1])

    await waitFor(() => {
      expect(client.auth.signInWithPassword).toHaveBeenCalledWith({
        email: 'learner@example.com',
        password: 'secure-pass',
      })
    })
  })

  it('submits signup and displays the email confirmation state', async () => {
    const client = createClient()
    render(<AuthScreen client={client} />)

    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secure-pass' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => {
      expect(client.auth.signUp).toHaveBeenCalledWith({
        email: 'new@example.com',
        password: 'secure-pass',
      })
    })
    expect(await screen.findByText('Check your email to confirm your account, then sign in.')).toBeTruthy()
  })

  it('shows provider validation errors', async () => {
    const client = createClient()
    client.auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: new Error('Invalid login credentials'),
    })
    render(<AuthScreen client={client} />)

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'learner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-pass' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[1])

    expect(await screen.findByText('Invalid login credentials')).toBeTruthy()
  })

  it('shows and starts Google OAuth from both sign-in and sign-up views', async () => {
    const client = createClient()
    render(<AuthScreen client={client} />)

    expect(screen.getByRole('button', { name: /continue with google/i })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }))
    await waitFor(() => {
      expect(client.auth.signInWithOAuth).toHaveBeenLastCalledWith({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
    })

    cleanup()
    render(<AuthScreen client={createClient()} />)
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeTruthy()
  })

  it('shows an error when Supabase cannot start Google OAuth', async () => {
    const client = createClient()
    client.auth.signInWithOAuth.mockResolvedValue({
      data: {},
      error: new Error('Google provider is unavailable'),
    })
    render(<AuthScreen client={client} />)

    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }))
    expect(await screen.findByText('Google provider is unavailable')).toBeTruthy()
    expect(screen.getByRole('button', { name: /continue with google/i }).disabled).toBe(false)
  })
})
