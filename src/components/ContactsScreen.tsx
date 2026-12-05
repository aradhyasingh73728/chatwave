import React, { useMemo, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Edit3,
  Flag,
  MessageSquare,
  Phone,
  Search,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { ContactItem, Profile } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { isNativeAndroid, readDeviceContactsWithConsent } from '../lib/capacitor';
import { hashPhoneNumber } from '../lib/e2ee';
import { Avatar } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { ContactModal } from './ContactModal';

export function ContactsScreen({
  contacts,
  onRefreshContacts,
  onStartChat,
  onStartCallWithPeer,
  onViewPhoto,
}: {
  contacts: ContactItem[];
  onRefreshContacts: () => void | Promise<void>;
  onStartChat: (peerUserId: string) => void;
  onStartCallWithPeer?: (peer: Profile, callType: 'audio' | 'video') => void;
  onViewPhoto?: (payload: { src: string | null | undefined; name: string; subtitle?: string }) => void;
}) {
  const [filterText, setFilterText] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactItem | null>(null);
  const [prefillPeer, setPrefillPeer] = useState<Profile | null>(null);
  const [selectedContact, setSelectedContact] = useState<ContactItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContactItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [syncModal, setSyncModal] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [deviceContacts, setDeviceContacts] = useState<Array<{ name: string; phone: string }>>([]);
  const [selectedPhones, setSelectedPhones] = useState<Record<string, boolean>>({});
  const [loadingDeviceContacts, setLoadingDeviceContacts] = useState(false);
  const [rawNumbers, setRawNumbers] = useState('');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [reportUser, setReportUser] = useState<Profile | null>(null);
  const [reportReason, setReportReason] = useState('Spam or abuse');

  const filteredContacts = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const digitsQ = q.replace(/\D/g, '');
    if (!q) return contacts;
    return contacts.filter((c) => {
      const displayName = c.alias_name || c.profile?.display_name || '';
      const originalName = c.profile?.original_display_name || c.profile?.display_name || '';
      const phone = c.saved_phone || c.profile?.phone_number || '';
      const username = c.profile?.username || '';
      const haystack = `${displayName} ${originalName} ${phone} ${username} ${c.notes || ''}`.toLowerCase();
      if (haystack.includes(q)) return true;
      if (digitsQ.length >= 3) {
        return phone.replace(/\D/g, '').includes(digitsQ);
      }
      return false;
    });
  }, [contacts, filterText]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      const res = await apiRequest<{ users: Profile[] }>(
        `/api/profiles/search?q=${encodeURIComponent(query.trim())}`
      );
      setResults(res.users);
    } finally {
      setSearching(false);
    }
  };

  const confirmDeleteContact = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/contacts/${deleteTarget.id}`, { method: 'DELETE' });
      if (selectedContact?.id === deleteTarget.id) {
        setSelectedContact(null);
      }
      setStatusBanner(
        `Removed "${deleteTarget.alias_name || deleteTarget.profile?.display_name || 'contact'}" from your contacts.`
      );
      setDeleteTarget(null);
      await onRefreshContacts();
    } finally {
      setDeleting(false);
    }
  };

  const blockUser = async (userId: string) => {
    await apiRequest('/api/contacts/block', {
      method: 'POST',
      body: JSON.stringify({ blocked_id: userId }),
    });
    setSelectedContact(null);
    await onRefreshContacts();
    setStatusBanner('User blocked.');
  };

  const handleLoadAndroidContacts = async () => {
    if (!consentChecked) return;
    setLoadingDeviceContacts(true);
    setSyncError(null);
    try {
      const list = await readDeviceContactsWithConsent();
      setDeviceContacts(list);
      const initialSel: Record<string, boolean> = {};
      list.slice(0, 25).forEach((item) => {
        initialSel[item.phone] = false;
      });
      setSelectedPhones(initialSel);
      if (list.length === 0) {
        setSyncMessage('No phone numbers found on device.');
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to read phone contacts.');
    } finally {
      setLoadingDeviceContacts(false);
    }
  };

  const handleConsentSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentChecked) return;
    setSyncError(null);
    setSyncMessage(null);

    const chosenFromDevice = deviceContacts.filter((d) => selectedPhones[d.phone]);
    const manualLines = rawNumbers
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 6);

    const selectedContacts = [
      ...chosenFromDevice.map((d) => ({ alias_name: d.name, phone: d.phone })),
      ...manualLines.map((p) => ({ alias_name: p, phone: p })),
    ];

    if (selectedContacts.length > 0) {
      const res = await apiRequest<{ imported_count?: number; matched: Profile[] }>(
        '/api/contacts/sync',
        {
          method: 'POST',
          body: JSON.stringify({
            consent_granted: true,
            selected_contacts: selectedContacts,
            phone_hashes: selectedContacts
              .filter((c) => /^\+[1-9]\d{6,14}$/.test(c.phone))
              .map((c) => hashPhoneNumber(c.phone)),
          }),
        }
      );
      setSyncMessage(
        `Imported ${res.imported_count ?? selectedContacts.length} selected contact(s); matched ${res.matched.length} ChatWave user(s).`
      );
      await onRefreshContacts();
      return;
    }

    setSyncError('Select at least one phone contact or enter a phone number above.');
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportUser) return;
    await apiRequest('/api/contacts/report', {
      method: 'POST',
      body: JSON.stringify({
        reported_user_id: reportUser.id,
        reason: reportReason,
      }),
    });
    setReportUser(null);
    setStatusBanner('Report submitted.');
  };

  const linkedIds = new Set(
    contacts.map((c) => c.contact_user_id).filter((v): v is string => Boolean(v))
  );

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--cw-bg)] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-5 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--cw-text)]">Contacts</h1>
            <p className="text-xs text-[var(--cw-text-muted)]">
              Save friends with custom private names or discover registered ChatWave numbers
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSyncMessage(null);
                setSyncError(null);
                setSyncModal(true);
              }}
              className="min-h-[42px] px-3.5 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface)] hover:bg-[var(--cw-surface-hover)] text-xs font-medium text-[var(--cw-text)] inline-flex items-center gap-2"
            >
              <Users className="w-4 h-4 text-[var(--cw-accent)]" />
              Import Phone Contacts
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingContact(null);
                setPrefillPeer(null);
                setContactModalOpen(true);
              }}
              className="min-h-[42px] px-4 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              Add Contact
            </button>
          </div>
        </div>

        {statusBanner && (
          <div
            style={{ backgroundColor: 'var(--cw-accent-soft)', color: 'var(--cw-accent-text)' }}
            className="p-3 rounded-xl border border-[var(--cw-border)] text-xs flex items-center justify-between gap-2"
          >
            <span>{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="p-1 rounded-lg hover:bg-black/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Directory Search */}
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--cw-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find registered ChatWave users by @username, name, or phone..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-[var(--cw-surface)] border border-[var(--cw-border)] text-sm text-[var(--cw-text)] placeholder:text-[var(--cw-text-muted)] focus:outline-none focus:border-[var(--cw-accent)]"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="h-11 px-5 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-sm font-medium shrink-0"
          >
            {searching ? 'Finding...' : 'Find'}
          </button>
        </form>

        {results.length > 0 && (
          <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--cw-text)]">Search Results</h2>
              <button
                type="button"
                onClick={() => setResults([])}
                className="text-xs text-[var(--cw-text-muted)] hover:text-[var(--cw-text)]"
              >
                Clear
              </button>
            </div>
            <div className="divide-y divide-[var(--cw-border)]">
              {results.map((u) => (
                <div key={u.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={u.avatar_url}
                      name={u.display_name}
                      isOnline={u.is_online}
                      onClick={() =>
                        onViewPhoto?.({
                          src: u.avatar_url,
                          name: u.display_name,
                          subtitle: u.phone_number || (u.username ? `@${u.username}` : undefined),
                        })
                      }
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate text-[var(--cw-text)]">
                        {u.display_name}
                      </p>
                      <p className="text-xs text-[var(--cw-text-muted)] truncate">
                        {u.username ? `@${u.username}` : u.phone_number || 'ChatWave user'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!linkedIds.has(u.id) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingContact(null);
                          setPrefillPeer(u);
                          setContactModalOpen(true);
                        }}
                        className="min-h-[38px] px-3 rounded-xl border border-[var(--cw-accent)] text-[var(--cw-accent-text)] text-xs font-medium inline-flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Save
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onStartChat(u.id)}
                      className="min-h-[38px] px-3 rounded-xl bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-medium inline-flex items-center gap-1"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> Message
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Saved Contacts */}
        <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--cw-text)]">
              My Contacts ({contacts.length})
            </h2>
            {contacts.length > 0 && (
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter saved contacts..."
                className="h-9 px-3 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-xs text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
              />
            )}
          </div>

          {filteredContacts.length === 0 ? (
            <p className="text-xs text-[var(--cw-text-muted)] py-3">
              {contacts.length === 0
                ? 'No saved contacts yet. Tap "Add Contact" to save a friend with your own custom name.'
                : 'No saved contacts match your filter.'}
            </p>
          ) : (
            <div className="divide-y divide-[var(--cw-border)]">
              {filteredContacts.map((c) => {
                const displayName = c.alias_name || c.profile?.display_name || c.saved_phone || 'Contact';
                const phone = c.saved_phone || c.profile?.phone_number || '';
                const linked = Boolean(c.contact_user_id && c.profile);
                return (
                  <div
                    key={c.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedContact(c)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setSelectedContact(c);
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <Avatar
                        src={c.profile?.avatar_url}
                        name={displayName}
                        isOnline={linked ? c.profile?.is_online : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          onViewPhoto?.({
                            src: c.profile?.avatar_url,
                            name: displayName,
                            subtitle: phone || undefined,
                          });
                        }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate text-[var(--cw-text)]">
                          {displayName}
                        </p>
                        <p className="text-xs text-[var(--cw-text-muted)] truncate">
                          {phone ? <span className="font-mono">{phone}</span> : null}
                          {phone && c.profile?.bio ? ' · ' : ''}
                          {linked
                            ? c.profile?.bio || (c.profile?.username ? `@${c.profile.username}` : 'On ChatWave')
                            : 'Saved number · Not registered on ChatWave yet'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {linked && c.contact_user_id && (
                        <button
                          type="button"
                          onClick={() => onStartChat(c.contact_user_id!)}
                          title="Message"
                          aria-label={`Message ${displayName}`}
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] flex items-center justify-center"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingContact(c);
                          setPrefillPeer(null);
                          setContactModalOpen(true);
                        }}
                        title="Edit or rename contact"
                        aria-label={`Edit ${displayName}`}
                        className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)] flex items-center justify-center"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(c)}
                        title="Delete contact"
                        aria-label={`Delete ${displayName}`}
                        className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-red-500/10 text-red-500 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Contact Detail Sheet */}
      {selectedContact && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-[var(--cw-text)]">Contact Details</h3>
              <button
                type="button"
                onClick={() => setSelectedContact(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-[var(--cw-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center text-center gap-2">
              <Avatar
                src={selectedContact.profile?.avatar_url}
                name={selectedContact.alias_name || selectedContact.profile?.display_name || 'Contact'}
                size="xl"
                onClick={() =>
                  onViewPhoto?.({
                    src: selectedContact.profile?.avatar_url,
                    name:
                      selectedContact.alias_name ||
                      selectedContact.profile?.display_name ||
                      'Contact',
                    subtitle: selectedContact.saved_phone || selectedContact.profile?.phone_number || undefined,
                  })
                }
              />
              <div>
                <h4 className="font-display font-bold text-lg text-[var(--cw-text)]">
                  {selectedContact.alias_name || selectedContact.profile?.display_name}
                </h4>
                {selectedContact.profile?.original_display_name &&
                  selectedContact.profile.original_display_name !== selectedContact.alias_name && (
                    <p className="text-xs text-[var(--cw-text-muted)]">
                      ChatWave profile: {selectedContact.profile.original_display_name}
                    </p>
                  )}
                {(selectedContact.saved_phone || selectedContact.profile?.phone_number) && (
                  <p className="text-xs font-mono text-[var(--cw-text-muted)] mt-0.5">
                    {selectedContact.saved_phone || selectedContact.profile?.phone_number}
                  </p>
                )}
              </div>
              {selectedContact.notes && (
                <p className="text-xs text-[var(--cw-text-muted)] bg-[var(--cw-surface-2)] px-3 py-2 rounded-xl w-full">
                  {selectedContact.notes}
                </p>
              )}
              {selectedContact.email && (
                <p className="text-xs text-[var(--cw-text-muted)]">{selectedContact.email}</p>
              )}
            </div>

            {selectedContact.contact_user_id && selectedContact.profile ? (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const uid = selectedContact.contact_user_id!;
                    setSelectedContact(null);
                    onStartChat(uid);
                  }}
                  className="min-h-[42px] rounded-xl bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-semibold flex items-center justify-center gap-1"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Chat
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const peer = selectedContact.profile!;
                    setSelectedContact(null);
                    onStartCallWithPeer?.(peer, 'audio');
                  }}
                  className="min-h-[42px] rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] flex items-center justify-center gap-1"
                >
                  <Phone className="w-3.5 h-3.5" /> Audio
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const peer = selectedContact.profile!;
                    setSelectedContact(null);
                    onStartCallWithPeer?.(peer, 'video');
                  }}
                  className="min-h-[42px] rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] flex items-center justify-center gap-1"
                >
                  <Video className="w-3.5 h-3.5" /> Video
                </button>
              </div>
            ) : (
              <p className="text-xs text-center text-[var(--cw-text-muted)] bg-[var(--cw-surface-2)] p-3 rounded-xl">
                This friend is saved in your contact book. When they sign up on ChatWave with this number, their chat button appears automatically.
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--cw-border)]">
              <button
                type="button"
                onClick={() => {
                  setEditingContact(selectedContact);
                  setPrefillPeer(null);
                  setSelectedContact(null);
                  setContactModalOpen(true);
                }}
                className="flex-1 min-h-[40px] rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] inline-flex items-center justify-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" /> Rename
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(selectedContact);
                }}
                className="flex-1 min-h-[40px] rounded-xl border border-red-500/30 text-red-500 text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            </div>

            {selectedContact.profile && selectedContact.contact_user_id && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setReportUser(selectedContact.profile);
                    setSelectedContact(null);
                  }}
                  className="text-[var(--cw-text-muted)] hover:text-[var(--cw-text)] inline-flex items-center gap-1"
                >
                  <Flag className="w-3.5 h-3.5" /> Report
                </button>
                <button
                  type="button"
                  onClick={() => void blockUser(selectedContact.contact_user_id!)}
                  className="text-red-500 inline-flex items-center gap-1"
                >
                  <Ban className="w-3.5 h-3.5" /> Block user
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Explicit Consent Contact Import Modal */}
      {syncModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[var(--cw-accent-text)]">
                <ShieldAlert className="w-5 h-5" />
                <h3 className="font-display font-bold">Selective Contact Import</h3>
              </div>
              <button
                type="button"
                onClick={() => setSyncModal(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[var(--cw-text-muted)] leading-relaxed">
              ChatWave never uploads your full address book silently. Grant permission only if you want to browse your phone contacts locally and pick specific friends to save.
            </p>

            <label className="flex items-start gap-2.5 text-xs text-[var(--cw-text)] p-3 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 accent-[var(--cw-accent)]"
              />
              <span>
                I explicitly consent to previewing and importing only the contacts I select below.
              </span>
            </label>

            {isNativeAndroid() && (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={!consentChecked || loadingDeviceContacts}
                  onClick={() => void handleLoadAndroidContacts()}
                  className="w-full min-h-[42px] rounded-xl border border-[var(--cw-accent)] text-[var(--cw-accent-text)] text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45"
                >
                  <Smartphone className="w-4 h-4" />
                  {loadingDeviceContacts ? 'Reading Phone Contacts...' : 'Choose From Phone Contacts'}
                </button>

                {deviceContacts.length > 0 && (
                  <div className="max-h-48 overflow-y-auto border border-[var(--cw-border)] rounded-xl divide-y divide-[var(--cw-border)]">
                    {deviceContacts.map((item) => {
                      const checked = Boolean(selectedPhones[item.phone]);
                      return (
                        <button
                          key={item.phone}
                          type="button"
                          onClick={() =>
                            setSelectedPhones((prev) => ({ ...prev, [item.phone]: !checked }))
                          }
                          className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[var(--cw-surface-hover)] text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--cw-text)] truncate">{item.name}</p>
                            <p className="font-mono text-[var(--cw-text-muted)] truncate">{item.phone}</p>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[var(--cw-accent)] border-transparent text-[var(--cw-on-accent)]'
                                : 'border-[var(--cw-border)]'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleConsentSync} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                  Or paste phone numbers (one per line)
                </label>
                <textarea
                  rows={3}
                  value={rawNumbers}
                  onChange={(e) => setRawNumbers(e.target.value)}
                  placeholder="+919163997421&#10;+14155550101"
                  className="w-full p-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] font-mono text-xs text-[var(--cw-text)]"
                />
              </div>

              {syncError && <p className="text-xs text-red-500">{syncError}</p>}
              {syncMessage && (
                <p className="text-xs text-[var(--cw-accent-text)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> {syncMessage}
                </p>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSyncModal(false)}
                  className="flex-1 min-h-[42px] rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={!consentChecked}
                  className="flex-1 min-h-[42px] rounded-xl bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-semibold disabled:opacity-50"
                >
                  Import Selected
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportUser && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitReport}
            className="w-full max-w-sm rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-[var(--cw-text)]">
              Report {reportUser.display_name}
            </h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
            >
              <option value="Spam or abuse">Spam or abuse</option>
              <option value="Harassment">Harassment</option>
              <option value="Impersonation">Impersonation</option>
              <option value="Malicious links or fraud">Malicious links or fraud</option>
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReportUser(null)}
                className="flex-1 h-10 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 h-10 rounded-xl bg-red-600 text-white text-xs font-medium"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      <ContactModal
        open={contactModalOpen}
        editingContact={editingContact}
        prefillPeer={prefillPeer}
        onClose={() => setContactModalOpen(false)}
        onSaved={async (msg) => {
          setStatusBanner(msg);
          await onRefreshContacts();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete contact?"
        description={`Remove "${deleteTarget?.alias_name || deleteTarget?.profile?.display_name || deleteTarget?.saved_phone || 'this contact'}" from your saved contacts? Their ChatWave account and any existing chat history are not affected, and you can add them again anytime.`}
        confirmLabel="Delete Contact"
        destructive
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteContact}
      />
    </div>
  );
}
