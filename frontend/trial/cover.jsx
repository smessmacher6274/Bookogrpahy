import React, { useState } from 'react';

export default function Cover({ src, title }) {
  const [broken, setBroken] = useState(false);
  return src && !broken
    ? <img className="cover" src={src} alt={title + ' cover'} draggable={false}
        referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    : <div className="cover placeholder" role="img" aria-label={title + ' cover unavailable'}>No cover</div>;
}
