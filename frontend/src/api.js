import { API_BASE_URL } from './config'
import { authClient } from './auth'

async function sendWithToken(url, options, token) {
  const headers = new Headers(options.headers || {})
  headers.set('Authorization', `Bearer ${token}`)
  return fetch(url, { ...options, headers })
}

export async function apiFetch(path, options = {}) {
  if (!authClient) {
    throw new Error('Authentication is not configured. Set the Supabase frontend environment variables.')
  }

  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`
  const { data, error } = await authClient.auth.getSession()
  if (error || !data.session?.access_token) {
    await authClient.auth.signOut({ scope: 'local' })
    throw new Error('Your session has expired. Please sign in again.')
  }

  let response = await sendWithToken(url, options, data.session.access_token)
  if (response.status !== 401) return response

  const refreshed = await authClient.auth.refreshSession()
  if (refreshed.error || !refreshed.data.session?.access_token) {
    await authClient.auth.signOut({ scope: 'local' })
    return response
  }

  response = await sendWithToken(url, options, refreshed.data.session.access_token)
  if (response.status === 401) {
    await authClient.auth.signOut({ scope: 'local' })
  }
  return response
}
