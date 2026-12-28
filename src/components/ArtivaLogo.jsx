import React from 'react';

export function ArtivaLogo({ size = 'md', showWordmark = true, showTagline = false, isSplash = false, lightMode = false, wordmarkClassName = '', className = '' }) {
  const sizeClasses = {
    sm: { box: 'w-9 h-9', text: 'text-[19px]', tagline: 'text-[11px]' },
    md: { box: 'w-11 h-11', text: 'text-2xl', tagline: 'text-[11px]' },
    lg: { box: 'w-16 h-16', text: 'text-4xl', tagline: 'text-xs' },
    xl: { box: 'w-24 h-24', text: 'text-5xl', tagline: 'text-sm' },
  }[size] || { box: 'w-11 h-11', text: 'text-2xl', tagline: 'text-[11px]' };

  return (
    <div className={`inline-flex items-center gap-2 select-none flex-shrink-0 ${className}`}>
      <div className={`relative ${sizeClasses.box} flex-shrink-0`}>
        <img src={lightMode ? "/logo/artiva-mark-dark.png" : "/logo/artiva-mark-light.png"} alt="" aria-hidden="true" className="block w-full h-full object-contain drop-shadow-sm" />
      </div>

      {showWordmark && (
        <div className={`flex flex-col justify-center text-left ${wordmarkClassName}`}>
          <span className={`font-extrabold tracking-tight whitespace-nowrap font-['Outfit',sans-serif] ${sizeClasses.text} leading-none ${isSplash ? 'text-[#16D4C6]' : (lightMode ? 'text-[#ffffff]' : 'text-[#0E3B40]')}`}>
            Artiva
          </span>
          {showTagline && (
            <span className={`font-medium ${sizeClasses.tagline} ${lightMode ? 'text-[#16D4C6]' : 'text-[#0E5C63]'} tracking-wide mt-0.5`}>
              Verified. Fast. Protected.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
