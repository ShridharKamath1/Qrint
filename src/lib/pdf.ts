import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Shop } from '../types';
import { formatCurrency } from './pricing';

export interface PageDetectResult {
  pageCount: number;
  detected: boolean;
  note?: string;
}

export async function detectFilePageCount(file: File): Promise<PageDetectResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (file.type === 'application/pdf' || ext === 'pdf') {
    try {
      const buffer = await file.arrayBuffer();
      const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
      const count = doc.getPageCount();
      if (count > 0) {
        return { pageCount: count, detected: true };
      }
      return { pageCount: 1, detected: false, note: 'Could not read pages — verify count' };
    } catch {
      return { pageCount: 1, detected: false, note: 'Encrypted/unusual PDF — enter pages manually' };
    }
  }

  if (file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    return { pageCount: 1, detected: true };
  }

  // DOCX / DOC cannot be reliably rendered for page count purely in-browser
  return {
    pageCount: 1,
    detected: false,
    note: 'Word doc — please confirm exact page count',
  };
}

function drawPosterToCanvas(qrCanvas: HTMLCanvasElement, shop: Shop, shopUrl: string): HTMLCanvasElement {
  const width = 1240;
  const height = 1754; // A4 proportion @ ~150 DPI
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Top Indigo Accent Banner
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(0, 0, width, 260);

  // Subtle top geometric mark
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(width - 90, 60, 180, 0, Math.PI * 2);
  ctx.fill();

  // Brand badge
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  roundRect(ctx, 90, 68, 178, 48, 24);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('QRINT', 142, 101);
  // tiny square mark inside badge
  ctx.fillRect(112, 82, 18, 18);
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(117, 87, 8, 8);

  // Shop name
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 58px Inter, system-ui, sans-serif';
  const nameText = shop.shop_name.length > 26 ? shop.shop_name.slice(0, 26) + '…' : shop.shop_name;
  ctx.fillText(nameText, 90, 186);

  if (shop.location) {
    ctx.fillStyle = '#e0e7ff';
    ctx.font = '500 26px Inter, system-ui, sans-serif';
    ctx.fillText(shop.location.slice(0, 62), 90, 228);
  }

  // Headline
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = '800 66px Inter, system-ui, sans-serif';
  ctx.fillText('Scan to Print', width / 2, 390);

  ctx.fillStyle = '#475569';
  ctx.font = '500 30px Inter, system-ui, sans-serif';
  ctx.fillText('No app, no login, no WhatsApp or USB drive needed', width / 2, 444);

  // QR Container card
  const cardSize = 700;
  const cardX = (width - cardSize) / 2;
  const cardY = 505;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4;
  roundRect(ctx, cardX, cardY, cardSize, cardSize, 40);
  ctx.fill();
  ctx.stroke();

  // Draw QR inside white inner frame
  const qrSize = 560;
  const qrX = (width - qrSize) / 2;
  const qrY = cardY + 70;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, qrX - 24, qrY - 24, qrSize + 48, qrSize + 48, 24);
  ctx.fill();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  // URL pill
  ctx.fillStyle = '#eef2ff';
  roundRect(ctx, 200, 1246, width - 400, 68, 34);
  ctx.fill();
  ctx.fillStyle = '#3730a3';
  ctx.font = '600 26px "JetBrains Mono", monospace';
  ctx.fillText(shopUrl.replace(/^https?:\/\//, ''), width / 2, 1289);

  // 3 Steps
  const steps = [
    { num: '1', title: 'Scan QR', sub: 'Open in phone camera' },
    { num: '2', title: 'Upload & Pick', sub: 'B&W, Color, Copies' },
    { num: '3', title: 'Get Token', sub: 'Pay & collect at counter' },
  ];
  const stepWidth = 320;
  const startX = (width - stepWidth * 3 - 60) / 2;
  steps.forEach((s, i) => {
    const sx = startX + i * (stepWidth + 30);
    const sy = 1368;
    ctx.fillStyle = '#f1f5f9';
    roundRect(ctx, sx, sy, stepWidth, 148, 24);
    ctx.fill();
    ctx.fillStyle = '#4f46e5';
    ctx.beginPath();
    ctx.arc(sx + 52, sy + 74, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(s.num, sx + 52, sy + 84);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 26px Inter, system-ui, sans-serif';
    ctx.fillText(s.title, sx + 96, sy + 66);
    ctx.fillStyle = '#64748b';
    ctx.font = '500 20px Inter, system-ui, sans-serif';
    ctx.fillText(s.sub, sx + 96, sy + 100);
  });

  // Rates footer bar
  ctx.fillStyle = '#0f172a';
  roundRect(ctx, 90, 1558, width - 180, 108, 24);
  ctx.fill();

  const rateItems = [
    `B&W Single: ${formatCurrency(shop.rates.bw_single, shop.currency)}/pg`,
    `B&W Duplex: ${formatCurrency(shop.rates.bw_double, shop.currency)}/pg`,
    `Color Single: ${formatCurrency(shop.rates.color_single, shop.currency)}/pg`,
    `Color Duplex: ${formatCurrency(shop.rates.color_double, shop.currency)}/pg`,
  ];
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px Inter, system-ui, sans-serif';
  ctx.fillText('A4 STANDARD PRINT RATES', width / 2, 1596);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(rateItems.join('   •   '), width / 2, 1636);

  // Subtle footer credit
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 20px Inter, system-ui, sans-serif';
  ctx.fillText('Powered by Qrint — Instant Private Print Ordering', width / 2, 1712);

  return canvas;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function downloadQrPosterPng(qrCanvas: HTMLCanvasElement, shop: Shop, shopUrl: string) {
  const poster = drawPosterToCanvas(qrCanvas, shop, shopUrl);
  const link = document.createElement('a');
  link.download = `qrint-poster-${shop.slug}.png`;
  link.href = poster.toDataURL('image/png', 1.0);
  link.click();
}

export async function downloadQrPosterPdf(qrCanvas: HTMLCanvasElement, shop: Shop, shopUrl: string, size: 'A4' | 'A5' = 'A4') {
  const posterCanvas = drawPosterToCanvas(qrCanvas, shop, shopUrl);
  const pngBytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    posterCanvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to generate poster image.'));
        return;
      }
      blob.arrayBuffer().then(resolve, reject);
    }, 'image/png', 1.0);
  });

  const pdfDoc = await PDFDocument.create();
  const pageDims: [number, number] = size === 'A5' ? [419.53, 595.28] : [595.28, 841.89];
  const page = pdfDoc.addPage(pageDims);
  const pngImage = await pdfDoc.embedPng(pngBytes);

  page.drawImage(pngImage, {
    x: 0,
    y: 0,
    width: pageDims[0],
    height: pageDims[1],
  });

  // Add selectable URL metadata text invisibly or clean metadata
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  pdfDoc.setTitle(`${shop.shop_name} — Qrint Printable QR Poster (${size})`);
  pdfDoc.setCreator('Qrint');
  page.drawText('', { x: 0, y: 0, size: 1, font, color: rgb(1, 1, 1) });

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = `qrint-poster-${shop.slug}-${size}.pdf`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
