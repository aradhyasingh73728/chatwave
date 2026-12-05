import assert from 'node:assert/strict';
import test from 'node:test';
import { validateMagicBytes } from '../server/middleware/upload.js';
import {
  contactSyncSchema,
  groupCreateSchema,
  profileUpdateSchema,
  sendMessageSchema,
} from '../server/validation/schemas.js';

test('Validation: contact sync strictly requires explicit consent_granted=true', () => {
  const rejected = contactSyncSchema.safeParse({
    consent_granted: false,
    phone_hashes: ['a'.repeat(64)],
  });
  assert.equal(rejected.success, false);

  const accepted = contactSyncSchema.safeParse({
    consent_granted: true,
    phone_hashes: ['a'.repeat(64)],
  });
  assert.equal(accepted.success, true);
});

test('Validation: profile username enforces lowercase alphanumeric/underscore rules', () => {
  assert.equal(profileUpdateSchema.safeParse({ username: 'valid_user_99' }).success, true);
  assert.equal(profileUpdateSchema.safeParse({ username: 'Invalid User!' }).success, false);
  assert.equal(profileUpdateSchema.safeParse({ username: 'ab' }).success, false);
});

test('Validation: message & group schemas reject invalid payloads', () => {
  assert.equal(
    sendMessageSchema.safeParse({
      client_msg_id: 'msg-12345',
      type: 'text',
      body: 'Hello world',
    }).success,
    true
  );

  assert.equal(
    groupCreateSchema.safeParse({
      name: 'Team',
      member_ids: [],
    }).success,
    false
  );
});

test('Upload security: magic-byte validator rejects spoofed MIME headers', () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pdfHeader = Buffer.from('%PDF-1.7\n...');
  const fakeScript = Buffer.from('<script>alert(1)</script>');

  assert.equal(validateMagicBytes(pngHeader, 'image/png', false), true);
  assert.equal(validateMagicBytes(pdfHeader, 'application/pdf', false), true);
  assert.equal(validateMagicBytes(fakeScript, 'image/png', false), false);
  assert.equal(validateMagicBytes(fakeScript, 'application/pdf', false), false);
  // Encrypted client-side ciphertext blobs use application/octet-stream
  assert.equal(validateMagicBytes(fakeScript, 'application/octet-stream', true), true);
});
