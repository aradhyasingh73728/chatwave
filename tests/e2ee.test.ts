import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSafetyNumber,
  decryptAttachmentBytes,
  decryptMessageForDevice,
  encryptAttachmentBytes,
  encryptMessageForDevices,
  generateDeviceKeyBundle,
  hashPhoneNumber,
  verifySignedPrekey,
} from '../shared/crypto-core.js';

test('E2EE: signed prekey verification succeeds for valid bundle and fails if tampered', () => {
  const bundle = generateDeviceKeyBundle('device-alice-1');
  assert.equal(
    verifySignedPrekey(
      bundle.signedPrekeyPublicB64,
      bundle.prekeySignatureB64,
      bundle.signingPublicKeyB64
    ),
    true
  );

  const other = generateDeviceKeyBundle('device-mallory-1');
  assert.equal(
    verifySignedPrekey(
      bundle.signedPrekeyPublicB64,
      bundle.prekeySignatureB64,
      other.signingPublicKeyB64
    ),
    false
  );
});

test('E2EE: encrypts and decrypts message across multiple recipient devices', async () => {
  const alicePhone = generateDeviceKeyBundle('alice-android');
  const bobWeb = generateDeviceKeyBundle('bob-web');
  const bobAndroid = generateDeviceKeyBundle('bob-android');
  const eveDevice = generateDeviceKeyBundle('eve-attacker');

  const secretText = 'Meet at Terminal 2 at 18:30 — bring the signed contract.';
  const payload = await encryptMessageForDevices(secretText, [
    { deviceKeyId: alicePhone.deviceId, publicKeyB64: alicePhone.identityPublicKeyB64 },
    { deviceKeyId: bobWeb.deviceId, publicKeyB64: bobWeb.identityPublicKeyB64 },
    { deviceKeyId: bobAndroid.deviceId, publicKeyB64: bobAndroid.identityPublicKeyB64 },
  ]);

  assert.notEqual(payload.ciphertext, secretText);

  const decBobWeb = await decryptMessageForDevice(
    payload,
    bobWeb.deviceId,
    bobWeb.identityPrivateKeyB64
  );
  const decBobAndroid = await decryptMessageForDevice(
    payload,
    bobAndroid.deviceId,
    bobAndroid.identityPrivateKeyB64
  );

  assert.equal(decBobWeb, secretText);
  assert.equal(decBobAndroid, secretText);

  await assert.rejects(
    decryptMessageForDevice(payload, eveDevice.deviceId, eveDevice.identityPrivateKeyB64)
  );
});

test('E2EE: encrypts binary attachment and detects SHA-256 tampering', async () => {
  const original = new TextEncoder().encode('PDF-BINARY-PAYLOAD-SAMPLE-1234567890');
  const encrypted = await encryptAttachmentBytes(original);

  const decrypted = await decryptAttachmentBytes(
    encrypted.encryptedBytes,
    encrypted.fileKeyB64,
    encrypted.ivB64,
    encrypted.sha256Hex
  );
  assert.deepEqual(decrypted, original);

  // Tamper one byte
  const tampered = new Uint8Array(encrypted.encryptedBytes);
  tampered[0] ^= 0xff;
  await assert.rejects(
    decryptAttachmentBytes(tampered, encrypted.fileKeyB64, encrypted.ivB64, encrypted.sha256Hex)
  );
});

test('E2EE: safety number is symmetric and deterministic', () => {
  const alice = generateDeviceKeyBundle('a1');
  const bob = generateDeviceKeyBundle('b1');

  const n1 = computeSafetyNumber(alice.identityPublicKeyB64, bob.identityPublicKeyB64);
  const n2 = computeSafetyNumber(bob.identityPublicKeyB64, alice.identityPublicKeyB64);

  assert.equal(n1, n2);
  assert.equal(n1.split(' ').length, 12);
});

test('Privacy: phone number hashing normalizes formatting consistently', () => {
  assert.equal(hashPhoneNumber('+1 (415) 555-0199'), hashPhoneNumber('+14155550199'));
  assert.equal(hashPhoneNumber('+14155550199').length, 64);
});
