import L from 'leaflet'
import { useEffect, useMemo } from 'react'
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import type { Place } from '../types'

function markerIcon(index: number, active: boolean) {
  return L.divIcon({
    className: '',
    html: `<div class="gl-marker${active ? ' gl-marker--active' : ''}"><span>${index + 1}</span></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 28],
    popupAnchor: [0, -26],
  })
}

function FitToPlaces({ places }: { places: Place[] }) {
  const map = useMap()

  useEffect(() => {
    const timer = window.setTimeout(() => map.invalidateSize(), 120)
    return () => window.clearTimeout(timer)
  }, [map])

  useEffect(() => {
    if (places.length === 0) return
    if (places.length === 1) {
      map.setView([places[0].lat, places[0].lng], 14, { animate: true })
      return
    }
    const bounds = L.latLngBounds(places.map((p) => [p.lat, p.lng] as [number, number]))
    map.fitBounds(bounds, { padding: [44, 44], animate: true })
  }, [map, places])

  return null
}

export default function MapView({
  places,
  activePlaceId,
  onSelect,
}: {
  places: Place[]
  activePlaceId?: string | null
  onSelect?: (id: string) => void
}) {
  const center = useMemo<[number, number]>(() => {
    if (places.length === 0) return [17.061, -96.723]
    return [places[0].lat, places[0].lng]
  }, [places])

  return (
    <MapContainer
      center={center}
      zoom={12}
      scrollWheelZoom={false}
      className="h-full w-full"
      attributionControl
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitToPlaces places={places} />
      {places.map((place, index) => (
        <Marker
          key={place.id}
          position={[place.lat, place.lng]}
          icon={markerIcon(index, place.id === activePlaceId)}
          eventHandlers={{ click: () => onSelect?.(place.id) }}
          zIndexOffset={place.id === activePlaceId ? 1000 : 0}
        >
          <Popup>
            <strong className="font-display text-[15px]">{place.name}</strong>
            <br />
            <span className="text-ink-soft">
              {place.time ? `${place.time} · ` : ''}
              {place.duration ?? ''}
            </span>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  )
}
