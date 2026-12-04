import { useState } from 'react';
import { AudioWaveform, Disc3 } from 'lucide-react';
import type { SourceType } from '../types';

interface TrackThumbnailProps {
  src?: string;
  alt: string;
  sourceType?: SourceType;
  size?: 'sm' | 'md' | 'lg';
}

export function TrackThumbnail({
  src,
  alt,
  sourceType = 'youtube',
  size = 'md',
}: TrackThumbnailProps) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'sm'
      ? 'w-12 h-9 rounded-md'
      : size === 'lg'
        ? 'w-32 h-20 sm:w-40 sm:h-24 rounded-lg'
        : 'w-16 h-11 rounded-md';

  const iconSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-4 h-4';

  const hasValidSrc = Boolean(src && src.startsWith('https://') && !failed);

  if (!hasValidSrc) {
    return (
      <div
        className={`${dims} shrink-0 bg-[#1A2029] border border-white/8 flex items-center justify-center text-amber-400/80`}
        aria-label={alt}
      >
        {sourceType === 'upload' ? (
          <Disc3 className={iconSize} />
        ) : (
          <AudioWaveform className={iconSize} />
        )}
      </div>
    );
  }

  return (
    <div className={`${dims} shrink-0 overflow-hidden bg-[#1A2029] border border-white/8 relative`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}
