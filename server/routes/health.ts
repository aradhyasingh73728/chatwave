import { Router } from 'express';
import { getServiceConfigStatus } from '../config/env.js';
import { getWebRtcIceServers } from '../services/webrtcService.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'chatwave-api',
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get('/config', (_req, res) => {
  const status = getServiceConfigStatus();
  const rtc = getWebRtcIceServers();
  res.json({
    ...status,
    turnConfigured: rtc.turnConfigured,
    webrtcMode: rtc.mode,
    webrtcNotice: rtc.notice,
    iceServersCount: rtc.iceServers.length,
  });
});

healthRouter.get('/public-config', (_req, res) => {
  res.json({
    supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '',
  });
});
