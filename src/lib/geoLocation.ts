// GPS coordinate extraction and reverse geocoding utilities

interface GPSCoordinates {
  latitude: number;
  longitude: number;
}

export interface LocationInfo {
  coordinates: GPSCoordinates;
  address: string;
  city?: string;
  country?: string;
}

/**
 * Extract GPS coordinates from EXIF data
 */
export function extractGPSFromExif(exif: any): GPSCoordinates | null {
  if (!exif) return null;

  const lat = exif.GPSLatitude || exif.latitude;
  const lon = exif.GPSLongitude || exif.longitude;
  const latRef = exif.GPSLatitudeRef;
  const lonRef = exif.GPSLongitudeRef;

  if (typeof lat === 'number' && typeof lon === 'number') {
    return {
      latitude: latRef === 'S' ? -lat : lat,
      longitude: lonRef === 'W' ? -lon : lon
    };
  }

  return null;
}

/**
 * Convert GPS coordinates to human-readable location using OpenStreetMap Nominatim
 */
export async function reverseGeocode(coordinates: GPSCoordinates): Promise<string | null> {
  try {
    const { latitude, longitude } = coordinates;
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=14&addressdetails=1`,
      {
        headers: {
          'User-Agent': 'PhotoBridge/1.0'
        }
      }
    );

    if (!response.ok) return null;

    const data = await response.json();
    if (!data.address) return null;

    const { address } = data;
    const parts = [];
    
    if (address.city || address.town || address.village) {
      parts.push(address.city || address.town || address.village);
    }
    if (address.state) {
      parts.push(address.state);
    }
    if (address.country) {
      parts.push(address.country);
    }

    return parts.length > 0 ? parts.join(', ') : data.display_name;
  } catch (error) {
    console.warn('Reverse geocoding failed:', error);
    return null;
  }
}

export interface GeoSuggestion {
  label: string;
  lat: number;
  lon: number;
}

export async function forwardGeocode(query: string): Promise<GeoSuggestion[]> {
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&addressdetails=1&limit=5`,
      { headers: { 'User-Agent': 'PhotoBridge/1.0' } }
    );
    if (!response.ok) return [];
    const data = await response.json();
    return data.map((item: any) => {
      const addr = item.address || {};
      const parts: string[] = [];
      if (addr.city || addr.town || addr.village || addr.municipality) {
        parts.push(addr.city || addr.town || addr.village || addr.municipality);
      }
      if (addr.county || addr.state_district || addr.state) {
        parts.push(addr.county || addr.state_district || addr.state);
      }
      if (addr.country) parts.push(addr.country);
      return {
        label: parts.length > 0 ? parts.join(', ') : item.display_name,
        lat: parseFloat(item.lat),
        lon: parseFloat(item.lon),
      };
    });
  } catch {
    return [];
  }
}

/**
 * Extract location from EXIF and convert to readable format
 */
export async function extractLocationFromExif(exif: any): Promise<string | null> {
  const coordinates = extractGPSFromExif(exif);
  if (!coordinates) return null;

  return await reverseGeocode(coordinates);
}