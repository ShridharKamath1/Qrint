import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Lock,
  Printer,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { QrintLogo } from '../components/QrintLogo';
import { useAuth } from '../lib/auth';
import { apiRequest } from '../lib/api';
import type { Shop } from '../types';

export function LandingPage() {
  const { user } = useAuth();
  const [featuredShop, setFeaturedShop] = useState<Shop | null>(null);

  useEffect(() => {
    apiRequest<{ shop: Shop | null }>('/api/public/featured-shop')
      .then((res) => setFeaturedShop(res.shop))
      .catch(() => setFeaturedShop(null));
  }, []);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center">
            <QrintLogo />
          </Link>
          <nav className="flex items-center gap-2 sm:gap-3">
            {featuredShop && (
              <Link
                to={`/shop/${featuredShop.slug}`}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <QrCode className="h-4 w-4" />
                Live Shop Example
              </Link>
            )}
            {user ? (
              <Link
                to={user.role === 'super_admin' ? '/admin' : '/dashboard'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 transition"
              >
                {user.role === 'super_admin' ? 'Admin Console' : 'Dashboard'}
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 transition"
                >
                  Create Shop
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-slate-200/70 bg-gradient-to-b from-slate-50 via-white to-white">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.45]"
          style={{
            backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 mb-6">
                <Sparkles className="h-3.5 w-3.5" />
                Built for modern xerox &amp; print shops
              </div>
              <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-6xl leading-[1.08]">
                Replace WhatsApp clutter with{' '}
                <span className="text-indigo-600">one printable QR code.</span>
              </h1>
              <p className="mt-5 max-w-xl text-base sm:text-lg text-slate-600 leading-relaxed">
                Customers scan your counter QR, upload PDFs or images, pick B&amp;W, Color, Duplex &amp; Copies — zero app installs, zero USB drives, zero personal phone numbers exposed. Orders appear live on your dashboard with exact auto-calculated pricing.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  to="/signup"
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 transition"
                >
                  Register Your Print Shop
                  <ArrowRight className="h-4 w-4" />
                </Link>
                {featuredShop && (
                  <Link
                    to={`/shop/${featuredShop.slug}`}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-400 transition"
                  >
                    <Smartphone className="h-4 w-4 text-indigo-600" />
                    Preview Customer Scan View
                  </Link>
                )}
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 transition"
                >
                  Owner Sign In →
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  No customer login required
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Auto PDF page counting
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Auto-delete files after printing
                </span>
              </div>
            </div>

            {/* Interactive UI Mockup */}
            <div className="lg:col-span-5">
              <div className="relative mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl shadow-slate-900/5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Live Incoming Queue</div>
                    <div className="text-sm font-bold text-slate-900">Campus Express Xerox</div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    LIVE
                  </span>
                </div>

                {/* Mock Order 1 */}
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 mb-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-900">#Q-104</span>
                      <span className="text-sm font-semibold text-slate-700">Ananya S.</span>
                    </div>
                    <span className="font-mono text-sm font-bold text-slate-900">₹100</span>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                    <FileText className="h-3.5 w-3.5 text-indigo-500" />
                    <span className="truncate font-medium">Ananya_Resume.pdf</span>
                    <span className="text-slate-400">• 2 pgs</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">COPIES: 5</span>
                    <span className="rounded bg-fuchsia-600 px-1.5 py-0.5 text-[10px] font-bold text-white">COLOR</span>
                    <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">SINGLE-SIDED</span>
                    <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">A4</span>
                  </div>
                </div>

                {/* Mock Order 2 */}
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-900">#Q-102</span>
                      <span className="text-sm font-semibold text-slate-700">Meera P.</span>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                      PRINTING
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">COPIES: 3</span>
                    <span className="rounded bg-fuchsia-600 px-1.5 py-0.5 text-[10px] font-bold text-white">COLOR</span>
                    <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">DUPLEX · SHORT EDGE</span>
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">A3</span>
                  </div>
                </div>

                {/* Floating badge */}
                <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
                      <QrCode className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold">Counter QR Ready</div>
                      <div className="text-[11px] text-slate-400">Export printable A4/A5 poster</div>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-emerald-400 font-semibold">₹2 / pg</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Zero-friction workflow in three steps
          </h2>
          <p className="mt-2 text-slate-600 text-sm sm:text-base">
            Designed so even a busy campus rush hour runs calmly with zero printing mistakes.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {[
            {
              icon: QrCode,
              step: '01',
              title: 'Print your unique shop QR',
              desc: 'Set your B&W, Color, Duplex, and A3/Legal rates once. Download a crisp A4/A5 printable counter poster in one click.',
            },
            {
              icon: Smartphone,
              step: '02',
              title: 'Customers scan & upload',
              desc: 'No apps or logins. Multi-file upload detects PDF page counts automatically and calculates exact cost as they pick specs.',
            },
            {
              icon: Printer,
              step: '03',
              title: 'Approve, print & wipe files',
              desc: 'Orders chime onto your live dashboard with bold spec badges. Print directly from the browser, then delete files with one click.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="group rounded-2xl border border-slate-200 bg-white p-6 hover:border-indigo-200 hover:shadow-md transition"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition">
                  <item.icon className="h-5 w-5" />
                </div>
                <span className="font-mono text-xs font-bold text-slate-400">{item.step}</span>
              </div>
              <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Highlights strip */}
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Zap, title: 'Instant Real-Time Sync', desc: 'Orders push live over WebSockets with audio chime alerts.' },
            { icon: Lock, title: 'Private Contact Info', desc: 'Your phone number and email are never exposed to customers.' },
            { icon: ShieldCheck, title: 'Exact Spec Badges', desc: 'Bold Short-Edge / Long-Edge duplex, color & copies tags.' },
            { icon: Trash2, title: '24h Privacy Cleanup', desc: '1-click deletion + automatic purge of completed job files.' },
          ].map((f) => (
            <div key={f.title} className="rounded-xl bg-slate-50 border border-slate-200/80 p-4">
              <f.icon className="h-5 w-5 text-indigo-600 mb-2" />
              <div className="text-sm font-bold text-slate-900">{f.title}</div>
              <div className="mt-1 text-xs text-slate-600 leading-relaxed">{f.desc}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 px-4 py-8 sm:px-6 text-xs text-slate-500">
          <QrintLogo size="sm" />
          <p>Qrint — Modern QR-Based Print Shop Management System</p>
        </div>
      </footer>
    </div>
  );
}
