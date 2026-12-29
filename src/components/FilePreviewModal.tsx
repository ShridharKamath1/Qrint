import { useEffect, useState } from 'react';
import { Download, FileText, Loader2, Printer, ShieldAlert, X } from 'lucide-react';
import type { OrderItem } from '../types';
import { downloadAuthenticatedFile, fetchAuthenticatedFileBlob } from '../lib/api';
import { formatFileSize } from '../lib/pricing';
import { PrintSpecBadges } from './PrintSpecBadges';

const ALLOWED_PAPER_SIZES = new Set(['A4', 'A3', 'Legal']);

export async function triggerDirectPrint(item: OrderItem): Promise<void> {
  if (!item.file_url || item.file_deleted) return;
  const isImage = item.file_type.startsWith('image/');
  const isPdf = item.file_type === 'application/pdf' || item.file_name.toLowerCase().endsWith('.pdf');

  if (!isImage && !isPdf) {
    await downloadAuthenticatedFile(item.file_url, item.file_name);
    return;
  }

  const { blobUrl } = await fetchAuthenticatedFileBlob(item.file_url, false);

  if (isImage) {
    const win = window.open('', '_blank', 'noopener,noreferrer,width=900,height=700');
    if (!win) {
      URL.revokeObjectURL(blobUrl);
      await downloadAuthenticatedFile(item.file_url, item.file_name);
      return;
    }

    // Build print document exclusively with safe DOM APIs (prevents XSS from untrusted filenames)
    const doc = win.document;
    doc.title = `Print — ${item.file_name}`;

    const paperSize = ALLOWED_PAPER_SIZES.has(item.paper_size) ? item.paper_size : 'A4';
    const orientation = item.orientation === 'landscape' ? 'landscape' : 'portrait';

    const style = doc.createElement('style');
    style.textContent = `
      @page { size: ${paperSize} ${orientation}; margin: 8mm; }
      body { margin: 0; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
      img { max-width: 100%; max-height: 100vh; object-fit: contain; }
    `;
    doc.head.appendChild(style);

    const img = doc.createElement('img');
    img.src = blobUrl;
    img.alt = item.file_name;
    img.addEventListener('load', () => {
      win.focus();
      win.print();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    });
    doc.body.appendChild(img);
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.src = blobUrl;
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      void downloadAuthenticatedFile(item.file_url!, item.file_name);
    }
    setTimeout(() => {
      iframe.remove();
      URL.revokeObjectURL(blobUrl);
    }, 60_000);
  };
}

export function FilePreviewModal({
  item,
  tokenLabel,
  customerName,
  onClose,
}: {
  item: OrderItem;
  tokenLabel: string;
  customerName: string;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [blobError, setBlobError] = useState(false);

  const isImage = item.file_type.startsWith('image/');
  const isPdf = item.file_type === 'application/pdf' || item.file_name.toLowerCase().endsWith('.pdf');
  const canPreview = Boolean(!item.file_deleted && item.file_url && (isPdf || isImage));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!canPreview || !item.file_url) {
      setBlobUrl(null);
      return;
    }

    let cancelled = false;
    let activeUrl: string | null = null;
    setLoading(true);
    setBlobError(false);

    fetchAuthenticatedFileBlob(item.file_url, false)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.blobUrl);
          return;
        }
        activeUrl = res.blobUrl;
        setBlobUrl(res.blobUrl);
      })
      .catch(() => {
        if (!cancelled) setBlobError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [canPreview, item.file_url]);

  const handleDownload = () => {
    if (!item.file_url) return;
    void downloadAuthenticatedFile(item.file_url, item.file_name).catch(() => setBlobError(true));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-5xl max-h-[92vh] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-slate-50/70">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium mb-1">
              <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                {tokenLabel}
              </span>
              <span>•</span>
              <span className="truncate">{customerName}</span>
              <span>•</span>
              <span>{formatFileSize(item.file_size)}</span>
            </div>
            <h3 className="text-base font-bold text-slate-900 truncate">{item.file_name}</h3>
            <div className="mt-2">
              <PrintSpecBadges item={item} />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!item.file_deleted && item.file_url && (
              <>
                <button
                  type="button"
                  onClick={() => void triggerDirectPrint(item)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center min-h-[420px]">
          {item.file_deleted || !item.file_url ? (
            <div className="max-w-sm text-center rounded-xl bg-white p-6 border border-slate-200 shadow-xs">
              <ShieldAlert className="mx-auto h-10 w-10 text-emerald-600 mb-3" />
              <h4 className="font-bold text-slate-900">File Deleted for Privacy</h4>
              <p className="mt-1 text-sm text-slate-500">
                This customer document was permanently removed from storage. Order billing metadata remains preserved.
              </p>
            </div>
          ) : loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading secure preview...
            </div>
          ) : isPdf && blobUrl && !blobError ? (
            <iframe
              title={item.file_name}
              src={blobUrl}
              onError={() => setBlobError(true)}
              className="h-[68vh] w-full rounded-lg bg-white border border-slate-200 shadow-xs"
            />
          ) : isImage && blobUrl && !blobError ? (
            <img
              src={blobUrl}
              alt={item.file_name}
              onError={() => setBlobError(true)}
              className="max-h-[68vh] max-w-full rounded-lg object-contain bg-white shadow-sm border border-slate-200"
            />
          ) : (
            <div className="max-w-md text-center rounded-xl bg-white p-8 border border-slate-200 shadow-xs">
              <FileText className="mx-auto h-12 w-12 text-indigo-500 mb-3" />
              <h4 className="font-bold text-slate-900">{item.file_name}</h4>
              <p className="mt-1 text-sm text-slate-500">
                Direct preview isn&apos;t available for this file format. Download it to inspect and print with its exact specifications.
              </p>
              <button
                type="button"
                onClick={handleDownload}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition"
              >
                <Download className="h-4 w-4" />
                Download File
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
