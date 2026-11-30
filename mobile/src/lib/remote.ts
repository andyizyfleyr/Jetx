import { randomUUID } from 'expo-crypto';
import { API_URL } from './api';

export class RemoteError extends Error {
  constructor(public code: string) { super(code); }
}
export async function remote<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const url = new URL(API_URL);
  if (url.protocol !== 'https:') throw new RemoteError('HTTPS_REQUIRED');
  let response: Response | undefined;
  // Retrying the same action ID is safe if the first response was lost.
  for (let attempt = 0; attempt < (body ? 2 : 1); attempt++) {
    try {
      response = await fetch(`${url.origin}${path}`, { credentials: 'include', method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json', Origin: url.origin } : undefined, ...(body ? { body: JSON.stringify(body) } : {}) });
      break;
    } catch { if (attempt === (body ? 1 : 0)) throw new RemoteError('NETWORK'); }
  }
  if (!response) throw new RemoteError('NETWORK');
  const data = await response.json();
  if (!response.ok) throw new RemoteError(response.status === 401 ? 'AUTH_REQUIRED' : data.error || 'UNAVAILABLE');
  return data as T;
}
export const actionId = () => randomUUID();
export function message(error: unknown) {
  const code = error instanceof RemoteError ? error.code : '';
  return ({ AUTH_REQUIRED: 'Connecte-toi pour jouer.', NETWORK: 'Connexion interrompue. Vérifie le résultat avant de réessayer.', INSUFFICIENT_BALANCE: 'Solde insuffisant.', INVALID_ROUND: 'La manche vient de changer. Réessaie.', GAME_IN_PROGRESS: 'Cette case est déjà utilisée.', FREE_USED: 'Free Bet déjà utilisé.', HTTPS_REQUIRED: 'Une connexion HTTPS est requise.' } as Record<string,string>)[code] || 'Service indisponible. Réessaie.';
}
