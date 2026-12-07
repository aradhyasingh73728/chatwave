import { apiRequest } from './api';
import { isNativeAndroid } from './capacitor';

export interface IceConfigResponse {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  mode?: 'stun_and_turn' | 'stun_only_dev';
  notice?: string;
}

export type CallQualityTier = 'high' | 'medium' | 'low';

export interface CallNetworkStats {
  quality: CallQualityTier;
  rttMs: number | null;
  packetLossPct: number;
  bitrateKbps: number | null;
  fps: number | null;
  resolution: string | null;
}

const VIDEO_CAPTURE_CONSTRAINTS = {
  width: { ideal: 1280, max: 1280 },
  height: { ideal: 720, max: 720 },
  frameRate: { ideal: 30, max: 30 },
};

const TIER_PARAMETERS: Record<
  CallQualityTier,
  { maxBitrate: number; maxFramerate: number; scaleResolutionDownBy: number }
> = {
  high: { maxBitrate: 1_200_000, maxFramerate: 30, scaleResolutionDownBy: 1 },
  medium: { maxBitrate: 600_000, maxFramerate: 24, scaleResolutionDownBy: 1.5 },
  low: { maxBitrate: 250_000, maxFramerate: 15, scaleResolutionDownBy: 2 },
};

function mapMediaDeviceError(err: unknown, isVideo: boolean): Error {
  const domName = (err as { name?: string })?.name || '';
  if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
    return new Error(
      isNativeAndroid()
        ? `Android ${isVideo ? 'camera and microphone' : 'microphone'} permission was denied. Allow access in Android Settings → Apps → ChatWave → Permissions.`
        : `${isVideo ? 'Camera and microphone' : 'Microphone'} access was blocked by the browser.`
    );
  }
  if (domName === 'NotFoundError' || domName === 'DevicesNotFoundError') {
    return new Error(
      isVideo ? 'No camera or microphone hardware was found.' : 'No microphone hardware was found.'
    );
  }
  if (domName === 'NotReadableError' || domName === 'TrackStartError') {
    return new Error('Camera or microphone is already in use by another application.');
  }
  return err instanceof Error ? err : new Error('Unable to access call media devices.');
}

function preferCallCodecs(pc: RTCPeerConnection, isVideo: boolean): void {
  try {
    if (typeof RTCRtpReceiver === 'undefined' || typeof RTCRtpReceiver.getCapabilities !== 'function') {
      return;
    }

    for (const transceiver of pc.getTransceivers()) {
      if (typeof transceiver.setCodecPreferences !== 'function') continue;
      const kind = transceiver.sender.track?.kind || transceiver.receiver.track?.kind;
      if (!kind) continue;

      if (kind === 'video' && isVideo) {
        const caps = RTCRtpReceiver.getCapabilities('video');
        if (!caps?.codecs?.length) continue;
        const preferred = caps.codecs.filter((c) => /video\/(H264|VP8)/i.test(c.mimeType));
        const others = caps.codecs.filter((c) => !/video\/(H264|VP8)/i.test(c.mimeType));
        if (preferred.length > 0) {
          transceiver.setCodecPreferences([...preferred, ...others]);
        }
      } else if (kind === 'audio') {
        const caps = RTCRtpReceiver.getCapabilities('audio');
        if (!caps?.codecs?.length) continue;
        const opus = caps.codecs.filter((c) => /audio\/opus/i.test(c.mimeType));
        const others = caps.codecs.filter((c) => !/audio\/opus/i.test(c.mimeType));
        if (opus.length > 0) {
          transceiver.setCodecPreferences([...opus, ...others]);
        }
      }
    }
  } catch {
    // Codec preference selection is optional per browser WebRTC implementation
  }
}

export class WebRtcCallSession {
  peerConnection: RTCPeerConnection | null = null;
  localStream: MediaStream | null = null;
  remoteStream: MediaStream = new MediaStream();
  iceConfig: IceConfigResponse | null = null;
  facingMode: 'user' | 'environment' = 'user';
  pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  remoteDescriptionReady = false;
  currentQualityTier: CallQualityTier = 'high';

  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private prevBytesSent = 0;
  private prevStatsTimestamp = 0;
  private isVideoCall = false;

  onIceCandidate?: (candidate: RTCIceCandidate) => void;
  onRemoteStream?: (stream: MediaStream) => void;
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void;
  onStatsUpdate?: (stats: CallNetworkStats) => void;

  async init(isVideo: boolean): Promise<MediaStream> {
    if (this.peerConnection || this.localStream) {
      this.cleanup();
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error(
        'WebRTC media capture requires HTTPS or Capacitor secure WebView origin.'
      );
    }

    this.isVideoCall = isVideo;
    this.remoteStream = new MediaStream();
    this.pendingRemoteCandidates = [];
    this.remoteDescriptionReady = false;
    this.currentQualityTier = 'high';
    this.prevBytesSent = 0;
    this.prevStatsTimestamp = 0;

    const iceConfig = await apiRequest<IceConfigResponse>('/api/calls/ice-servers');
    this.iceConfig = iceConfig;

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: isVideo
          ? {
              facingMode: this.facingMode,
              ...VIDEO_CAPTURE_CONSTRAINTS,
            }
          : false,
      });
    } catch (err) {
      throw mapMediaDeviceError(err, isVideo);
    }

    this.peerConnection = new RTCPeerConnection({
      iceServers: iceConfig.iceServers,
      iceCandidatePoolSize: 10,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });

    for (const track of this.localStream.getTracks()) {
      this.peerConnection.addTrack(track, this.localStream);
    }

    preferCallCodecs(this.peerConnection, isVideo);
    await this.applySenderTier('high');

    this.peerConnection.ontrack = (event) => {
      const incomingTracks = event.streams[0]?.getTracks() || [event.track];
      for (const track of incomingTracks) {
        const alreadyPresent = this.remoteStream.getTracks().some((t) => t.id === track.id);
        if (!alreadyPresent) {
          this.remoteStream.addTrack(track);
        }
      }
      this.onRemoteStream?.(this.remoteStream);
    };

    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        this.onIceCandidate?.(event.candidate);
      }
    };

    this.peerConnection.onconnectionstatechange = () => {
      if (!this.peerConnection) return;
      const state = this.peerConnection.connectionState;
      this.onConnectionStateChange?.(state);
      if (state === 'connected') {
        this.startAdaptiveQualityLoop();
      } else if (state === 'disconnected' || state === 'failed') {
        try {
          this.peerConnection.restartIce();
        } catch {
          // Ignore if peerConnection is closing
        }
      }
    };

    return this.localStream;
  }

  private async applySenderTier(tier: CallQualityTier): Promise<void> {
    if (!this.peerConnection || !this.isVideoCall) return;
    const videoSender = this.peerConnection
      .getSenders()
      .find((s) => s.track && s.track.kind === 'video');
    if (!videoSender || typeof videoSender.getParameters !== 'function') return;

    try {
      const params = videoSender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      const preset = TIER_PARAMETERS[tier];
      params.encodings[0].maxBitrate = preset.maxBitrate;
      params.encodings[0].maxFramerate = preset.maxFramerate;
      params.encodings[0].scaleResolutionDownBy = preset.scaleResolutionDownBy;
      await videoSender.setParameters(params);
      this.currentQualityTier = tier;
    } catch {
      // Some browsers restrict setParameters dynamically; ignore silently
    }
  }

  private startAdaptiveQualityLoop(): void {
    if (this.statsTimer) return;
    this.statsTimer = setInterval(() => {
      void this.sampleAndAdaptStats();
    }, 2500);
  }

  private async sampleAndAdaptStats(): Promise<void> {
    const pc = this.peerConnection;
    if (!pc || pc.connectionState !== 'connected' || typeof pc.getStats !== 'function') return;

    try {
      const report = await pc.getStats();
      let rttMs: number | null = null;
      let availableKbps: number | null = null;
      let bytesSent = 0;
      let statsTimestamp = 0;
      let packetsSent = 0;
      let packetsLost = 0;
      let fps: number | null = null;
      let resolution: string | null = null;

      report.forEach((stat) => {
        if (stat.type === 'candidate-pair' && (stat as RTCIceCandidatePairStats).state === 'succeeded') {
          const pair = stat as RTCIceCandidatePairStats & { availableOutgoingBitrate?: number };
          if (typeof pair.currentRoundTripTime === 'number') {
            rttMs = Math.round(pair.currentRoundTripTime * 1000);
          }
          if (typeof pair.availableOutgoingBitrate === 'number') {
            availableKbps = Math.round(pair.availableOutgoingBitrate / 1000);
          }
        } else if (stat.type === 'outbound-rtp') {
          const out = stat as RTCOutboundRtpStreamStats & {
            frameWidth?: number;
            frameHeight?: number;
            framesPerSecond?: number;
            packetsSent?: number;
          };
          if (out.kind === 'video' || !this.isVideoCall) {
            if (typeof out.bytesSent === 'number') {
              bytesSent = out.bytesSent;
              statsTimestamp = out.timestamp;
            }
            if (typeof out.packetsSent === 'number') packetsSent = out.packetsSent;
            if (typeof out.framesPerSecond === 'number') fps = Math.round(out.framesPerSecond);
            if (out.frameWidth && out.frameHeight) {
              resolution = `${out.frameWidth}x${out.frameHeight}`;
            }
          }
        } else if (stat.type === 'remote-inbound-rtp') {
          const remoteIn = stat as { packetsLost?: number; roundTripTime?: number; kind?: string };
          if (typeof remoteIn.packetsLost === 'number') {
            packetsLost = Math.max(packetsLost, remoteIn.packetsLost);
          }
          if (rttMs === null && typeof remoteIn.roundTripTime === 'number') {
            rttMs = Math.round(remoteIn.roundTripTime * 1000);
          }
        }
      });

      let measuredKbps: number | null = availableKbps;
      if (statsTimestamp > this.prevStatsTimestamp && this.prevStatsTimestamp > 0 && bytesSent >= this.prevBytesSent) {
        const dtSec = (statsTimestamp - this.prevStatsTimestamp) / 1000;
        if (dtSec > 0) {
          measuredKbps = Math.round(((bytesSent - this.prevBytesSent) * 8) / dtSec / 1000);
        }
      }
      this.prevBytesSent = bytesSent;
      this.prevStatsTimestamp = statsTimestamp;

      const totalPackets = packetsSent + packetsLost;
      const packetLossPct = totalPackets > 0 ? Math.min(100, Math.round((packetsLost / totalPackets) * 1000) / 10) : 0;

      let nextTier: CallQualityTier = 'high';
      if (
        (rttMs !== null && rttMs > 380) ||
        packetLossPct > 5 ||
        (availableKbps !== null && availableKbps < 320)
      ) {
        nextTier = 'low';
      } else if (
        (rttMs !== null && rttMs > 180) ||
        packetLossPct > 2 ||
        (availableKbps !== null && availableKbps < 750)
      ) {
        nextTier = 'medium';
      }

      if (nextTier !== this.currentQualityTier) {
        await this.applySenderTier(nextTier);
      }

      this.onStatsUpdate?.({
        quality: nextTier,
        rttMs,
        packetLossPct,
        bitrateKbps: measuredKbps,
        fps,
        resolution,
      });
    } catch {
      // Ignore stats polling hiccups
    }
  }

  private async flushPendingRemoteCandidates(): Promise<void> {
    if (!this.peerConnection || !this.remoteDescriptionReady) return;
    while (this.pendingRemoteCandidates.length > 0) {
      const next = this.pendingRemoteCandidates.shift()!;
      try {
        await this.peerConnection.addIceCandidate(new RTCIceCandidate(next));
      } catch {
        // Ignore stale candidate after ICE restart
      }
    }
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    if (!this.peerConnection) throw new Error('PeerConnection not initialized');
    const offer = await this.peerConnection.createOffer();
    await this.peerConnection.setLocalDescription(offer);
    return offer;
  }

  async acceptOfferAndCreateAnswer(
    remoteOffer: RTCSessionDescriptionInit
  ): Promise<RTCSessionDescriptionInit> {
    if (!this.peerConnection) throw new Error('PeerConnection not initialized');
    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(remoteOffer));
    this.remoteDescriptionReady = true;
    await this.flushPendingRemoteCandidates();
    const answer = await this.peerConnection.createAnswer();
    await this.peerConnection.setLocalDescription(answer);
    return answer;
  }

  async applyRemoteAnswer(remoteAnswer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.peerConnection) return;
    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(remoteAnswer));
    this.remoteDescriptionReady = true;
    await this.flushPendingRemoteCandidates();
  }

  async addRemoteIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.peerConnection) return;
    if (!this.remoteDescriptionReady || !this.peerConnection.remoteDescription) {
      this.pendingRemoteCandidates.push(candidate);
      return;
    }
    try {
      await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore late or duplicate ICE candidates
    }
  }

  setAudioMuted(muted: boolean): void {
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
  }

  setVideoEnabled(enabled: boolean): void {
    this.localStream?.getVideoTracks().forEach((t) => {
      t.enabled = enabled;
    });
  }

  async switchCamera(): Promise<MediaStream | null> {
    if (!this.localStream || !this.peerConnection) return null;
    const nextFacing = this.facingMode === 'user' ? 'environment' : 'user';

    try {
      const newVideoStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: nextFacing,
          ...VIDEO_CAPTURE_CONSTRAINTS,
        },
      });
      const newTrack = newVideoStream.getVideoTracks()[0];
      if (!newTrack) return this.localStream;

      const sender = this.peerConnection
        .getSenders()
        .find((s) => s.track && s.track.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
        await this.applySenderTier(this.currentQualityTier);
      }

      this.localStream.getVideoTracks().forEach((t) => {
        t.stop();
        this.localStream?.removeTrack(t);
      });
      this.localStream.addTrack(newTrack);
      this.facingMode = nextFacing;
      return this.localStream;
    } catch (err) {
      throw mapMediaDeviceError(err, true);
    }
  }

  cleanup(): void {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.pendingRemoteCandidates = [];
    this.remoteDescriptionReady = false;
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.remoteStream.getTracks().forEach((t) => t.stop());
    try {
      this.peerConnection?.close();
    } catch {
      // Ignore close error
    }
    this.localStream = null;
    this.peerConnection = null;
  }
}
