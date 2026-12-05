import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { createCorsOriginCallback } from './config/cors.js';
import { errorHandler } from './middleware/errorHandler.js';
import { generalApiLimiter } from './middleware/rateLimit.js';
import { callsRouter } from './routes/calls.js';
import { contactsRouter } from './routes/contacts.js';
import { conversationsRouter } from './routes/conversations.js';
import { groupsRouter } from './routes/groups.js';
import { healthRouter } from './routes/health.js';
import { keysRouter } from './routes/keys.js';
import { mediaRouter } from './routes/media.js';
import { messagesRouter } from './routes/messages.js';
import { notificationsRouter } from './routes/notifications.js';
import { profilesRouter } from './routes/profiles.js';
import { statusesRouter } from './routes/statuses.js';

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allow Vite/Capacitor WebView & media blob URLs
      crossOriginEmbedderPolicy: false,
      frameguard: false, // Allow AI Studio iframe preview
    })
  );

  const corsOptions: cors.CorsOptions = {
    origin: createCorsOriginCallback(),
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    optionsSuccessStatus: 204,
  };

  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));

  app.use(express.json({ limit: '2mb' }));
  app.use('/api', generalApiLimiter);

  app.use('/api/health', healthRouter);
  app.use('/api/profiles', profilesRouter);
  app.use('/api/contacts', contactsRouter);
  app.use('/api/conversations', conversationsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/groups', groupsRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/statuses', statusesRouter);
  app.use('/api/calls', callsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/keys', keysRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(errorHandler);
  return app;
}
