import { io, type Socket } from 'socket.io-client';
import { getSocketBaseUrl } from './apiConfig';
import { supabase } from './supabase';

let socketInstance: Socket | null = null;
let authSyncInitialized = false;
let refreshingOnConnectError = false;
const socketReadyListeners = new Set<(socket: Socket) => void>();

function notifySocketReady(socket: Socket): void {
  for (const listener of socketReadyListeners) {
    try {
      listener(socket);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

export function subscribeSocketReady(listener: (socket: Socket) => void): () => void {
  socketReadyListeners.add(listener);
  if (socketInstance) {
    listener(socketInstance);
  }
  return () => {
    socketReadyListeners.delete(listener);
  };
}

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
    notifySocketReady(socketInstance);
    return socketInstance;
  }

  const targetUrl = getSocketBaseUrl() || '/';
  socketInstance = io(targetUrl, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 250,
    reconnectionDelayMax: 3000,
    timeout: 15000,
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

  notifySocketReady(socketInstance);
  return socketInstance;
}

export function ensureChatSocketConnected(): void {
  if (!socketInstance) {
    void connectChatSocket();
    return;
  }
  if (!socketInstance.connected) {
    socketInstance.connect();
  }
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
