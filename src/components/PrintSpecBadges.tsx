import type { OrderItem } from '../types';

export function PrintSpecBadges({ item, compact = false }: { item: OrderItem; compact?: boolean }) {
  const isColor = item.color_mode === 'color';
  const isDouble = item.sides === 'double';
  const isShortEdge = isDouble && item.flip_edge === 'short';
  const isLandscape = item.orientation === 'landscape';
  const isCustomPages = item.page_range && item.page_range.toLowerCase() !== 'all';
  const isNonA4 = item.paper_size !== 'A4';

  const pad = compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {/* Copies */}
      <span
        className={`inline-flex items-center rounded-md font-mono font-bold tracking-wide uppercase ${pad} ${
          item.copies > 1
            ? 'bg-slate-900 text-white ring-1 ring-slate-900'
            : 'bg-slate-100 text-slate-800 ring-1 ring-slate-200'
        }`}
      >
        COPIES: {item.copies}
      </span>

      {/* Color Mode */}
      <span
        className={`inline-flex items-center rounded-md font-bold tracking-wide uppercase ${pad} ${
          isColor
            ? 'bg-fuchsia-600 text-white shadow-xs shadow-fuchsia-600/20'
            : 'bg-slate-700 text-white'
        }`}
      >
        {isColor ? 'COLOR' : 'B&W'}
      </span>

      {/* Sides & Flip Edge */}
      <span
        className={`inline-flex items-center rounded-md font-bold tracking-wide uppercase ${pad} ${
          isShortEdge
            ? 'bg-violet-600 text-white ring-1 ring-violet-700'
            : isDouble
              ? 'bg-indigo-100 text-indigo-900 ring-1 ring-indigo-300'
              : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200'
        }`}
      >
        {isDouble
          ? `DOUBLE-SIDED · ${item.flip_edge === 'short' ? 'SHORT EDGE' : 'LONG EDGE'}`
          : 'SINGLE-SIDED'}
      </span>

      {/* Paper Size */}
      <span
        className={`inline-flex items-center rounded-md font-mono font-bold tracking-wide uppercase ${pad} ${
          isNonA4
            ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
            : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200'
        }`}
      >
        {item.paper_size}
      </span>

      {/* Orientation */}
      <span
        className={`inline-flex items-center rounded-md font-semibold tracking-wide uppercase ${pad} ${
          isLandscape
            ? 'bg-sky-100 text-sky-900 ring-1 ring-sky-300'
            : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
        }`}
      >
        {item.orientation}
      </span>

      {/* Page Range */}
      <span
        className={`inline-flex items-center rounded-md font-mono font-semibold ${pad} ${
          isCustomPages
            ? 'bg-orange-100 text-orange-900 ring-1 ring-orange-300'
            : 'bg-slate-50 text-slate-600 ring-1 ring-slate-200'
        }`}
      >
        {isCustomPages
          ? `PAGES: ${item.page_range} (${item.effective_pages}/${item.page_count})`
          : `ALL ${item.page_count} PG${item.page_count === 1 ? '' : 'S'}`}
      </span>
    </div>
  );
}
