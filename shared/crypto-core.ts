import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

const INFO_MESSAGE_WRAP = new TextEncoder().encode('ChatWave-E2EE-Wrap-v1');
const INFO_SAFETY_NUM = new TextEncoder().encode('ChatWave-Safety-Number-v1');

export interface DeviceKeyBundle {
  deviceId: string;
  identityPrivateKeyB64: string; // X25519 32-byte private key
  identityPublicKeyB64: string;  // X25519 32-byte public key
  signingPrivateKeyB64: string;  // Ed25519 32-byte private key
  signingPublicKeyB64: string;   // Ed25519 32-byte public key
  signedPrekeyPrivateB64: string;
  signedPrekeyPublicB64: string;
  prekeySignatureB64: string;
}

export interface WrappedKeyEnvelope {
  wrappedKey: string;
  ephemeralPubKey: string;
  iv: string;
}

export interface EncryptedMessagePayload {
  ciphertext: string;
  iv: string;
  encryptedKeys: Record<string, WrappedKeyEnvelope>;
}

export function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getSubtle(): SubtleCrypto {
  if (globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error('WebCrypto SubtleCrypto is unavailable in this runtime.');
}

function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

/**
 * Generates a fresh device key bundle (X25519 identity + Ed25519 signing + signed X25519 prekey).
 */
export function generateDeviceKeyBundle(deviceId: string): DeviceKeyBundle {
  const identityKeys = x25519.keygen();
  const signingKeys = ed25519.keygen();
  const signedPrekey = x25519.keygen();

  const signature = ed25519.sign(signedPrekey.publicKey, signingKeys.secretKey);

  return {
    deviceId,
    identityPrivateKeyB64: toBase64(identityKeys.secretKey),
    identityPublicKeyB64: toBase64(identityKeys.publicKey),
    signingPrivateKeyB64: toBase64(signingKeys.secretKey),
    signingPublicKeyB64: toBase64(signingKeys.publicKey),
    signedPrekeyPrivateB64: toBase64(signedPrekey.secretKey),
    signedPrekeyPublicB64: toBase64(signedPrekey.publicKey),
    prekeySignatureB64: toBase64(signature),
  };
}

/**
 * Verifies a signed prekey published by a remote device.
 */
export function verifySignedPrekey(
  signedPrekeyPublicB64: string,
  prekeySignatureB64: string,
  signingPublicKeyB64: string
): boolean {
  try {
    return ed25519.verify(
      fromBase64(prekeySignatureB64),
      fromBase64(signedPrekeyPublicB64),
      fromBase64(signingPublicKeyB64)
    );
  } catch {
    return false;
  }
}

/**
 * Encrypts a UTF-8 message plaintext for one or more recipient devices using:
 * 1. Fresh 256-bit AES-GCM content key
 * 2. Ephemeral X25519 ECDH + HKDF-SHA256 per target device public key
 */
export async function encryptMessageForDevices(
  plaintext: string,
  recipientDevicePublicKeys: Array<{ deviceKeyId: string; publicKeyB64: string }>
): Promise<EncryptedMessagePayload> {
  if (recipientDevicePublicKeys.length === 0) {
    throw new Error('At least one recipient device public key is required for E2EE encryption.');
  }

  const subtle = getSubtle();
  const rawMessageKey = randomBytes(32);
  const contentIv = randomBytes(12);

  const aesKey = await subtle.importKey(
    'raw',
    toArrayBuffer(rawMessageKey),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const encodedText = new TextEncoder().encode(plaintext);
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(contentIv) },
    aesKey,
    toArrayBuffer(encodedText)
  );

  const encryptedKeys: Record<string, WrappedKeyEnvelope> = {};

  await Promise.all(
    recipientDevicePublicKeys.map(async (recipient) => {
      const ephemeral = x25519.keygen();
      const sharedSecret = x25519.getSharedSecret(
        ephemeral.secretKey,
        fromBase64(recipient.publicKeyB64)
      );

      const wrapKeyBytes = hkdf(sha256, sharedSecret, undefined, INFO_MESSAGE_WRAP, 32);
      const wrapKey = await subtle.importKey(
        'raw',
        toArrayBuffer(wrapKeyBytes),
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
      );

      const wrapIv = randomBytes(12);
      const wrappedBuffer = await subtle.encrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(wrapIv) },
        wrapKey,
        toArrayBuffer(rawMessageKey)
      );

      encryptedKeys[recipient.deviceKeyId] = {
        wrappedKey: toBase64(new Uint8Array(wrappedBuffer)),
        ephemeralPubKey: toBase64(ephemeral.publicKey),
        iv: toBase64(wrapIv),
      };
    })
  );

  return {
    ciphertext: toBase64(new Uint8Array(cipherBuffer)),
    iv: toBase64(contentIv),
    encryptedKeys,
  };
}

/**
 * Decrypts a message encrypted for the current device using its X25519 private key.
 */
export async function decryptMessageForDevice(
  payload: EncryptedMessagePayload,
  deviceKeyId: string,
  devicePrivateKeyB64: string
): Promise<string> {
  const envelope = payload.encryptedKeys[deviceKeyId];
  if (!envelope) {
    throw new Error(`No encrypted key envelope found for device ${deviceKeyId}`);
  }

  const subtle = getSubtle();
  const sharedSecret = x25519.getSharedSecret(
    fromBase64(devicePrivateKeyB64),
    fromBase64(envelope.ephemeralPubKey)
  );

  const wrapKeyBytes = hkdf(sha256, sharedSecret, undefined, INFO_MESSAGE_WRAP, 32);
  const wrapKey = await subtle.importKey(
    'raw',
    toArrayBuffer(wrapKeyBytes),
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const rawMessageKeyBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(envelope.iv)) },
    wrapKey,
    toArrayBuffer(fromBase64(envelope.wrappedKey))
  );

  const aesKey = await subtle.importKey(
    'raw',
    rawMessageKeyBuffer,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const plainBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(payload.iv)) },
    aesKey,
    toArrayBuffer(fromBase64(payload.ciphertext))
  );

  return new TextDecoder().decode(plainBuffer);
}

/**
 * Encrypts binary attachment bytes client-side before upload to Supabase Storage.
 */
export async function encryptAttachmentBytes(data: Uint8Array): Promise<{
  encryptedBytes: Uint8Array;
  fileKeyB64: string;
  ivB64: string;
  sha256Hex: string;
}> {
  const subtle = getSubtle();
  const fileKey = randomBytes(32);
  const iv = randomBytes(12);

  const key = await subtle.importKey(
    'raw',
    toArrayBuffer(fileKey),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const encryptedBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(data)
  );

  const encryptedBytes = new Uint8Array(encryptedBuffer);
  const digest = sha256(encryptedBytes);

  return {
    encryptedBytes,
    fileKeyB64: toBase64(fileKey),
    ivB64: toBase64(iv),
    sha256Hex: bytesToHex(digest),
  };
}

/**
 * Decrypts binary attachment bytes after download and verifies SHA-256 integrity.
 */
export async function decryptAttachmentBytes(
  encryptedBytes: Uint8Array,
  fileKeyB64: string,
  ivB64: string,
  expectedSha256Hex?: string | null
): Promise<Uint8Array> {
  if (expectedSha256Hex) {
    const actual = bytesToHex(sha256(encryptedBytes));
    if (actual !== expectedSha256Hex) {
      throw new Error('Attachment integrity check failed (SHA-256 mismatch).');
    }
  }

  const subtle = getSubtle();
  const key = await subtle.importKey(
    'raw',
    toArrayBuffer(fromBase64(fileKeyB64)),
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const decrypted = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(ivB64)) },
    key,
    toArrayBuffer(encryptedBytes)
  );

  return new Uint8Array(decrypted);
}

/**
 * Computes a deterministic 60-digit safety number from two users' X25519 identity public keys.
 */
export function computeSafetyNumber(pubKeyAB64: string, pubKeyBB64: string): string {
  const a = fromBase64(pubKeyAB64);
  const b = fromBase64(pubKeyBB64);
  const hexA = bytesToHex(a);
  const hexB = bytesToHex(b);
  const sorted = hexA < hexB ? [a, b] : [b, a];

  const combined = new Uint8Array(sorted[0].length + sorted[1].length + INFO_SAFETY_NUM.length);
  combined.set(sorted[0], 0);
  combined.set(sorted[1], sorted[0].length);
  combined.set(INFO_SAFETY_NUM, sorted[0].length + sorted[1].length);

  const digest = sha256(combined);
  // Convert 32 bytes into 12 groups of 5 digits (60 digits)
  const digits: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const o = (i * 2) % (digest.length - 2);
    const val = ((digest[o] << 16) | (digest[o + 1] << 8) | digest[o + 2]) % 100000;
    digits.push(val.toString().padStart(5, '0'));
  }
  return digits.join(' ');
}

/**
 * Hashes a normalized phone number with SHA-256 for privacy-preserving contact matching.
 */
export function hashPhoneNumber(e164Phone: string): string {
  const normalized = e164Phone.replace(/[^\d+]/g, '');
  return bytesToHex(sha256(new TextEncoder().encode(normalized)));
}

export { hexToBytes, bytesToHex };
