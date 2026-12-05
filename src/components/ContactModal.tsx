import React, { useEffect, useState } from 'react';
import { Phone, UserCheck, X } from 'lucide-react';
import { COMMON_COUNTRY_CODES, normalizePhoneNumber } from '../../shared/phone';
import type { ContactItem, Profile } from '../../shared/types';
import { apiRequest } from '../lib/api';

export function ContactModal({
  open,
  editingContact,
  prefillPeer,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingContact?: ContactItem | null;
  prefillPeer?: Profile | null;
  onClose: () => void;
  onSaved: (message: string) => void | Promise<void>;
}) {
  const [aliasName, setAliasName] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [notes, setNotes] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditing = Boolean(editingContact?.id);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingContact?.id) {
      setAliasName(editingContact.alias_name || editingContact.profile?.display_name || '');
      const existingPhone = editingContact.saved_phone || editingContact.profile?.phone_number || '';
      if (existingPhone.startsWith('+')) {
        const matchedCc = COMMON_COUNTRY_CODES.find((c) => existingPhone.startsWith(c.code));
        if (matchedCc) {
          setCountryCode(matchedCc.code);
          setPhoneInput(existingPhone.slice(matchedCc.code.length));
        } else {
          setPhoneInput(existingPhone);
        }
      } else {
        setPhoneInput(existingPhone);
      }
      setNotes(editingContact.notes || '');
      setEmail(editingContact.email || '');
    } else if (prefillPeer) {
      setAliasName(prefillPeer.custom_contact_name || prefillPeer.display_name || '');
      const peerPhone = prefillPeer.phone_number || '';
      if (peerPhone.startsWith('+')) {
        const matchedCc = COMMON_COUNTRY_CODES.find((c) => peerPhone.startsWith(c.code));
        if (matchedCc) {
          setCountryCode(matchedCc.code);
          setPhoneInput(peerPhone.slice(matchedCc.code.length));
        } else {
          setPhoneInput(peerPhone);
        }
      } else {
        setPhoneInput(peerPhone);
      }
      setNotes('');
      setEmail('');
    } else {
      setAliasName('');
      setCountryCode('+91');
      setPhoneInput('');
      setNotes('');
      setEmail('');
    }
  }, [open, editingContact, prefillPeer]);

  if (!open) return null;

  const combinedPreview = phoneInput.trim()
    ? normalizePhoneNumber(phoneInput.trim(), countryCode)
    : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = aliasName.trim();
    if (!cleanName) {
      setError('Enter a name to save this contact as.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (isEditing && editingContact) {
        await apiRequest(`/api/contacts/${editingContact.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            alias_name: cleanName,
            ...(phoneInput.trim()
              ? { saved_phone: phoneInput.trim(), country_code: countryCode }
              : {}),
            notes: notes.trim() || null,
            email: email.trim() || null,
          }),
        });
        await onSaved(`Updated "${cleanName}".`);
      } else {
        const hasPhone = Boolean(phoneInput.trim() && combinedPreview);
        const peerId = prefillPeer?.id;
        if (!hasPhone && !peerId) {
          setError('Enter a valid phone number with country code.');
          setSaving(false);
          return;
        }
        const res = await apiRequest<{ matched: boolean }>('/api/contacts', {
          method: 'POST',
          body: JSON.stringify({
            ...(peerId ? { contact_user_id: peerId } : {}),
            ...(hasPhone ? { saved_phone: phoneInput.trim(), country_code: countryCode } : {}),
            alias_name: cleanName,
            notes: notes.trim() || null,
            email: email.trim() || null,
          }),
        });
        await onSaved(
          res.matched || peerId
            ? `Saved "${cleanName}" to your contacts.`
            : `Saved "${cleanName}" (${combinedPreview}). They will link automatically when they join ChatWave.`
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save contact.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 sm:p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-lg text-[var(--cw-text)]">
              {isEditing ? 'Edit Contact' : 'Save New Contact'}
            </h2>
            <p className="text-xs text-[var(--cw-text-muted)]">
              Saved names are private to your account only.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contact dialog"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
              Custom Display Name
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={aliasName}
              onChange={(e) => setAliasName(e.target.value)}
              placeholder="e.g. Rahul, Best Friend, Mom"
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-sm text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
              Phone Number {!isEditing && !prefillPeer ? '' : '(optional)'}
            </label>
            <div className="flex gap-2">
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                aria-label="Country code"
                className="h-11 px-2.5 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-xs font-mono text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
              >
                {COMMON_COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              <div className="relative flex-1 min-w-0">
                <Phone className="w-4 h-4 text-[var(--cw-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required={!isEditing && !prefillPeer}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="9163997421"
                  className="w-full h-11 pl-9 pr-3 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-sm font-mono text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
                />
              </div>
            </div>
            {combinedPreview && (
              <p className="text-[11px] text-[var(--cw-accent-text)] mt-1 flex items-center gap-1 font-mono">
                <UserCheck className="w-3.5 h-3.5" /> Normalized: {combinedPreview}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                Email (optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="friend@example.com"
                className="w-full h-10 px-3 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-xs text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="College friend"
                className="w-full h-10 px-3 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-xs text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold disabled:opacity-50"
            >
              {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Contact'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
