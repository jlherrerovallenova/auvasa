import { useState, useCallback, useEffect, useRef } from 'react';
import type { BusStop } from '../types/bus.ts';

interface GeoState {
  lat: number | null;
  lon: number | null;
  accuracy: number | null;
  loading: boolean;
  error: string | null;
}

// Haversine distance in meters
export function getDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // meters
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function formatGeolocationError(err: GeolocationPositionError): string {
  if (err.code === 1) {
    return 'Permiso de ubicación denegado. Actívalo en los ajustes del navegador para este sitio.';
  }
  if (err.code === 2) {
    return 'No se pudo determinar tu posición GPS o de red.';
  }
  if (err.code === 3) {
    return 'Tiempo de espera agotado al obtener tu ubicación. Inténtalo de nuevo.';
  }
  return 'No se pudo obtener la ubicación.';
}

export function useGeolocation() {
  const [state, setState] = useState<GeoState>({
    lat: null,
    lon: null,
    accuracy: null,
    loading: false,
    error: null,
  });
  const isRequestingRef = useRef(false);

  const requestLocation = useCallback(() => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setState(prev => ({
        ...prev,
        error: 'La geolocalización requiere conexión segura HTTPS.',
        loading: false,
      }));
      return;
    }

    if (!navigator.geolocation) {
      setState(prev => ({
        ...prev,
        error: 'Geolocalización no soportada en este navegador',
        loading: false,
      }));
      return;
    }

    if (isRequestingRef.current) return;
    isRequestingRef.current = true;

    setState(prev => ({ ...prev, loading: true, error: null }));

    const handleSuccess = (pos: GeolocationPosition) => {
      isRequestingRef.current = false;
      setState({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        loading: false,
        error: null,
      });
    };

    const handleFinalError = (err: GeolocationPositionError) => {
      isRequestingRef.current = false;
      setState(prev => ({
        ...prev,
        loading: false,
        error: formatGeolocationError(err),
      }));
    };

    navigator.geolocation.getCurrentPosition(
      handleSuccess,
      err => {
        // Fallback to approximate network/Wi-Fi location if high-accuracy GPS times out or is unavailable
        if (err.code === 2 || err.code === 3) {
          navigator.geolocation.getCurrentPosition(
            handleSuccess,
            handleFinalError,
            {
              enableHighAccuracy: false,
              timeout: 10000,
              maximumAge: 60000,
            }
          );
          return;
        }
        handleFinalError(err);
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 30000,
      }
    );
  }, []);

  // Automatically fetch location on startup only if permission is already granted
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let active = true;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then(status => {
        if (active && status.state === 'granted') {
          requestLocation();
        }
      })
      .catch(() => {
        // Ignore Permissions API errors on unsupported browsers (e.g. older Safari)
      });
    return () => {
      active = false;
    };
  }, [requestLocation]);

  // Sort stops by distance to user location
  const getNearbyStops = useCallback(
    (allStops: BusStop[], maxDistance = 2000, limit = 15): BusStop[] => {
      if (state.lat === null || state.lon === null) return [];

      const userLat = state.lat;
      const userLon = state.lon;

      return allStops
        .map(stop => {
          const dist = getDistanceMeters(userLat, userLon, stop.lat, stop.lon);
          return {
            ...stop,
            distanceMeters: dist,
            walkingMinutes: Math.max(1, Math.round(dist / 80)), // ~80m/min
          };
        })
        .filter(s => s.distanceMeters !== undefined && s.distanceMeters <= maxDistance)
        .sort((a, b) => (a.distanceMeters || 0) - (b.distanceMeters || 0))
        .slice(0, limit);
    },
    [state.lat, state.lon]
  );

  return {
    ...state,
    requestLocation,
    getNearbyStops,
  };
}
