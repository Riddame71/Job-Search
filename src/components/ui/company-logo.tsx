'use client';
/** Company logo with graceful fallback to initials (never a broken image). */
import { useState } from 'react';
import { clsx } from 'clsx';
import { hueFor, initials } from '@/lib/format';

export function CompanyLogo({ src, name, size = 48, className }: { src: string | null | undefined; name: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        style={style}
        className={clsx('flex-none rounded-md border border-line bg-white object-contain', className)}
      />
    );
  }
  const hue = hueFor(name || '?');
  return (
    <div
      aria-hidden
      style={{ ...style, background: `hsl(${hue} 55% 92%)`, color: `hsl(${hue} 45% 30%)`, fontSize: Math.max(11, size * 0.36) }}
      className={clsx('flex flex-none items-center justify-center rounded-md font-bold', className)}
    >
      {initials(name)}
    </div>
  );
}
