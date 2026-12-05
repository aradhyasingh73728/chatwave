import React, { useEffect, useState } from 'react';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react';
import type { CallRecord, Profile } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { Avatar } from './BrandLogo';

export function CallsScreen({
  currentUser,
  onStartCallWithPeer,
  onViewPhoto,
}: {
  currentUser: Profile;
  onStartCallWithPeer: (peer: Profile, callType: 'audio' | 'video') => void;
  onViewPhoto?: (payload: { src: string | null | undefined; name: string; subtitle?: string }) => void;
}) {
  const { configStatus } = useAuth();
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ calls: CallRecord[] }>('/api/calls/history')
      .then((res) => setCalls(res.calls))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--cw-bg)] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-6 pb-16">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--cw-text)]">Calls</h1>
          <p className="text-xs text-[var(--cw-text-muted)]">
            WebRTC audio and video call history
          </p>
        </div>

        {configStatus && !configStatus.turnConfigured && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
            STUN-only mode is active for basic connectivity testing. Production calling across strict NATs or mobile networks requires a TURN server configuration.
          </div>
        )}

        <div className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl divide-y divide-[var(--cw-border)]">
          {loading ? (
            <p className="p-6 text-xs text-[var(--cw-text-muted)]">Loading call history...</p>
          ) : calls.length === 0 ? (
            <p className="p-6 text-xs text-[var(--cw-text-muted)]">
              No calls yet. Start an audio or video call from any direct conversation.
            </p>
          ) : (
            calls.map((c) => {
              const isOutgoing = c.caller_id === currentUser.id;
              const peer = isOutgoing ? c.callee : c.caller;
              const isMissed = c.status === 'missed' || c.status === 'rejected';
              const isVideo = c.call_type.includes('video');

              return (
                <div key={c.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={peer?.avatar_url}
                      name={peer?.display_name || 'User'}
                      onClick={() =>
                        onViewPhoto?.({
                          src: peer?.avatar_url,
                          name: peer?.display_name || 'Caller',
                          subtitle: peer?.phone_number || undefined,
                        })
                      }
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold truncate ${
                          isMissed ? 'text-red-500' : 'text-[var(--cw-text)]'
                        }`}
                      >
                        {peer?.display_name || 'Unknown Caller'}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs text-[var(--cw-text-muted)] font-mono tabular-nums">
                        {isMissed ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-red-500" />
                        ) : isOutgoing ? (
                          <PhoneOutgoing className="w-3.5 h-3.5 text-[var(--cw-accent)]" />
                        ) : (
                          <PhoneIncoming className="w-3.5 h-3.5 text-[var(--cw-accent)]" />
                        )}
                        <span className="capitalize">{c.status}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {new Date(c.started_at).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {c.duration_seconds > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{c.duration_seconds}s</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  {peer && (
                    <button
                      type="button"
                      onClick={() => onStartCallWithPeer(peer, isVideo ? 'video' : 'audio')}
                      style={{
                        backgroundColor: 'var(--cw-accent-soft)',
                        color: 'var(--cw-accent-text)',
                      }}
                      className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center hover:opacity-90"
                      title={isVideo ? 'Call back with video' : 'Call back with audio'}
                    >
                      {isVideo ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
