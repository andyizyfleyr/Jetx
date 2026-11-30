import { API_URL } from './api';

// React Native's native networking cookie jar keeps the HttpOnly session cookie.
// The server checks Origin on mutations; never send account credentials over HTTP.
function accountUrl() {
  const url = new URL(API_URL);
  if (url.protocol !== 'https:') throw new Error('Une connexion HTTPS est nécessaire pour le compte.');
  return url;
}

async function request(body?: { action: 'login' | 'register' | 'logout'; username?: string; password?: string }) {
  const url = accountUrl();
  const response = await fetch(`${url.origin}/api/account`, {
    method: body ? 'POST' : 'GET',
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json', Origin: url.origin } : undefined,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Service indisponible.');
  return data;
}

export async function currentAccount(): Promise<string | null> {
  const data = await request();
  return typeof data.username === 'string' ? data.username : null;
}

export async function changeAccount(action: 'login' | 'register' | 'logout', username?: string, password?: string) {
  await request({ action, ...(action === 'logout' ? {} : { username, password }) });
}
