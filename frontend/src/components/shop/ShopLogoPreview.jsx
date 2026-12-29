import React, { useState } from 'react';

/** Initials are a fallback, not a link to an image that does not exist. */
export default function ShopLogoPreview({ logo, thumbnail, shopName, label, className, initialClassName, onOpen }) {
  const [failed, setFailed] = useState(false);
  const source = typeof logo === 'string' ? logo.trim() : '';
  if (!source || failed) {
    return <div className={className}>
      <span className={initialClassName}>{shopName.charAt(0).toUpperCase()}</span>
    </div>;
  }

  return <button type="button" aria-label={label} aria-haspopup="dialog" title={label}
    className={`${className} cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700`}
    onClick={() => onOpen({ src: source, kind: 'logo' })}>
    <img src={thumbnail || source} alt={`Logo ${shopName}`} className="h-full w-full object-cover"
      onError={() => setFailed(true)} />
  </button>;
}
