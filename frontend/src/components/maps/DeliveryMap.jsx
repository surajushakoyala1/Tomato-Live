import { useEffect, useMemo } from 'react';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function createPinIcon(color, label) {
  return L.divIcon({
    className: 'custom-tomato-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9999px;background:${color};color:#fff;font-size:12px;font-weight:700;border:3px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,.28);">${label}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -18],
  });
}

function FitBounds({ points }) {
  const map = useMap();

  useEffect(() => {
    if (!points || points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 14, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: true });
  }, [map, points]);

  return null;
}

export function DeliveryMap({
  restaurantLocation = null,
  deliveryLocation = null,
  riderLocation = null,
  heightClass = 'h-[360px]',
  emptyMessage = 'No location coordinates available yet.',
}) {
  const riderIcon = useMemo(() => createPinIcon('#2563eb', 'R'), []);
  const customerIcon = useMemo(() => createPinIcon('#e22a16', 'D'), []);
  const restaurantIcon = useMemo(() => createPinIcon('#d97706', 'K'), []);

  const points = useMemo(() => {
    const list = [];
    if (
      typeof restaurantLocation?.lat === 'number' &&
      typeof restaurantLocation?.lng === 'number'
    ) {
      list.push([restaurantLocation.lat, restaurantLocation.lng]);
    }
    if (typeof deliveryLocation?.lat === 'number' && typeof deliveryLocation?.lng === 'number') {
      list.push([deliveryLocation.lat, deliveryLocation.lng]);
    }
    if (typeof riderLocation?.lat === 'number' && typeof riderLocation?.lng === 'number') {
      list.push([riderLocation.lat, riderLocation.lng]);
    }
    return list;
  }, [restaurantLocation, deliveryLocation, riderLocation]);

  if (points.length === 0) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 text-center text-sm text-slate-500 ${heightClass}`}
      >
        {emptyMessage}
      </div>
    );
  }

  const linePoints =
    riderLocation && deliveryLocation
      ? [
          [riderLocation.lat, riderLocation.lng],
          [deliveryLocation.lat, deliveryLocation.lng],
        ]
      : null;

  return (
    <div className={`relative overflow-hidden rounded-xl border border-slate-200 ${heightClass}`}>
      <MapContainer center={points[0]} zoom={14} scrollWheelZoom className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {restaurantLocation ? (
          <Marker position={[restaurantLocation.lat, restaurantLocation.lng]} icon={restaurantIcon}>
            <Popup>
              <strong>Restaurant</strong>
              <br />
              {restaurantLocation.lat.toFixed(5)}, {restaurantLocation.lng.toFixed(5)}
            </Popup>
          </Marker>
        ) : null}

        {deliveryLocation ? (
          <Marker position={[deliveryLocation.lat, deliveryLocation.lng]} icon={customerIcon}>
            <Popup>
              <strong>Delivery Destination</strong>
              <br />
              {deliveryLocation.address ? `${deliveryLocation.address} — ` : ''}
              {deliveryLocation.lat.toFixed(5)}, {deliveryLocation.lng.toFixed(5)}
            </Popup>
          </Marker>
        ) : null}

        {riderLocation ? (
          <Marker position={[riderLocation.lat, riderLocation.lng]} icon={riderIcon}>
            <Popup>
              <strong>Delivery Rider</strong>
              <br />
              {riderLocation.lat.toFixed(5)}, {riderLocation.lng.toFixed(5)}
              {riderLocation.etaMinutes ? (
                <>
                  <br />
                  Approx. ETA: {riderLocation.etaMinutes} min
                </>
              ) : null}
            </Popup>
          </Marker>
        ) : null}

        {linePoints ? (
          <Polyline
            positions={linePoints}
            pathOptions={{ color: '#e22a16', weight: 3, dashArray: '6 8', opacity: 0.75 }}
          />
        ) : null}

        <FitBounds points={points} />
      </MapContainer>

      <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap gap-2 rounded-lg bg-white/95 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 backdrop-blur">
        {restaurantLocation ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> Restaurant
          </span>
        ) : null}
        {riderLocation ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Rider
          </span>
        ) : null}
        {deliveryLocation ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-tomato-600" /> Destination
          </span>
        ) : null}
        {linePoints ? (
          <span className="text-slate-400">• dashed line = straight-line reference</span>
        ) : null}
      </div>
    </div>
  );
}
