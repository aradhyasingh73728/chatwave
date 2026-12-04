import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import type { Profile } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { getChatSocket } from '../lib/socket';
import { WebRtcCallSession } from '../lib/webrtc';
import { Avatar } from './BrandLogo';

export interface ActiveCallState {
  callId: string;
  direction: 'outgoing' | 'incoming';
  callType: 'audio' | 'video' | 'group_audio' | 'group_video';
  peerId: string;
  peerName: string;
  peerAvatar?: string | null;
  conversationId?: string | null;
  remoteOffer?: RTCSessionDescriptionInit;
  status: 'ringing' | 'connecting' | 'connected';
}

export function CallOverlay({
  call,
  currentUser,
  onClose,
}: {
  call: ActiveCallState;
  currentUser: Profile;
  onClose: () => void;
}) {
  const isVideo = call.callType.includes('video');
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(call.status);
  const [muted, setMuted] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(isVideo);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [rtcNotice, setRtcNotice] = useState<string | null>(null);
  const [speakerOutput, setSpeakerOutput] = useState(true);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const sessionRef = useRef<WebRtcCallSession | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const attachStreams = (rtc: WebRtcCallSession) => {
    if (localVideoRef.current && rtc.localStream) {
      localVideoRef.current.srcObject = rtc.localStream;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = rtc.remoteStream;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = rtc.remoteStream;
    }
  };

  useEffect(() => {
    const socket = getChatSocket();
    if (!socket) return;

    const handleAnswered = async (payload: { callId: string; sdp: RTCSessionDescriptionInit }) => {
      if (payload.callId !== call.callId || !sessionRef.current) return;
      await sessionRef.current.applyRemoteAnswer(payload.sdp);
      setStatus('connected');
    };

    const handleIce = async (payload: { callId: string; candidate: RTCIceCandidateInit }) => {
      if (payload.callId !== call.callId || !sessionRef.current) return;
      await sessionRef.current.addRemoteIceCandidate(payload.candidate);
    };

    const handleRejectedOrEnded = (payload: { callId: string }) => {
      if (payload.callId !== call.callId) return;
      sessionRef.current?.cleanup();
      onClose();
    };

    socket.on('call:answered', handleAnswered);
    socket.on('call:ice-candidate', handleIce);
    socket.on('call:rejected', handleRejectedOrEnded);
    socket.on('call:ended', handleRejectedOrEnded);

    return () => {
      socket.off('call:answered', handleAnswered);
      socket.off('call:ice-candidate', handleIce);
      socket.off('call:rejected', handleRejectedOrEnded);
      socket.off('call:ended', handleRejectedOrEnded);
    };
  }, [call.callId, onClose]);

  // Start outgoing call offer immediately
  useEffect(() => {
    if (call.direction !== 'outgoing') return;
    let cancelled = false;

    const startOutgoing = async () => {
      try {
        const rtc = new WebRtcCallSession();
        sessionRef.current = rtc;
        rtc.onIceCandidate = (candidate) => {
          getChatSocket()?.emit('call:ice-candidate', {
            callId: call.callId,
            targetUserId: call.peerId,
            candidate,
          });
        };
        rtc.onRemoteStream = () => attachStreams(rtc);
        rtc.onConnectionStateChange = (state) => {
          if (state === 'connected') setStatus('connected');
        };

        await rtc.init(isVideo);
        if (cancelled) {
          rtc.cleanup();
          return;
        }
        if (rtc.iceConfig && !rtc.iceConfig.turnConfigured) {
          setRtcNotice(
            rtc.iceConfig.notice ||
              'STUN-only mode active for basic testing. Production calling requires a properly configured TURN server.'
          );
        }
        attachStreams(rtc);
        const offer = await rtc.createOffer();
        getChatSocket()?.emit('call:offer', {
          callId: call.callId,
          targetUserId: call.peerId,
          conversationId: call.conversationId,
          callType: call.callType,
          sdp: offer,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to access microphone/camera.');
      }
    };

    startOutgoing();
    return () => {
      cancelled = true;
      sessionRef.current?.cleanup();
    };
  }, [call.callId, call.callType, call.conversationId, call.direction, call.peerId, isVideo]);

  useEffect(() => {
    if (status === 'connected') {
      timerRef.current = setInterval(() => {
        setElapsedSeconds((s) => s + 1);
      }, 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [status]);

  const handleAcceptIncoming = async () => {
    try {
      setStatus('connecting');
      const rtc = new WebRtcCallSession();
      sessionRef.current = rtc;
      rtc.onIceCandidate = (candidate) => {
        getChatSocket()?.emit('call:ice-candidate', {
          callId: call.callId,
          targetUserId: call.peerId,
          candidate,
        });
      };
      rtc.onRemoteStream = () => attachStreams(rtc);
      rtc.onConnectionStateChange = (state) => {
        if (state === 'connected') setStatus('connected');
      };

      await rtc.init(isVideo);
      if (rtc.iceConfig && !rtc.iceConfig.turnConfigured) {
        setRtcNotice(
          rtc.iceConfig.notice ||
            'STUN-only mode active for basic testing. Production calling requires a properly configured TURN server.'
        );
      }
      attachStreams(rtc);
      if (call.remoteOffer) {
        const answer = await rtc.acceptOfferAndCreateAnswer(call.remoteOffer);
        getChatSocket()?.emit('call:answer', {
          callId: call.callId,
          targetUserId: call.peerId,
          sdp: answer,
        });
      }
      await apiRequest(`/api/calls/${call.callId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'accepted' }),
      }).catch(() => undefined);
      setStatus('connected');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start media devices.');
    }
  };

  const handleRejectOrEnd = async () => {
    const socket = getChatSocket();
    if (call.direction === 'incoming' && status === 'ringing') {
      socket?.emit('call:reject', { callId: call.callId, targetUserId: call.peerId });
      await apiRequest(`/api/calls/${call.callId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected' }),
      }).catch(() => undefined);
    } else {
      socket?.emit('call:end', { callId: call.callId, targetUserId: call.peerId });
      await apiRequest(`/api/calls/${call.callId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: status === 'connected' ? 'ended' : 'missed',
          duration_seconds: elapsedSeconds,
        }),
      }).catch(() => undefined);
    }
    sessionRef.current?.cleanup();
    onClose();
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const toggleSpeaker = async () => {
    const next = !speakerOutput;
    setSpeakerOutput(next);
    const el = (isVideo ? remoteVideoRef.current : remoteAudioRef.current) as
      | (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (el && typeof el.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        if (outputs.length > 1) {
          await el.setSinkId(outputs[next ? 0 : 1].deviceId);
        }
      } catch {
        // Browser policy blocked output switching
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 text-white flex flex-col justify-between p-4 sm:p-6 pt-safe">
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-emerald-400 font-medium">
            {isVideo ? 'End-to-End WebRTC Video Call' : 'End-to-End WebRTC Audio Call'}
          </p>
          <h2 className="font-display text-xl font-bold mt-0.5">{call.peerName}</h2>
          <p className="text-sm text-slate-400 font-mono tabular-nums mt-0.5">
            {status === 'connected'
              ? formatDuration(elapsedSeconds)
              : call.direction === 'incoming'
                ? 'Incoming call...'
                : 'Calling...'}
          </p>
        </div>
        <div className="text-xs text-slate-400">{currentUser.display_name}</div>
      </div>

      {rtcNotice && (
        <div className="mx-auto max-w-xl px-3.5 py-2 rounded-xl bg-amber-950/70 border border-amber-700/70 text-amber-200 text-xs text-center">
          {rtcNotice}
        </div>
      )}

      {error && (
        <div className="mx-auto max-w-md px-4 py-3 rounded-xl bg-red-950/80 border border-red-700 text-red-200 text-sm">
          {error}
        </div>
      )}

      <div className="relative flex-1 my-6 rounded-2xl overflow-hidden bg-slate-900 border border-slate-800 flex items-center justify-center">
        {isVideo ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover"
            />
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-4 right-4 w-32 sm:w-44 aspect-video rounded-xl object-cover border border-slate-700 bg-slate-950"
            />
          </>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <Avatar src={call.peerAvatar} name={call.peerName} size="xl" />
            <p className="text-sm text-slate-300">
              {status === 'connected' ? 'Audio connected' : 'Establishing peer connection...'}
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 pb-safe">
        {call.direction === 'incoming' && status === 'ringing' ? (
          <>
            <button
              onClick={handleRejectOrEnd}
              aria-label="Reject call"
              className="h-14 w-14 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center transition-colors"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <button
              onClick={handleAcceptIncoming}
              aria-label="Accept call"
              className="h-14 w-14 rounded-full bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center transition-colors"
            >
              <Phone className="w-6 h-6" />
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => {
                const next = !muted;
                setMuted(next);
                sessionRef.current?.setAudioMuted(next);
              }}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                muted ? 'bg-red-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
              }`}
            >
              {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {isVideo && (
              <>
                <button
                  onClick={() => {
                    const next = !videoEnabled;
                    setVideoEnabled(next);
                    sessionRef.current?.setVideoEnabled(next);
                  }}
                  aria-label={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                  className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                    !videoEnabled
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                  }`}
                >
                  {videoEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                </button>
                <button
                  onClick={() => sessionRef.current?.switchCamera().then(() => sessionRef.current && attachStreams(sessionRef.current))}
                  aria-label="Switch camera"
                  className="h-12 w-12 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center transition-colors"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              </>
            )}

            <button
              onClick={toggleSpeaker}
              aria-label="Toggle speaker"
              className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                speakerOutput ? 'bg-emerald-700 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
              }`}
            >
              <Volume2 className="w-5 h-5" />
            </button>

            <button
              onClick={handleRejectOrEnd}
              aria-label="End call"
              className="h-12 px-6 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center gap-2 font-medium text-sm transition-colors"
            >
              <PhoneOff className="w-5 h-5" />
              End
            </button>
          </>
        )}
      </div>
    </div>
  );
}
