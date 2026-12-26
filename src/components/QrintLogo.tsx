export function QrintLogo({ size = 'md', dark = false }: { size?: 'sm' | 'md' | 'lg'; dark?: boolean }) {
  const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-8 w-8 rounded-lg';
  const text = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className="inline-flex items-center gap-2 select-none">
      <div
        className={`${box} bg-indigo-600 text-white flex items-center justify-center shadow-sm shadow-indigo-600/20`}
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%]" fill="none" stroke="currentColor" strokeWidth="2.4">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z" fill="currentColor" stroke="none" />
        </svg>
      </div>
      <span className={`${text} font-extrabold tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}>
        Qr<span className={dark ? 'text-indigo-400' : 'text-indigo-600'}>int</span>
      </span>
    </div>
  );
}
