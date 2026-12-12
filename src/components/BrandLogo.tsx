import React from 'react';
import { Layers3 } from 'lucide-react';

type BrandLogoProps = {
  size?: 'compact' | 'regular' | 'large';
  className?: string;
};

const sizes = {
  compact: { mark: 'h-8 w-8 rounded-[0.8rem]', icon: 'h-[17px] w-[17px]', word: 'text-[17px]' },
  regular: { mark: 'h-10 w-10 rounded-[1rem]', icon: 'h-5 w-5', word: 'text-[20px]' },
  large: { mark: 'h-[54px] w-[54px] rounded-[1.3rem]', icon: 'h-[27px] w-[27px]', word: 'text-[26px]' },
};

/** Canonical Taskflow AI symbol and lowercase wordmark. */
const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'regular', className = '' }) => {
  const style = sizes[size];

  return (
    <span className={`inline-flex items-center gap-3 ${className}`} aria-label="Taskflow AI">
      <span className={`inline-grid shrink-0 place-items-center bg-[#263d32] text-white shadow-[0_8px_18px_rgba(38,61,50,.14)] ${style.mark}`}>
        <Layers3 className={style.icon} strokeWidth={2.1} aria-hidden="true" />
      </span>
      <span className={`font-display font-bold leading-none tracking-[-.035em] text-[#202a23] ${style.word}`}>
        taskflow<span className="text-[#82936f]">.ai</span>
      </span>
    </span>
  );
};

export default BrandLogo;
