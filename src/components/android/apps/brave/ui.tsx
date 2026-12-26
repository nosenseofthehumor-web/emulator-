import React from 'react';
import { ChevronLeft, Shield, X } from 'lucide-react';

export const BRAVE_ORANGE = '#FB542B';

export function cx(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(' ');
}

export function BraveMark({ size = 20, className = '' }: { size?: number; className?: string }) {
  return (
    <span
      className={cx('inline-flex items-center justify-center shrink-0 shadow-sm', className)}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        background: 'linear-gradient(140deg,#FF8A4C 0%,#FB542B 55%,#E0300C 100%)',
      }}
    >
      <Shield
        className="text-white"
        style={{ width: size * 0.62, height: size * 0.62 }}
        fill="currentColor"
        strokeWidth={1.4}
      />
    </span>
  );
}

export const cardClass = (dark: boolean) =>
  cx(
    'rounded-xl border',
    dark ? 'bg-slate-900/80 border-slate-800' : 'bg-white border-slate-200'
  );

export function SectionCard({
  dark,
  title,
  action,
  children,
  className = '',
}: {
  dark: boolean;
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx(cardClass(dark), 'p-2.5', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 mb-2">
          {title ? (
            <div className={cx('text-[10px] font-semibold uppercase tracking-wide', dark ? 'text-slate-400' : 'text-slate-500')}>
              {title}
            </div>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  accent = BRAVE_ORANGE,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  accent?: string;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative w-9 h-5 rounded-full transition-colors shrink-0',
        disabled ? 'opacity-40' : '',
        checked ? '' : 'bg-slate-300 dark:bg-slate-700'
      )}
      style={checked ? { background: accent } : undefined}
    >
      <span
        className={cx(
          'absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all',
          checked ? 'left-[18px]' : 'left-0.5'
        )}
      />
    </button>
  );
}

export function SwitchRow({
  dark,
  label,
  detail,
  checked,
  onChange,
  disabled,
  accent,
}: {
  dark: boolean;
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  accent?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <div className={cx('text-[12px] font-medium', dark ? 'text-slate-100' : 'text-slate-800')}>{label}</div>
        {detail && (
          <div className={cx('text-[10px] leading-snug mt-0.5', dark ? 'text-slate-400' : 'text-slate-500')}>
            {detail}
          </div>
        )}
      </div>
      <Toggle checked={checked} onChange={onChange} disabled={disabled} label={label} accent={accent} />
    </div>
  );
}

export function RowButton({
  dark,
  icon,
  label,
  detail,
  right,
  onClick,
  danger,
}: {
  dark: boolean;
  icon?: React.ReactNode;
  label: string;
  detail?: string;
  right?: React.ReactNode;
  onClick?: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cx(
        'w-full flex items-center gap-2.5 px-1 py-2 text-left rounded-lg transition-colors',
        onClick ? (dark ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100') : 'cursor-default'
      )}
    >
      {icon && <span className={cx('shrink-0', danger ? 'text-red-500' : dark ? 'text-slate-400' : 'text-slate-500')}>{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className={cx('block text-[12px] font-medium truncate', danger ? 'text-red-500' : dark ? 'text-slate-100' : 'text-slate-800')}>
          {label}
        </span>
        {detail && (
          <span className={cx('block text-[10px] truncate', dark ? 'text-slate-400' : 'text-slate-500')}>{detail}</span>
        )}
      </span>
      {right && <span className="shrink-0">{right}</span>}
    </button>
  );
}

export function IconButton({
  label,
  onClick,
  dark,
  children,
  active,
  disabled,
  className = '',
}: {
  label: string;
  onClick?: () => void;
  dark: boolean;
  children: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'p-1.5 rounded-lg transition-colors shrink-0',
        disabled ? 'opacity-30' : dark ? 'hover:bg-slate-800' : 'hover:bg-slate-100',
        active && (dark ? 'bg-slate-800' : 'bg-slate-100'),
        dark ? 'text-slate-300' : 'text-slate-600',
        className
      )}
    >
      {children}
    </button>
  );
}

export function Sheet({
  open,
  onClose,
  dark,
  title,
  subtitle,
  children,
  maxHeight = '86%',
  leading,
}: {
  open: boolean;
  onClose: () => void;
  dark: boolean;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxHeight?: string;
  leading?: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="absolute inset-0 z-40 flex flex-col justify-end">
      <button
        type="button"
        aria-label="Close sheet"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px]"
      />
      <div
        className={cx(
          'relative flex flex-col rounded-t-2xl border-t shadow-2xl overflow-hidden animate-[braveSheet_160ms_ease-out]',
          dark ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        )}
        style={{ maxHeight }}
      >
        <div
          className={cx(
            'flex items-start gap-2 px-3 py-2 border-b shrink-0',
            dark ? 'border-slate-800' : 'border-slate-100'
          )}
        >
          {leading}
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold truncate">{title}</div>
            {subtitle && (
              <div className={cx('text-[10px] truncate', dark ? 'text-slate-400' : 'text-slate-500')}>{subtitle}</div>
            )}
          </div>
          <IconButton label="Close" onClick={onClose} dark={dark}>
            <X className="w-4 h-4" />
          </IconButton>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto thin-scrollbar px-3 py-2.5">{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({
  dark,
  title,
  subtitle,
  onBack,
  action,
}: {
  dark: boolean;
  title: string;
  subtitle?: string;
  onBack?: () => void;
  action?: React.ReactNode;
}) {
  return (
    <div
      className={cx(
        'sticky top-0 z-10 flex items-center gap-1.5 px-2 py-2 border-b backdrop-blur',
        dark ? 'bg-slate-950/95 border-slate-800' : 'bg-white/95 border-slate-200'
      )}
    >
      {onBack && (
        <IconButton label="Back" onClick={onBack} dark={dark}>
          <ChevronLeft className="w-4 h-4" />
        </IconButton>
      )}
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-semibold truncate">{title}</div>
        {subtitle && (
          <div className={cx('text-[10px] truncate', dark ? 'text-slate-400' : 'text-slate-500')}>{subtitle}</div>
        )}
      </div>
      {action}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  dark,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (next: T) => void;
  dark: boolean;
}) {
  return (
    <div
      className={cx(
        'flex items-center gap-0.5 p-0.5 rounded-lg border',
        dark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
      )}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          className={cx(
            'flex-1 px-2 py-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap',
            value === option.id
              ? 'bg-[#FB542B] text-white shadow-sm'
              : dark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-500 hover:text-slate-800'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ProgressBar({
  value,
  dark,
  accent = BRAVE_ORANGE,
  height = 3,
}: {
  value: number;
  dark: boolean;
  accent?: string;
  height?: number;
}) {
  return (
    <div
      className={cx('w-full rounded-full overflow-hidden', dark ? 'bg-slate-800' : 'bg-slate-200')}
      style={{ height }}
    >
      <div
        className="h-full rounded-full transition-[width] duration-200"
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: accent }}
      />
    </div>
  );
}

export function EmptyState({
  dark,
  icon,
  title,
  detail,
}: {
  dark: boolean;
  icon: React.ReactNode;
  title: string;
  detail?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 px-4">
      <div className={cx('mb-2', dark ? 'text-slate-600' : 'text-slate-300')}>{icon}</div>
      <div className={cx('text-[12px] font-semibold', dark ? 'text-slate-200' : 'text-slate-700')}>{title}</div>
      {detail && (
        <div className={cx('text-[10px] mt-1 max-w-[230px] leading-snug', dark ? 'text-slate-500' : 'text-slate-500')}>
          {detail}
        </div>
      )}
    </div>
  );
}

export function Chip({
  children,
  tone = 'neutral',
  dark,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'orange' | 'green' | 'blue' | 'purple' | 'red';
  dark: boolean;
}) {
  const tones: Record<string, string> = {
    neutral: dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600',
    orange: 'bg-[#FB542B]/15 text-[#FB542B]',
    green: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    blue: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    purple: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    red: 'bg-red-500/15 text-red-600 dark:text-red-400',
  };
  return (
    <span className={cx('inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-semibold', tones[tone])}>
      {children}
    </span>
  );
}

export function faviconUrl(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    if (!host) return null;
    return `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`;
  } catch {
    return null;
  }
}

export function SiteAvatar({
  url,
  label,
  size = 26,
  color,
  glyph,
}: {
  url?: string;
  label: string;
  size?: number;
  color?: string;
  glyph?: string;
}) {
  const [failed, setFailed] = React.useState(false);
  const icon = url && !failed ? faviconUrl(url) : null;
  return (
    <span
      className="relative inline-flex items-center justify-center rounded-lg overflow-hidden shrink-0"
      style={{ width: size, height: size, background: color ?? '#1F2937' }}
    >
      {icon ? (
        <img
          src={icon}
          alt=""
          width={size * 0.62}
          height={size * 0.62}
          className="object-contain"
          onError={() => setFailed(true)}
          referrerPolicy="no-referrer"
        />
      ) : (
        <span className="text-white font-semibold" style={{ fontSize: size * 0.42 }}>
          {(glyph ?? label.charAt(0)).toUpperCase()}
        </span>
      )}
    </span>
  );
}
