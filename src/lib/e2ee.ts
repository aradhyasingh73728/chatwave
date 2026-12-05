import {
  computeSafetyNumber,
  decryptAttachmentBytes,
  decryptMessageForDevice,
  encryptAttachmentBytes,
  encryptMessageForDevices,
  generateDeviceKeyBundle,
  hashPhoneNumber,
  type DeviceKeyBundle,
  type EncryptedMessagePayload,
} from '../../shared/crypto-core';
import type { ChatMessage, DeviceSessionBundle } from '../../shared/types';
import { apiRequest } from './api';

const DB_NAME = 'chatwave_e2ee_keystore';
const STORE_NAME = 'device_bundles';
const DEVICE_RECORD_KEY = 'primary_device_bundle';
const BUNDLE_CACHE_TTL_MS = 5 * 60_000;

const deviceBundleMemoryCache = new Map<string, DeviceKeyBundle>();
const conversationBundlesCache = new Map<
  string,
  { devices: DeviceSessionBundle[]; expiresAt: number }
>();
const inflightBundleRequests = new Map<string, Promise<DeviceSessionBundle[]>>();

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readBundleFromIdb(userId: string): Promise<DeviceKeyBundle | null> {
  const cached = deviceBundleMemoryCache.get(userId);
  if (cached) return cached;
  try {
    const db = await openKeystoreDb();
    const result = await new Promise<DeviceKeyBundle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(`${DEVICE_RECORD_KEY}:${userId}`);
      req.onsuccess = () => resolve((req.result as DeviceKeyBundle) || null);
      req.onerror = () => reject(req.error);
    });
    if (result) deviceBundleMemoryCache.set(userId, result);
    return result;
  } catch {
    return null;
  }
}

async function writeBundleToIdb(userId: string, bundle: DeviceKeyBundle): Promise<void> {
  deviceBundleMemoryCache.set(userId, bundle);
  const db = await openKeystoreDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(bundle, `${DEVICE_RECORD_KEY}:${userId}`);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function ensureLocalDeviceKeys(
  userId: string,
  platform: 'web' | 'android' | 'ios'
): Promise<DeviceKeyBundle> {
  let bundle = await readBundleFromIdb(userId);
  if (!bundle) {
    const deviceId = `cw-${crypto.randomUUID()}`;
    bundle = generateDeviceKeyBundle(deviceId);
    await writeBundleToIdb(userId, bundle);
  }

  // Publish public portion only (private keys stay strictly in IndexedDB)
  const deviceName =
    platform === 'android'
      ? 'Android Device'
      : navigator.userAgent.includes('Mobile')
        ? 'Mobile Browser'
        : 'Desktop Browser';

  await apiRequest('/api/keys/device', {
    method: 'POST',
    body: JSON.stringify({
      device_id: bundle.deviceId,
      device_name: deviceName,
      platform,
      identity_public_key: bundle.identityPublicKeyB64,
      signed_prekey: bundle.signedPrekeyPublicB64,
      prekey_signature: bundle.prekeySignatureB64,
      one_time_prekeys: [],
    }),
  });

  return bundle;
}

export async function rotateLocalDeviceKeys(
  userId: string,
  platform: 'web' | 'android' | 'ios'
): Promise<DeviceKeyBundle> {
  const existing = await readBundleFromIdb(userId);
  const deviceId = existing?.deviceId || `cw-${crypto.randomUUID()}`;
  const fresh = generateDeviceKeyBundle(deviceId);
  conversationBundlesCache.clear();
  await writeBundleToIdb(userId, fresh);
  await ensureLocalDeviceKeys(userId, platform);
  return fresh;
}

export function clearConversationBundleCache(): void {
  conversationBundlesCache.clear();
  inflightBundleRequests.clear();
}

async function fetchConversationBundles(uniqueSortedIds: string[]): Promise<DeviceSessionBundle[]> {
  const cacheKey = uniqueSortedIds.join(',');
  const existingReq = inflightBundleRequests.get(cacheKey);
  if (existingReq) return existingReq;

  const reqPromise = apiRequest<{ devices: DeviceSessionBundle[] }>(
    '/api/keys/conversation-bundles',
    {
      method: 'POST',
      body: JSON.stringify({ user_ids: uniqueSortedIds }),
    }
  )
    .then((res) => {
      const devices = res.devices || [];
      conversationBundlesCache.set(cacheKey, {
        devices,
        expiresAt: Date.now() + BUNDLE_CACHE_TTL_MS,
      });
      return devices;
    })
    .finally(() => {
      inflightBundleRequests.delete(cacheKey);
    });

  inflightBundleRequests.set(cacheKey, reqPromise);
  return reqPromise;
}

const KEY_BUNDLE_FETCH_TIMEOUT_MS = 2200;

export function prefetchConversationBundles(participantUserIds: string[]): void {
  const uniqueSortedIds = Array.from(new Set(participantUserIds.filter(Boolean))).sort();
  if (uniqueSortedIds.length === 0) return;
  const cacheKey = uniqueSortedIds.join(',');
  const cached = conversationBundlesCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return;
  fetchConversationBundles(uniqueSortedIds).catch(() => undefined);
}

export async function encryptOutgoingText(
  plaintext: string,
  participantUserIds: string[]
): Promise<{
  payload: EncryptedMessagePayload | null;
  senderKeyId: string | null;
  encryptionStatus: 'e2ee_verified' | 'transport_only';
}> {
  try {
    const uniqueSortedIds = Array.from(new Set(participantUserIds.filter(Boolean))).sort();
    const cacheKey = uniqueSortedIds.join(',');
    const now = Date.now();
    const cached = conversationBundlesCache.get(cacheKey);

    let devices: DeviceSessionBundle[] = [];
    if (cached) {
      devices = cached.devices;
      // Stale-while-revalidate: never block active message send when cached bundles exist
      if (cached.expiresAt <= now) {
        fetchConversationBundles(uniqueSortedIds).catch(() => undefined);
      }
    } else {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        devices = await Promise.race([
          fetchConversationBundles(uniqueSortedIds),
          new Promise<DeviceSessionBundle[]>((resolve) => {
            timer = setTimeout(() => resolve([]), KEY_BUNDLE_FETCH_TIMEOUT_MS);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    if (devices.length === 0) {
      return { payload: null, senderKeyId: null, encryptionStatus: 'transport_only' };
    }

    const targets = devices.map((d) => ({
      deviceKeyId: d.device_id,
      publicKeyB64: d.identity_public_key,
    }));

    const payload = await encryptMessageForDevices(plaintext, targets);
    return {
      payload,
      senderKeyId: targets[0]?.deviceKeyId || null,
      encryptionStatus: 'e2ee_verified',
    };
  } catch {
    return { payload: null, senderKeyId: null, encryptionStatus: 'transport_only' };
  }
}

export async function decryptIncomingMessageText(
  msg: ChatMessage,
  userId: string
): Promise<string> {
  if (msg.deleted_for_everyone) {
    return 'This message was deleted';
  }
  if (!msg.ciphertext || !msg.iv || !msg.encrypted_keys || Object.keys(msg.encrypted_keys).length === 0) {
    return msg.body || '';
  }

  const bundle = await readBundleFromIdb(userId);
  if (!bundle) {
    return msg.body || '[Encrypted message — device key unavailable]';
  }

  try {
    return await decryptMessageForDevice(
      {
        ciphertext: msg.ciphertext,
        iv: msg.iv,
        encryptedKeys: msg.encrypted_keys,
      },
      bundle.deviceId,
      bundle.identityPrivateKeyB64
    );
  } catch {
    return msg.body || '[Unable to decrypt message on this device]';
  }
}

export {
  computeSafetyNumber,
  decryptAttachmentBytes,
  encryptAttachmentBytes,
  hashPhoneNumber,
  readBundleFromIdb,
};
