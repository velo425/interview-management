import { supabase } from './supabase';

async function getAccessToken() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('You must be signed in.');
  return token;
}

async function api(path, { method = 'GET', body } = {}) {
  const accessToken = await getAccessToken();
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify({ ...body, accessToken }) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Google account request failed.');
  }
  return payload.data;
}

export async function fetchGmailConnections() {
  return api('/api/gmail/connections');
}

/** Start OAuth for a team member Google account (Calendar sync). */
export async function startGmailConnect(
  teamMemberId,
  { returnTo = '/dashboard/settings' } = {},
) {
  const accessToken = await getAccessToken();
  const params = new URLSearchParams({
    json: '1',
    teamMemberId,
    returnTo,
  });
  const response = await fetch(`/api/gmail/oauth/start?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Failed to start Google authorization.');
  }
  const authUrl = payload.data?.authUrl;
  if (!authUrl || !String(authUrl).startsWith('https://accounts.google.com/')) {
    throw new Error('Server returned an invalid Google authorization URL.');
  }
  return authUrl;
}

export async function disconnectGmailConnection(teamMemberId) {
  return api(`/api/gmail/connections/${teamMemberId}`, { method: 'DELETE' });
}
