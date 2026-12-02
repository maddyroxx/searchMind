import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './api'

const authMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  refreshSession: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('./auth', () => ({
  authClient: {
    auth: {
      getSession: authMocks.getSession,
      refreshSession: authMocks.refreshSession,
      signOut: authMocks.signOut,
    },
  },
}))

describe('authenticated API helper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllGlobals()
    authMocks.getSession.mockResolvedValue({
      data: { session: { access_token: 'old-token' } },
      error: null,
    })
    authMocks.refreshSession.mockResolvedValue({
      data: { session: { access_token: 'refreshed-token' } },
      error: null,
    })
    authMocks.signOut.mockResolvedValue({ error: null })
  })

  it('attaches the session token and retries once with a refreshed token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 401 })
      .mockResolvedValueOnce({ status: 200 })
    vi.stubGlobal('fetch', fetchMock)

    const response = await apiFetch('/api/pdf/library')

    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer old-token')
    expect(fetchMock.mock.calls[1][1].headers.get('Authorization')).toBe('Bearer refreshed-token')
    expect(authMocks.refreshSession).toHaveBeenCalledTimes(1)
  })

  it('clears the local session when a refreshed token is still unauthorized', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ status: 401 })
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/pdf/library')

    expect(authMocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})
