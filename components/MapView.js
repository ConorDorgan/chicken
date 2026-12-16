'use client';
import { useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';

// Thin wrapper around Leaflet. All markers are emoji/div icons so no image assets are needed.
// props:
//   pubs:   [{ id, name, lat, lng, icon, dim, highlight }]
//   people: [{ id, lat, lng, label, stale, me }]
//   zone:   { center_lat, center_lng, radius_m } | null
//   routes: [{ color, points: [[lat,lng], ...] }]
//   onPubClick(pub), onMapClick({lat,lng})
//   height (css), fitKey (change to re-fit bounds), fitZone (include the whole zone circle when fitting)
export default function MapView({
  pubs = [],
  people = [],
  zone = null,
  routes = [],
  onPubClick,
  onMapClick,
  onViewChange,
  height = '45vh',
  fitKey,
  fitZone = false,
}) {
  const el = useRef(null);
  const map = useRef(null);
  const L = useRef(null);
  const layer = useRef(null);
  const cbs = useRef({});
  cbs.current = { onPubClick, onMapClick, onViewChange };
  const fitted = useRef(null);

  useEffect(() => {
    let alive = true;
    import('leaflet').then((mod) => {
      if (!alive || map.current) return;
      L.current = mod.default || mod;
      map.current = L.current.map(el.current, { zoomControl: true, attributionControl: true });
      L.current
        .tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '© OpenStreetMap',
        })
        .addTo(map.current);
      map.current.setView([51.8985, -8.4756], 14); // Cork city centre
      map.current.on('click', (e) => cbs.current.onMapClick?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
      const reportView = () => {
        const b = map.current.getBounds();
        cbs.current.onViewChange?.({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
      };
      map.current.on('moveend', reportView);
      setTimeout(reportView, 0);
      layer.current = L.current.layerGroup().addTo(map.current);
      draw();
    });
    return () => {
      alive = false;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubs, people, zone, routes, fitKey]);

  function draw() {
    const Lf = L.current;
    if (!Lf || !map.current) return;
    layer.current.clearLayers();
    const bounds = [];

    if (zone) {
      const alert = getComputedStyle(document.documentElement).getPropertyValue('--alert').trim() || '#ff5a7a';
      Lf.circle([zone.center_lat, zone.center_lng], {
        radius: zone.radius_m,
        color: alert,
        weight: 4,
        fillColor: alert,
        fillOpacity: 0.07,
        dashArray: '10 8',
        className: 'zone-ring',
      }).addTo(layer.current);
      if (fitZone) {
        const b = Lf.latLng(zone.center_lat, zone.center_lng).toBounds(zone.radius_m * 2);
        bounds.push([b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]);
      }
    }

    for (const r of routes) {
      if (r.points.length > 1) {
        Lf.polyline(r.points, { color: r.color, weight: 4, opacity: 0.8 }).addTo(layer.current);
      }
    }

    for (const p of pubs) {
      // small = a lightweight dot (used for the long list of not-yet-added pubs), name on tap
      if (p.small) {
        const css = getComputedStyle(document.documentElement);
        const dot = Lf.circleMarker([p.lat, p.lng], {
          radius: p.highlight ? 11 : 8,
          weight: 3,
          color: p.highlight ? css.getPropertyValue('--chick-edge').trim() : '#ffffff',
          fillColor: p.highlight ? css.getPropertyValue('--chick').trim() : '#7d86b3',
          fillOpacity: 1,
        }).addTo(layer.current);
        dot.bindTooltip(escapeHtml(p.name), { direction: 'top', offset: [0, -8] });
        dot.on('click', (e) => {
          Lf.DomEvent.stopPropagation(e);
          cbs.current.onPubClick?.(p);
        });
        if (!p.noFit) bounds.push([p.lat, p.lng]);
        continue;
      }
      const icon = Lf.divIcon({
        className: '',
        html: `<div class="pin ${p.tone ? 'pin-' + p.tone : ''} ${p.dim ? 'pin-dim' : ''} ${p.highlight ? 'pin-hi' : ''}">${p.icon || '🍺'}</div>
               <div class="pin-label ${p.dim ? 'pin-dim' : ''}">${escapeHtml(p.name)}</div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });
      const m = Lf.marker([p.lat, p.lng], { icon }).addTo(layer.current);
      m.on('click', (e) => {
        Lf.DomEvent.stopPropagation(e);
        cbs.current.onPubClick?.(p);
      });
      bounds.push([p.lat, p.lng]);
    }

    for (const t of people) {
      if (t.lat == null) continue;
      const icon = Lf.divIcon({
        className: '',
        html: `<div class="person ${t.stale ? 'person-stale' : ''} ${t.me ? 'person-me' : ''}" style="${t.color ? '--person:' + t.color : ''}">${escapeHtml(
          t.label
        )}</div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      Lf.marker([t.lat, t.lng], { icon, zIndexOffset: 1000 }).addTo(layer.current);
      bounds.push([t.lat, t.lng]);
    }

    const key = fitKey ?? (bounds.length ? 'auto' : null);
    if (bounds.length && fitted.current !== key) {
      fitted.current = key;
      map.current.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
    }
  }

  return <div ref={el} className="sticker z-0 w-full overflow-hidden rounded-3xl border-2" style={{ height }} role="region" aria-label="Map" />;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
