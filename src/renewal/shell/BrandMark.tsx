import React, { useId } from 'react';

/**
 * Pick Team 로고 표식. 4K 디자인 에셋의 pickteam-mark.svg(public/design-assets/v4k/branding/)와 같은 도형이고,
 * 파비콘(public/favicon.svg)도 이 도형을 쓴다. 색은 tokens.css의 --ds-brand-mark-* 토큰을 따른다.
 * 한 화면에 여러 번 그려도 그라디언트 id가 겹치지 않도록 useId로 고유 id를 만든다.
 */
export const BrandMark: React.FC<{ className?: string }> = ({ className = 'h-8 w-8' }) => {
  const gradientId = `brand-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop style={{ stopColor: 'var(--ds-brand-mark-start)' }} />
          <stop offset="1" style={{ stopColor: 'var(--ds-brand-mark-end)' }} />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="15" fill={`url(#${gradientId})`} />
      <path d="M20 18h13c9 0 14 5 14 13s-5 13-14 13h-5v5h-8V18zm8 8v11h5c4 0 6-2 6-5.5S37 26 33 26h-5z" fill="#fff" />
      <path d="M40 13h12v6h-4v22h-5V19h-3v-6z" style={{ fill: 'var(--ds-brand-mark-accent)' }} />
    </svg>
  );
};

/** 로고 표식과 제품명 */
export const BrandLockup: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-center gap-2 text-lg font-bold tracking-[-0.01em] text-ink ${className}`}>
    <BrandMark className="h-8 w-8" />
    Pick Team
  </span>
);
