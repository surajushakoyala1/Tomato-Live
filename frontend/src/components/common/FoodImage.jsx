import { useEffect, useState } from 'react';
import { FALLBACK_FOOD_IMAGE } from '../../utils/foodImages';
import { cn } from '../../utils';

export function FoodImage({
  src,
  alt,
  className = '',
  imgClassName = '',
  priority = false,
  fallbackSrc = FALLBACK_FOOD_IMAGE,
}) {
  const [currentSrc, setCurrentSrc] = useState(src || fallbackSrc);

  useEffect(() => {
    setCurrentSrc(src || fallbackSrc);
  }, [src, fallbackSrc]);

  const handleError = () => {
    if (currentSrc !== fallbackSrc) {
      setCurrentSrc(fallbackSrc);
    }
  };

  const hasPositionClass = /\b(absolute|fixed|sticky|static)\b/.test(className);

  return (
    <div
      className={cn(!hasPositionClass && 'relative', 'overflow-hidden bg-cream-100', className)}
    >
      <img
        src={currentSrc}
        alt={alt}
        onError={handleError}
        loading={priority ? undefined : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        className={cn('h-full w-full object-cover object-center transition duration-500', imgClassName)}
      />
    </div>
  );
}
