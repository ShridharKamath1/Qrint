import React, { useState } from 'react';
import { Check, KeyRound, Loader2, Lock, Save } from 'lucide-react';
import type { Shop, User } from '../types';
import { apiRequest, setStoredToken } from '../lib/api';

export function SettingsPanel({
  user,
  shop,
  onUpdated,
}: {
  user: User;
  shop: Shop;
  onUpdated: (user: User, shop: Shop) => void;
}) {
  const [shopName, setShopName] = useState(shop.shop_name);
  const [ownerName, setOwnerName] = useState(user.owner_name);
  const [location, setLocation] = useState(shop.location);
  const [contactEmail, setContactEmail] = useState(shop.contact_email || user.email);
  const [slug, setSlug] = useState(shop.slug);
  const [isOpen, setIsOpen] = useState(shop.is_open);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSaved, setPwSaved] = useState(false);
  const [pwError, setPwError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const res = await apiRequest<{ user: User; shop: Shop }>('/api/shop', {
        method: 'PUT',
        auth: true,
        body: JSON.stringify({
          shop_name: shopName,
          owner_name: ownerName,
          location,
          contact_email: contactEmail,
          slug,
          is_open: isOpen,
        }),
      });
      setSlug(res.shop.slug);
      onUpdated(res.user, res.shop);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSaved(false);
    if (newPassword !== confirmPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string }>('/api/auth/change-password', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setStoredToken(res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSaved(true);
      setTimeout(() => setPwSaved(false), 3000);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
    <form onSubmit={handleSave} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Shop Profile &amp; Settings</h2>
        <p className="text-sm text-slate-500">Manage how your shop appears when customers scan your QR code.</p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div>
          <div className="text-sm font-bold text-slate-900">Accepting Print Orders</div>
          <div className="text-xs text-slate-500">
            When closed, customers see a notice and the upload form is disabled.
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition ${
            isOpen ? 'bg-emerald-500' : 'bg-slate-300'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
              isOpen ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Shop Name *</label>
          <input
            required
            type="text"
            maxLength={100}
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Name *</label>
          <input
            required
            type="text"
            maxLength={80}
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">Location / Address</label>
        <input
          type="text"
          maxLength={180}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Shop number, building, landmark"
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">Custom QR Link Slug</label>
        <div className="flex rounded-xl border border-slate-300 overflow-hidden focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
          <span className="inline-flex items-center bg-slate-50 px-3 font-mono text-xs text-slate-500 border-r border-slate-200">
            /shop/
          </span>
          <input
            type="text"
            maxLength={48}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            className="w-full px-3 py-2.5 font-mono text-sm focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
          Contact Email
          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
            <Lock className="h-2.5 w-2.5" /> Private
          </span>
        </label>
        <input
          required
          type="email"
          maxLength={254}
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
        <p className="mt-1 text-xs text-slate-500">
          Never displayed to customers or printed on your QR poster.
        </p>
      </div>

      <div className="pt-2 flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 transition disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
          {saved ? 'Settings Saved!' : 'Save Changes'}
        </button>
      </div>
    </form>

    <form onSubmit={handlePasswordChange} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-indigo-600" />
        <div>
          <h3 className="text-base font-bold text-slate-900">Security &amp; Password</h3>
          <p className="text-xs text-slate-500">Changing your password signs out all other active sessions.</p>
        </div>
      </div>

      {pwError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {pwError}
        </div>
      )}
      {pwSaved && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700">
          Password updated and other sessions revoked.
        </div>
      )}

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">Current Password *</label>
        <input
          required
          type="password"
          autoComplete="current-password"
          maxLength={72}
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">New Password *</label>
          <input
            required
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="At least 8 characters"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm New Password *</label>
          <input
            required
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat new password"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      <div className="pt-1 flex justify-end">
        <button
          type="submit"
          disabled={pwSaving}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition disabled:opacity-60"
        >
          {pwSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
          Update Password
        </button>
      </div>
    </form>
    </div>
  );
}
