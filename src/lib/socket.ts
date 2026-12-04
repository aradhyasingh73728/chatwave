import { io, type Socket } from 'socket.io-client';
import { getSocketBaseUrl } from './apiConfig';
import { supabase } from './supabase';

let socketInstance: Socket | null = null;
let authSyncInitialized = false;
let refreshingOnConnectError = false;

function ensureAuthSyncSubscription(): void {
  if (authSyncInitialized || !supabase) return;
  authSyncInitialized = true;

  supabase.auth.onAuthStateChange((event, session) => {
    if (!socketInstance) return;
    if (event === 'SIGNED_OUT' || !session?.access_token) {
      disconnectChatSocket();
      return;
    }

    socketInstance.auth = { token: session.access_token };
    if (event === 'TOKEN_REFRESHED' && !socketInstance.connected) {
      socketInstance.connect();
    }
  });
}

export async function connectChatSocket(): Promise<Socket | null> {
  if (!supabase) return null;
  ensureAuthSyncSubscription();

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;

  if (socketInstance) {
    socketInstance.auth = { token };
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  const targetUrl = getSocketBaseUrl() || '/';
  socketInstance = io(targetUrl, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });

  socketInstance.on('connect_error', async (err) => {
    if (!supabase || !socketInstance || refreshingOnConnectError) return;
    if (/expired|invalid|authentication/i.test(err.message || '')) {
      refreshingOnConnectError = true;
      try {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed.session?.access_token && socketInstance) {
          socketInstance.auth = { token: refreshed.session.access_token };
        }
      } finally {
        refreshingOnConnectError = false;
      }
    }
  });

  return socketInstance;
}

export function getChatSocket(): Socket | null {
  return socketInstance;
}

export function disconnectChatSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
