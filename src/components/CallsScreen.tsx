import React, { useEffect, useState } from 'react';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react';
import type { CallRecord, Profile } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { Avatar } from './BrandLogo';

export function CallsScreen({
  currentUser,
  onStartCallWithPeer,
}: {
  currentUser: Profile;
  onStartCallWithPeer: (peer: Profile, callType: 'audio' | 'video') => void;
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
    <div className="flex-1 h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Calls</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            WebRTC audio and video call history
          </p>
        </div>

        {configStatus && !configStatus.turnConfigured && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
            STUN-only mode is active for basic WebRTC connectivity testing. Production calling across strict NATs or mobile networks requires configuring a TURN server (TURN_SERVER_URL, TURN_USERNAME, TURN_CREDENTIAL).
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {loading ? (
            <p className="p-6 text-xs text-slate-500">Loading call history...</p>
          ) : calls.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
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
                    <Avatar src={peer?.avatar_url} name={peer?.display_name || 'User'} />
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold truncate ${isMissed ? 'text-red-600 dark:text-red-400' : ''}`}>
                        {peer?.display_name || 'Unknown Caller'}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 font-mono tabular-nums">
                        {isMissed ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-red-500" />
                        ) : isOutgoing ? (
                          <PhoneOutgoing className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600" />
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
                      onClick={() => onStartCallWithPeer(peer, isVideo ? 'video' : 'audio')}
                      className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900"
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
