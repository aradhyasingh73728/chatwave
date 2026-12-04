import React, { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Flag,
  MessageSquare,
  Search,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ContactItem, Profile } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { hashPhoneNumber } from '../lib/e2ee';
import { Avatar } from './BrandLogo';

export function ContactsScreen({
  contacts,
  onRefreshContacts,
  onStartChat,
}: {
  contacts: ContactItem[];
  onRefreshContacts: () => void;
  onStartChat: (peerUserId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [syncModal, setSyncModal] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [rawNumbers, setRawNumbers] = useState('');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [reportUser, setReportUser] = useState<Profile | null>(null);
  const [reportReason, setReportReason] = useState('Spam or abuse');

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

  const addContact = async (userId: string) => {
    await apiRequest('/api/contacts', {
      method: 'POST',
      body: JSON.stringify({ contact_user_id: userId }),
    });
    onRefreshContacts();
  };

  const blockUser = async (userId: string) => {
    await apiRequest('/api/contacts/block', {
      method: 'POST',
      body: JSON.stringify({ blocked_id: userId }),
    });
    onRefreshContacts();
  };

  const handleConsentSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentChecked) return;
    const phones = rawNumbers
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => /^\+[1-9]\d{6,14}$/.test(s));

    const hashes = phones.map((p) => hashPhoneNumber(p));
    const res = await apiRequest<{ matched: Profile[] }>('/api/contacts/sync', {
      method: 'POST',
      body: JSON.stringify({ consent_granted: true, phone_hashes: hashes }),
    });
    setSyncMessage(`Matched ${res.matched.length} registered ChatWave user(s) via hashed lookup.`);
    onRefreshContacts();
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
  };

  const contactIds = new Set(contacts.map((c) => c.contact_user_id));

  return (
    <div className="flex-1 h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold">Contacts</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Find people by username or phone number, or sync with explicit consent
            </p>
          </div>
          <button
            onClick={() => setSyncModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Users className="w-4 h-4 text-emerald-600" />
            Sync Phone Numbers
          </button>
        </div>

        {/* Search Directory */}
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search @username, display name, or +phone"
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium"
          >
            {searching ? 'Searching...' : 'Find'}
          </button>
        </form>

        {results.length > 0 && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <h2 className="text-sm font-semibold">Search Results</h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((u) => (
                <div key={u.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={u.avatar_url} name={u.display_name} isOnline={u.is_online} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{u.display_name}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {u.username ? `@${u.username}` : u.phone_number || 'ChatWave user'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!contactIds.has(u.id) && (
                      <button
                        onClick={() => addContact(u.id)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 text-xs font-medium inline-flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Add
                      </button>
                    )}
                    <button
                      onClick={() => onStartChat(u.id)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-1"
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
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-semibold">My Contacts ({contacts.length})</h2>
          {contacts.length === 0 ? (
            <p className="text-xs text-slate-500">
              No saved contacts yet. Search for a user above to add them.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {contacts.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={c.profile.avatar_url}
                      name={c.profile.display_name}
                      isOnline={c.profile.is_online}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{c.profile.display_name}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {c.profile.bio || (c.profile.username ? `@${c.profile.username}` : '')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onStartChat(c.contact_user_id)}
                      title="Message"
                      className="p-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setReportUser(c.profile)}
                      title="Report user"
                      className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => blockUser(c.contact_user_id)}
                      title="Block user"
                      className="p-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600"
                    >
                      <Ban className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Explicit Consent Contact Sync Modal */}
      {syncModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="font-display font-bold">Privacy-First Contact Discovery</h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              ChatWave never uploads your full address book automatically. Numbers you enter below are hashed locally with SHA-256 on your device before matching.
            </p>
            <form onSubmit={handleConsentSync} className="space-y-3">
              <textarea
                rows={4}
                value={rawNumbers}
                onChange={(e) => setRawNumbers(e.target.value)}
                placeholder="+14155550101&#10;+442079460921"
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
              />
              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 accent-emerald-600"
                />
                <span>
                  I explicitly consent to sending SHA-256 hashes of these phone numbers to discover registered ChatWave contacts.
                </span>
              </label>
              {syncMessage && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> {syncMessage}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSyncModal(false)}
                  className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={!consentChecked}
                  className="flex-1 h-10 rounded-xl bg-emerald-600 text-white text-xs font-medium disabled:opacity-50"
                >
                  Match Hashed Numbers
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportUser && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitReport}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h3 className="font-display font-bold">Report {reportUser.display_name}</h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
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
                className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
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
    </div>
  );
}
