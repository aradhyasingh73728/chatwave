import path from 'node:path';
import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { uploadRateLimiter } from '../middleware/rateLimit.js';
import { uploadMiddleware, validateMagicBytes } from '../middleware/upload.js';
import { uuidSchema } from '../validation/schemas.js';

export const mediaRouter = Router();

mediaRouter.use(requireAuth);

const ALLOWED_BUCKETS = new Set([
  'avatars',
  'group-avatars',
  'chat-media',
  'voice-notes',
  'status-media',
  'wallpapers',
]);

const WALLPAPER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

mediaRouter.post(
  '/upload',
  uploadRateLimiter,
  uploadMiddleware.single('file'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const file = req.file;
      if (!file) {
        throw new HttpError(400, 'No file provided.');
      }

      const bucket = String(req.body.bucket || 'chat-media');
      if (!ALLOWED_BUCKETS.has(bucket)) {
        throw new HttpError(400, 'Invalid storage bucket.');
      }

      const isEncryptedBlob = req.body.is_encrypted === 'true';
      const declaredMime = String(req.body.original_mime || file.mimetype);

      if (bucket === 'wallpapers') {
        if (!WALLPAPER_MIMES.has(file.mimetype)) {
          throw new HttpError(400, 'Wallpapers must be JPEG, PNG, or WebP images.');
        }
        if (file.size > 10 * 1024 * 1024) {
          throw new HttpError(400, 'Wallpaper image must be 10 MB or smaller.');
        }
      }

      if (!validateMagicBytes(file.buffer, file.mimetype, isEncryptedBlob)) {
        throw new HttpError(400, 'File content signature does not match declared file type.');
      }

      const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) || '.bin';
      const safeName = `${uuidv4()}${ext}`;
      const storagePath = `${req.user!.id}/${safeName}`;

      const supabase = getSupabaseAdmin()!;
      const { error: uploadErr } = await supabase.storage
        .from(bucket)
        .upload(storagePath, file.buffer, {
          contentType: file.mimetype,
          upsert: false,
        });

      if (uploadErr) throw new HttpError(500, uploadErr.message);

      let publicOrSignedUrl = '';
      if (bucket === 'avatars' || bucket === 'group-avatars') {
        const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
        publicOrSignedUrl = data.publicUrl;
      } else {
        const { data } = await supabase.storage.from(bucket).createSignedUrl(storagePath, 3600);
        publicOrSignedUrl = data?.signedUrl || '';
      }

      if (bucket === 'avatars' || bucket === 'group-avatars' || bucket === 'wallpapers') {
        res.status(201).json({
          storage_bucket: bucket,
          storage_path: storagePath,
          url: publicOrSignedUrl,
        });
        return;
      }

      const { data: attachment, error: dbErr } = await supabase
        .from('attachments')
        .insert({
          uploader_id: req.user!.id,
          storage_bucket: bucket,
          storage_path: storagePath,
          mime_type: declaredMime,
          file_name: file.originalname.slice(0, 200),
          file_size: file.size,
          duration_ms: req.body.duration_ms ? Number(req.body.duration_ms) : null,
          width: req.body.width ? Number(req.body.width) : null,
          height: req.body.height ? Number(req.body.height) : null,
          encrypted_file_key: req.body.encrypted_file_key || null,
          file_iv: req.body.file_iv || null,
          sha256_hash: req.body.sha256_hash || null,
        })
        .select('*')
        .single();

      if (dbErr) throw new HttpError(400, dbErr.message);

      res.status(201).json({
        attachment: { ...attachment, signed_url: publicOrSignedUrl },
      });
    } catch (err) {
      next(err);
    }
  }
);

mediaRouter.get('/wallpaper-url', async (req: AuthenticatedRequest, res, next) => {
  try {
    const storagePath = String(req.query.path || '').trim();
    if (!storagePath || !storagePath.startsWith(`${req.user!.id}/`) || storagePath.includes('..')) {
      throw new HttpError(403, 'Unauthorized wallpaper access.');
    }

    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase.storage
      .from('wallpapers')
      .createSignedUrl(storagePath, 3600);

    if (error) throw new HttpError(500, error.message);
    res.json({ signed_url: data.signedUrl });
  } catch (err) {
    next(err);
  }
});

mediaRouter.get('/signed-url/:attachmentId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const attachmentId = uuidSchema.parse(req.params.attachmentId);
    const supabase = getSupabaseAdmin()!;

    const { data: att } = await supabase
      .from('attachments')
      .select('*, message:messages(conversation_id)')
      .eq('id', attachmentId)
      .single();

    if (!att) throw new HttpError(404, 'Attachment not found.');

    if (att.uploader_id !== req.user!.id) {
      const convId = (att.message as { conversation_id?: string } | null)?.conversation_id;
      if (!convId) throw new HttpError(403, 'Unauthorized attachment access.');

      const { data: member } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', convId)
        .eq('user_id', req.user!.id)
        .maybeSingle();

      if (!member) throw new HttpError(403, 'Unauthorized attachment access.');
    }

    const { data, error } = await supabase.storage
      .from(att.storage_bucket as string)
      .createSignedUrl(att.storage_path as string, 3600);

    if (error) throw new HttpError(500, error.message);
    res.json({ signed_url: data.signedUrl });
  } catch (err) {
    next(err);
  }
});
