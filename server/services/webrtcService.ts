import { env } from '../config/env.js';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface WebRtcIceResult {
  iceServers: IceServerConfig[];
  turnConfigured: boolean;
  mode: 'stun_and_turn' | 'stun_only_dev';
  notice: string;
}

/**
 * Returns real WebRTC ICE servers without ever fabricating TURN credentials.
 * Uses Google STUN servers for basic connectivity testing in development and
 * includes TURN relay credentials only when TURN_SERVER_URL, TURN_USERNAME,
 * and TURN_CREDENTIAL are explicitly configured.
 */
export function getWebRtcIceServers(): WebRtcIceResult {
  const iceServers: IceServerConfig[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  const turnConfigured = Boolean(env.turnServerUrl && env.turnUsername && env.turnCredential);
  if (turnConfigured) {
    iceServers.push({
      urls: env.turnServerUrl,
      username: env.turnUsername,
      credential: env.turnCredential,
    });
  }

  return {
    iceServers,
    turnConfigured,
    mode: turnConfigured ? 'stun_and_turn' : 'stun_only_dev',
    notice: turnConfigured
      ? 'STUN and authenticated TURN relay servers are active.'
      : 'STUN-only mode active for basic testing. Production calling requires a properly configured TURN server.',
  };
}
