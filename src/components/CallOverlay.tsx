import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  Signal,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { Profile } from '../../shared/types';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { enterNativeAndroidPip, isNativeAndroid, syncNativeCallPipState } from '../lib/capacitor';
import { toFriendlyErrorMessage } from '../lib/errorMessages';
import { getChatSocket } from '../lib/socket';
import { WebRtcCallSession, type CallNetworkStats } from '../lib/webrtc';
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

type PreviewCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

const CORNER_CLASSES: Record<PreviewCorner, string> = {
  'bottom-right': 'bottom-4 right-4',
  'bottom-left': 'bottom-4 left-4',
  'top-right': 'top-4 right-4',
  'top-left': 'top-4 left-4',
};

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function CallOverlay({
  call,
  currentUser,
  minimized = false,
  onMinimize,
  onExpand,
  onClose,
}: {
  call: ActiveCallState;
  currentUser: Profile;
  minimized?: boolean;
  onMinimize?: () => void;
  onExpand?: () => void;
  onClose: () => void;
}) {
  const { showError, showToast } = useToast();
  const isVideo = call.callType.includes('video');

  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(call.status);
  const [reconnecting, setReconnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(isVideo);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [rtcNotice, setRtcNotice] = useState<string | null>(null);
  const [speakerOutput, setSpeakerOutput] = useState(true);
  const [networkStats, setNetworkStats] = useState<CallNetworkStats | null>(null);
  const [swappedFeeds, setSwappedFeeds] = useState(false);
  const [videoFitCover, setVideoFitCover] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [previewCorner, setPreviewCorner] = useState<PreviewCorner>('bottom-right');
  const [miniPos, setMiniPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 196) : 16,
    y: typeof window !== 'undefined' ? Math.max(76, window.innerHeight - 250) : 96,
  }));

  const stageRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const miniVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const sessionRef = useRef<WebRtcCallSession | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const previewDraggedRef = useRef(false);
  const miniDraggedRef = useRef(false);

  const attachStreams = useCallback((rtc: WebRtcCallSession | null = sessionRef.current) => {
    if (!rtc) return;
    const primaryEl = remoteVideoRef.current;
    const secondaryEl = localVideoRef.current;

    if (primaryEl) {
      const targetStream = swappedFeeds ? rtc.localStream : rtc.remoteStream;
      if (targetStream && primaryEl.srcObject !== targetStream) {
        primaryEl.srcObject = targetStream;
      }
      primaryEl.muted = swappedFeeds;
    }

    if (secondaryEl) {
      const targetStream = swappedFeeds ? rtc.remoteStream : rtc.localStream;
      if (targetStream && secondaryEl.srcObject !== targetStream) {
        secondaryEl.srcObject = targetStream;
      }
      secondaryEl.muted = !swappedFeeds;
    }

    if (miniVideoRef.current) {
      const targetStream = rtc.remoteStream.getVideoTracks().length > 0 ? rtc.remoteStream : rtc.localStream;
      if (targetStream && miniVideoRef.current.srcObject !== targetStream) {
        miniVideoRef.current.srcObject = targetStream;
      }
    }

    if (remoteAudioRef.current && remoteAudioRef.current.srcObject !== rtc.remoteStream) {
      remoteAudioRef.current.srcObject = rtc.remoteStream;
    }
  }, [swappedFeeds]);

  // Re-bind video elements cleanly whenever view switches between full/minimized/swapped
  useEffect(() => {
    attachStreams();
  }, [attachStreams, minimized, swappedFeeds, status, videoEnabled]);

  // Keep screen awake during active calls & notify Android PiP plugin
  useEffect(() => {
    let active = true;
    const acquireWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
        };
        if (nav.wakeLock && active) {
          wakeLockRef.current = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake lock unsupported or denied by battery saver
      }
    };
    void acquireWakeLock();
    void syncNativeCallPipState(true, isVideo);

    return () => {
      active = false;
      void syncNativeCallPipState(false, false);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => undefined);
        wakeLockRef.current = null;
      }
    };
  }, [isVideo]);

  // Auto-hide controls in connected video call after 4 seconds of inactivity
  const bumpControlsVisibility = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
    if (isVideo && status === 'connected' && !minimized) {
      controlsTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 4000);
    }
  }, [isVideo, minimized, status]);

  useEffect(() => {
    bumpControlsVisibility();
    return () => {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, [bumpControlsVisibility]);

  useEffect(() => {
    const socket = getChatSocket();
    if (!socket) return;

    const handleAnswered = async (payload: { callId: string; sdp: RTCSessionDescriptionInit }) => {
      if (payload.callId !== call.callId || !sessionRef.current) return;
      try {
        await sessionRef.current.applyRemoteAnswer(payload.sdp);
        setStatus('connected');
      } catch (err) {
        const msg = toFriendlyErrorMessage(err, 'Could not connect the call.');
        setError(msg);
        showError(msg);
      }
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
  }, [call.callId, onClose, showError]);

  const bindSessionCallbacks = useCallback(
    (rtc: WebRtcCallSession) => {
      rtc.onIceCandidate = (candidate) => {
        getChatSocket()?.emit('call:ice-candidate', {
          callId: call.callId,
          targetUserId: call.peerId,
          candidate,
        });
      };
      rtc.onRemoteStream = () => attachStreams(rtc);
      rtc.onConnectionStateChange = (state) => {
        if (state === 'connected') {
          setStatus('connected');
          setReconnecting(false);
        } else if (state === 'disconnected' || state === 'failed') {
          setReconnecting(true);
        }
      };
      rtc.onStatsUpdate = (stats) => {
        setNetworkStats(stats);
      };
    },
    [attachStreams, call.callId, call.peerId]
  );

  // Start outgoing call offer immediately
  useEffect(() => {
    if (call.direction !== 'outgoing') return;
    let cancelled = false;

    const startOutgoing = async () => {
      try {
        const rtc = new WebRtcCallSession();
        sessionRef.current = rtc;
        bindSessionCallbacks(rtc);

        await rtc.init(isVideo);
        if (cancelled) {
          rtc.cleanup();
          return;
        }
        if (rtc.iceConfig && !rtc.iceConfig.turnConfigured) {
          setRtcNotice(
            rtc.iceConfig.notice ||
              'Direct peer connection active. Some mobile networks may require a relay server.'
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
        const msg = toFriendlyErrorMessage(err, 'Unable to access microphone or camera.');
        setError(msg);
      }
    };

    void startOutgoing();
    return () => {
      cancelled = true;
      sessionRef.current?.cleanup();
      sessionRef.current = null;
    };
  }, [attachStreams, bindSessionCallbacks, call.callId, call.callType, call.conversationId, call.direction, call.peerId, isVideo]);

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
      setError(null);
      setStatus('connecting');
      const rtc = new WebRtcCallSession();
      sessionRef.current = rtc;
      bindSessionCallbacks(rtc);

      await rtc.init(isVideo);
      if (rtc.iceConfig && !rtc.iceConfig.turnConfigured) {
        setRtcNotice(
          rtc.iceConfig.notice ||
            'Direct peer connection active. Some mobile networks may require a relay server.'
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
      const msg = toFriendlyErrorMessage(err, 'Could not start call media devices.');
      setError(msg);
      showError(msg);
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
    sessionRef.current = null;
    onClose();
  };

  const handleSwitchCamera = async () => {
    try {
      const updated = await sessionRef.current?.switchCamera();
      if (updated && sessionRef.current) {
        setFacingMode(sessionRef.current.facingMode);
        attachStreams(sessionRef.current);
      }
    } catch (err) {
      showError(err, 'Could not switch camera.');
    }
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

  const handleEnterPictureInPicture = async () => {
    if (isNativeAndroid()) {
      const entered = await enterNativeAndroidPip();
      if (!entered) {
        onMinimize?.();
      }
      return;
    }

    const docWithPip = document as Document & {
      pictureInPictureEnabled?: boolean;
      pictureInPictureElement?: Element | null;
      exitPictureInPicture?: () => Promise<void>;
    };
    const videoEl = remoteVideoRef.current as
      | (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> })
      | null;

    if (docWithPip.pictureInPictureEnabled && videoEl && typeof videoEl.requestPictureInPicture === 'function') {
      try {
        if (docWithPip.pictureInPictureElement) {
          await docWithPip.exitPictureInPicture?.();
        } else {
          await videoEl.requestPictureInPicture();
          onMinimize?.();
        }
        return;
      } catch {
        showToast('Minimized call window inside ChatWave.', 'info');
      }
    }
    onMinimize?.();
  };

  const startLocalPreviewDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    const startX = e.clientX;
    const startY = e.clientY;
    previewDraggedRef.current = false;

    const onMove = (moveEv: PointerEvent) => {
      if (Math.hypot(moveEv.clientX - startX, moveEv.clientY - startY) > 10) {
        previewDraggedRef.current = true;
      }
    };

    const onUp = (upEv: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!previewDraggedRef.current || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const horizontal = upEv.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
      const vertical = upEv.clientY - rect.top < rect.height / 2 ? 'top' : 'bottom';
      setPreviewCorner(`${vertical}-${horizontal}` as PreviewCorner);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startMiniWindowDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const originX = miniPos.x;
    const originY = miniPos.y;
    miniDraggedRef.current = false;

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (Math.hypot(dx, dy) > 6) {
        miniDraggedRef.current = true;
      }
      const maxX = Math.max(12, window.innerWidth - 188);
      const maxY = Math.max(12, window.innerHeight - 220);
      setMiniPos({
        x: Math.min(maxX, Math.max(12, originX + dx)),
        y: Math.min(maxY, Math.max(12, originY + dy)),
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const qualityLabel =
    reconnecting
      ? 'Reconnecting'
      : networkStats?.quality === 'low'
        ? 'Low'
        : networkStats?.quality === 'medium'
          ? 'Fair'
          : 'HD';

  const qualityColor =
    reconnecting
      ? 'text-amber-300'
      : networkStats?.quality === 'low'
        ? 'text-red-400'
        : networkStats?.quality === 'medium'
          ? 'text-amber-300'
          : 'text-emerald-400';

  const primaryMirrored = swappedFeeds && facingMode === 'user';
  const secondaryMirrored = !swappedFeeds && facingMode === 'user';

  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {minimized ? (
        <div
          style={{ left: `${miniPos.x}px`, top: `${miniPos.y}px` }}
          onPointerDown={startMiniWindowDrag}
          onClick={() => {
            if (!miniDraggedRef.current) onExpand?.();
          }}
          className="fixed z-[90] w-44 rounded-2xl overflow-hidden bg-slate-950/95 border border-slate-700/80 shadow-2xl text-white cursor-grab active:cursor-grabbing select-none"
        >
          <div className="relative h-28 bg-slate-900 flex items-center justify-center">
            {isVideo ? (
              <video
                ref={miniVideoRef}
                autoPlay
                playsInline
                muted={!sessionRef.current?.remoteStream.getVideoTracks().length}
                className="w-full h-full object-cover"
              />
            ) : (
              <Avatar src={call.peerAvatar} name={call.peerName} size="lg" />
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onExpand?.();
              }}
              aria-label="Expand call"
              className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 hover:bg-black/75 text-white"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <span
              className={`absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/60 text-[10px] font-mono tabular-nums ${qualityColor}`}
            >
              {status === 'connected' ? formatDuration(elapsedSeconds) : status === 'ringing' ? 'Ring' : '...'}
            </span>
          </div>

          <div className="p-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{call.peerName}</p>
              <p className="text-[10px] text-slate-400 truncate">
                {reconnecting ? 'Reconnecting...' : isVideo ? 'Tap to expand' : 'Voice call'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const next = !muted;
                  setMuted(next);
                  sessionRef.current?.setAudioMuted(next);
                }}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className={`p-1.5 rounded-full ${muted ? 'bg-red-600' : 'bg-slate-800 hover:bg-slate-700'}`}
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleRejectOrEnd();
                }}
                aria-label="End call"
                className="p-1.5 rounded-full bg-red-600 hover:bg-red-700"
              >
                <PhoneOff className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onClick={bumpControlsVisibility}
          className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col justify-between pt-safe pb-safe select-none"
        >
          {/* Header Bar */}
          <div
            className={`relative z-20 flex items-center justify-between px-4 sm:px-6 pt-3 pb-2 transition-opacity duration-300 ${
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="flex items-center gap-2">
              {onMinimize && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMinimize();
                  }}
                  aria-label="Minimize call"
                  className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              )}
              <div>
                <p className="text-[11px] text-emerald-400 font-medium flex items-center gap-1.5">
                  <Signal className="w-3 h-3" />
                  {isVideo ? 'End-to-End Encrypted Video' : 'End-to-End Encrypted Audio'}
                </p>
                <h2 className="font-display text-lg sm:text-xl font-bold leading-tight">{call.peerName}</h2>
                <p className="text-xs text-slate-300 font-mono tabular-nums">
                  {reconnecting
                    ? 'Reconnecting...'
                    : status === 'connected'
                      ? formatDuration(elapsedSeconds)
                      : call.direction === 'incoming'
                        ? 'Incoming call...'
                        : 'Calling...'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {status === 'connected' && (
                <div className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 flex items-center gap-1.5 text-[11px] font-mono">
                  <Wifi className={`w-3 h-3 ${qualityColor}`} />
                  <span className={qualityColor}>{qualityLabel}</span>
                  {networkStats?.rttMs !== null && networkStats?.rttMs !== undefined && (
                    <span className="text-slate-300">{networkStats.rttMs}ms</span>
                  )}
                </div>
              )}

              {isVideo && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setVideoFitCover((v) => !v);
                  }}
                  title={videoFitCover ? 'Fit full frame' : 'Fill screen'}
                  aria-label="Toggle video scaling"
                  className="h-10 px-3 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium flex items-center gap-1.5"
                >
                  {videoFitCover ? 'Fill' : 'Fit'}
                </button>
              )}

              {isVideo && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleEnterPictureInPicture();
                  }}
                  title="Picture in Picture"
                  aria-label="Picture in Picture"
                  className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {rtcNotice && (
            <div className="relative z-20 mx-4 sm:mx-auto max-w-xl px-3.5 py-1.5 rounded-xl bg-amber-950/75 border border-amber-700/60 text-amber-200 text-xs text-center">
              {rtcNotice}
            </div>
          )}

          {error && (
            <div className="relative z-20 mx-4 sm:mx-auto max-w-md px-4 py-2.5 rounded-xl bg-red-950/85 border border-red-700 text-red-100 text-xs sm:text-sm text-center">
              {error}
            </div>
          )}

          {/* Call Video / Audio Stage */}
          <div
            ref={stageRef}
            className="relative flex-1 mx-2 sm:mx-6 my-2 rounded-2xl overflow-hidden bg-slate-900 border border-slate-800/90 flex items-center justify-center"
          >
            {isVideo ? (
              <>
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted={swappedFeeds}
                  className={`w-full h-full ${videoFitCover ? 'object-cover' : 'object-contain'} ${
                    primaryMirrored ? '-scale-x-100' : ''
                  }`}
                />
                <div
                  onPointerDown={startLocalPreviewDrag}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!previewDraggedRef.current) {
                      setSwappedFeeds((v) => !v);
                    }
                  }}
                  title="Tap to swap views or drag to another corner"
                  className={`absolute ${CORNER_CLASSES[previewCorner]} z-10 w-28 sm:w-40 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border-2 border-white/25 bg-slate-950 shadow-2xl cursor-pointer transition-all`}
                >
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted={!swappedFeeds}
                    playsInline
                    className={`w-full h-full object-cover ${secondaryMirrored ? '-scale-x-100' : ''}`}
                  />
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-4 p-6 text-center">
                <div className="relative">
                  {status === 'ringing' && (
                    <span className="absolute -inset-3 rounded-full border-2 border-emerald-400/50 animate-ping" />
                  )}
                  <Avatar src={call.peerAvatar} name={call.peerName} size="xl" />
                </div>
                <div>
                  <p className="text-base font-semibold">{call.peerName}</p>
                  <p className="text-xs text-slate-300 mt-1">
                    {reconnecting
                      ? 'Reconnecting audio...'
                      : status === 'connected'
                        ? 'HD voice connected'
                        : call.direction === 'incoming'
                          ? 'Incoming voice call'
                          : 'Calling...'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-2">{currentUser.display_name}</p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Controls */}
          <div
            onClick={(e) => e.stopPropagation()}
            className={`relative z-20 flex flex-wrap items-center justify-center gap-3 sm:gap-4 px-4 pb-4 pt-2 transition-opacity duration-300 ${
              controlsVisible || status !== 'connected' ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {call.direction === 'incoming' && status === 'ringing' ? (
              <>
                <button
                  type="button"
                  onClick={handleRejectOrEnd}
                  aria-label="Reject call"
                  className="h-14 w-14 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center transition-colors shadow-lg"
                >
                  <PhoneOff className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={handleAcceptIncoming}
                  aria-label="Accept call"
                  className="h-14 w-14 rounded-full bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center transition-colors shadow-lg"
                >
                  <Phone className="w-6 h-6" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = !muted;
                    setMuted(next);
                    sessionRef.current?.setAudioMuted(next);
                  }}
                  aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                    muted ? 'bg-red-600 text-white' : 'bg-slate-800/90 hover:bg-slate-700 text-slate-100'
                  }`}
                >
                  {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>

                {isVideo && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !videoEnabled;
                        setVideoEnabled(next);
                        sessionRef.current?.setVideoEnabled(next);
                      }}
                      aria-label={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                      className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                        !videoEnabled
                          ? 'bg-red-600 text-white'
                          : 'bg-slate-800/90 hover:bg-slate-700 text-slate-100'
                      }`}
                    >
                      {videoEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSwitchCamera()}
                      aria-label="Switch camera"
                      className="h-12 w-12 rounded-full bg-slate-800/90 hover:bg-slate-700 flex items-center justify-center transition-colors"
                    >
                      <RefreshCw className="w-5 h-5" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={toggleSpeaker}
                  aria-label="Toggle speaker"
                  className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                    speakerOutput ? 'bg-emerald-700 text-white' : 'bg-slate-800/90 hover:bg-slate-700 text-slate-100'
                  }`}
                >
                  <Volume2 className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => void handleRejectOrEnd()}
                  aria-label="End call"
                  className="h-12 px-6 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center gap-2 font-medium text-sm transition-colors shadow-lg"
                >
                  <PhoneOff className="w-5 h-5" />
                  End
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
