import { apiRequest } from './api';
import { isNativeAndroid } from './capacitor';

export interface IceConfigResponse {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  mode?: 'stun_and_turn' | 'stun_only_dev';
  notice?: string;
}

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

export class WebRtcCallSession {
  peerConnection: RTCPeerConnection | null = null;
  localStream: MediaStream | null = null;
  remoteStream: MediaStream = new MediaStream();
  iceConfig: IceConfigResponse | null = null;
  facingMode: 'user' | 'environment' = 'user';
  onIceCandidate?: (candidate: RTCIceCandidate) => void;
  onRemoteStream?: (stream: MediaStream) => void;
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void;

  async init(isVideo: boolean): Promise<MediaStream> {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error(
        'WebRTC media capture requires HTTPS or Capacitor secure WebView origin.'
      );
    }

    const iceConfig = await apiRequest<IceConfigResponse>('/api/calls/ice-servers');
    this.iceConfig = iceConfig;

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: isVideo
          ? {
              facingMode: this.facingMode,
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : false,
      });
    } catch (err) {
      throw mapMediaDeviceError(err, isVideo);
    }

    this.peerConnection = new RTCPeerConnection({
      iceServers: iceConfig.iceServers,
      iceCandidatePoolSize: 10,
    });

    for (const track of this.localStream.getTracks()) {
      this.peerConnection.addTrack(track, this.localStream);
    }

    this.peerConnection.ontrack = (event) => {
      for (const track of event.streams[0]?.getTracks() || [event.track]) {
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
      if (state === 'disconnected' || state === 'failed') {
        try {
          this.peerConnection.restartIce();
        } catch {
          // Ignore if peerConnection is closing
        }
      }
    };

    return this.localStream;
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
    const answer = await this.peerConnection.createAnswer();
    await this.peerConnection.setLocalDescription(answer);
    return answer;
  }

  async applyRemoteAnswer(remoteAnswer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.peerConnection) return;
    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(remoteAnswer));
  }

  async addRemoteIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.peerConnection) return;
    await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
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
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';

    try {
      const newVideoStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: this.facingMode },
      });
      const newTrack = newVideoStream.getVideoTracks()[0];
      if (!newTrack) return this.localStream;

      const sender = this.peerConnection
        .getSenders()
        .find((s) => s.track && s.track.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }

      this.localStream.getVideoTracks().forEach((t) => {
        t.stop();
        this.localStream?.removeTrack(t);
      });
      this.localStream.addTrack(newTrack);
      return this.localStream;
    } catch (err) {
      throw mapMediaDeviceError(err, true);
    }
  }

  cleanup(): void {
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.remoteStream.getTracks().forEach((t) => t.stop());
    this.peerConnection?.close();
    this.localStream = null;
    this.peerConnection = null;
  }
}
