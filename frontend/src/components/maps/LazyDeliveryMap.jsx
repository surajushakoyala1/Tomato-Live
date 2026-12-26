import { lazy, Suspense } from 'react';
import { MapFallback } from '../common/RouteFallback';

const DeliveryMapImpl = lazy(() =>
  import('./DeliveryMap').then((module) => ({ default: module.DeliveryMap }))
);

export function DeliveryMap(props) {
  const heightClass = props.heightClass || 'h-[360px]';
  return (
    <Suspense fallback={<MapFallback heightClass={heightClass} />}>
      <DeliveryMapImpl {...props} />
    </Suspense>
  );
}
