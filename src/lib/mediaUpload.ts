import { ApiError } from './api';
import { resolveApiUrl } from './apiConfig';
import { supabase } from './supabase';

export interface CompressImageOptions {
  maxDimension?: number;
  quality?: number;
  maxBytesWithoutCompression?: number;
}

export async function compressImageFile(
  file: File,
  options: CompressImageOptions = {}
): Promise<File> {
  const maxDimension = options.maxDimension ?? 1600;
  const quality = options.quality ?? 0.84;
  const skipUnderBytes = options.maxBytesWithoutCompression ?? 180 * 1024;

  if (
    !file.type.startsWith('image/') ||
    file.type === 'image/gif' ||
    file.type === 'image/svg+xml' ||
    file.size <= skipUnderBytes ||
    typeof document === 'undefined'
  ) {
    return file;
  }

  try {
    let width = 0;
    let height = 0;
    let bitmap: ImageBitmap | null = null;
    let imgEl: HTMLImageElement | null = null;
    let objectUrl: string | null = null;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      objectUrl = URL.createObjectURL(file);
      imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image decode failed'));
        img.src = objectUrl!;
      });
      width = imgEl.naturalWidth || imgEl.width;
      height = imgEl.naturalHeight || imgEl.height;
    }

    try {
      if (!width || !height) {
        return file;
      }

      const scale = Math.min(1, maxDimension / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      // Skip re-encoding if no resize is needed and file is already compact
      if (scale === 1 && file.size <= 450 * 1024) {
        return file;
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      if (bitmap) {
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      } else if (imgEl) {
        ctx.drawImage(imgEl, 0, 0, targetW, targetH);
      }

      const outputType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
      const compressedBlob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), outputType, quality);
      });

      if (!compressedBlob || compressedBlob.size >= file.size) {
        return file;
      }

      const ext = outputType === 'image/webp' ? 'webp' : 'jpg';
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      return new File([compressedBlob], `${baseName}.${ext}`, {
        type: outputType,
        lastModified: Date.now(),
      });
    } finally {
      bitmap?.close();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    }
  } catch {
    return file;
  }
}

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function audioExtensionForMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  return 'webm';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

async function resolveUploadAuthToken(forceRefresh = false): Promise<string | null> {
  if (!supabase) return null;
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error) return null;
    return data.session?.access_token ?? null;
  }
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export interface UploadProgressOptions {
  signal?: AbortSignal;
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
  timeoutMs?: number;
}

function sendXhrUpload<T>(
  targetUrl: string,
  formData: FormData,
  token: string,
  options: UploadProgressOptions
): Promise<{ status: number; data: T & { error?: string; code?: string } }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', targetUrl, true);
    xhr.timeout = options.timeoutMs ?? 90_000;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        // Ignore abort race
      }
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (options.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(99, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
        options.onProgress?.(pct, ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      cleanup();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }
      resolve({
        status: xhr.status,
        data: parsed as T & { error?: string; code?: string },
      });
    };

    xhr.onerror = () => {
      cleanup();
      reject(new ApiError(0, 'Unable to upload right now. Please check your connection.'));
    };

    xhr.ontimeout = () => {
      cleanup();
      reject(new ApiError(0, 'Upload timed out. Please check your connection and try again.'));
    };

    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };

    xhr.send(formData);
  });
}

export async function uploadFormDataWithProgress<T>(
  path: string,
  formData: FormData,
  options: UploadProgressOptions = {}
): Promise<T> {
  const targetUrl = resolveApiUrl(path);
  const token = await resolveUploadAuthToken(false);
  if (!token) {
    throw new ApiError(401, 'Authentication session is missing.');
  }

  let res = await sendXhrUpload<T>(targetUrl, formData, token, options);
  if (res.status === 401 && supabase) {
    const refreshed = await resolveUploadAuthToken(true);
    if (refreshed && refreshed !== token) {
      res = await sendXhrUpload<T>(targetUrl, formData, refreshed, options);
    }
  }

  if (res.status < 200 || res.status >= 300) {
    throw new ApiError(
      res.status,
      res.data?.error || `Upload failed (${res.status})`,
      res.data?.code
    );
  }

  options.onProgress?.(100, 1, 1);
  return res.data;
}
