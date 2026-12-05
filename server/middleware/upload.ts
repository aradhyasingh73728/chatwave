import multer from 'multer';

export const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream', // For client-side AES-GCM encrypted attachment blobs
]);

export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_UPLOAD_MIMES.has(file.mimetype)) {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

/**
 * Validates file magic bytes for unencrypted media uploads so spoofed MIME types are rejected.
 */
export function validateMagicBytes(buffer: Buffer, declaredMime: string, isEncryptedBlob: boolean): boolean {
  if (isEncryptedBlob || declaredMime === 'application/octet-stream' || declaredMime === 'text/plain') {
    return buffer.length > 0;
  }
  if (buffer.length < 4) return false;

  const hex4 = buffer.subarray(0, 4).toString('hex');
  if (declaredMime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (declaredMime === 'image/png') {
    return hex4 === '89504e47';
  }
  if (declaredMime === 'image/gif') {
    return buffer.subarray(0, 3).toString('ascii') === 'GIF';
  }
  if (declaredMime === 'image/webp') {
    return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (declaredMime === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (declaredMime === 'video/webm' || declaredMime === 'audio/webm') {
    return hex4 === '1a45dfa3';
  }
  if (declaredMime === 'audio/ogg') {
    return buffer.subarray(0, 4).toString('ascii') === 'OggS';
  }
  if (declaredMime === 'video/mp4' || declaredMime === 'audio/mp4') {
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (declaredMime === 'audio/mpeg') {
    return buffer.subarray(0, 3).toString('ascii') === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
  }
  return true;
}
