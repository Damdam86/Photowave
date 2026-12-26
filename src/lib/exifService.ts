import * as exifr from "exifr";

// Service pour l'extraction et le traitement des métadonnées EXIF
export class ExifService {
  // Extraire toutes les métadonnées EXIF disponibles
  static async extractAllMetadata(file: File): Promise<any> {
    try {
      const metadata = await exifr.parse(file, {
        // Métadonnées de base
        pick: [
          'Make', 'Model', 'Software', 'DateTime', 'DateTimeOriginal',
          'DateTimeDigitized', 'SubSecTime', 'SubSecTimeOriginal',
          'SubSecTimeDigitized', 'GPSLatitude', 'GPSLongitude',
          'GPSLatitudeRef', 'GPSLongitudeRef', 'GPSAltitude',
          'GPSAltitudeRef', 'GPSTimeStamp', 'GPSDateStamp',
          'GPSProcessingMethod', 'GPSAreaInformation',
          // Métadonnées techniques
          'ImageWidth', 'ImageHeight', 'BitsPerSample',
          'Compression', 'PhotometricInterpretation', 'Orientation',
          'SamplesPerPixel', 'PlanarConfiguration', 'YCbCrSubSampling',
          'YCbCrPositioning', 'XResolution', 'YResolution', 'ResolutionUnit',
          'JPEGInterchangeFormat', 'JPEGInterchangeFormatLength',
          // Métadonnées de capture
          'ExposureTime', 'FNumber', 'ExposureProgram', 'ISOSpeedRatings',
          'ExifVersion', 'DateTimeOriginal', 'DateTimeDigitized',
          'ComponentsConfiguration', 'CompressedBitsPerPixel',
          'ShutterSpeedValue', 'ApertureValue', 'BrightnessValue',
          'ExposureBiasValue', 'MaxApertureValue', 'SubjectDistance',
          'MeteringMode', 'LightSource', 'Flash', 'FocalLength',
          'SubjectArea', 'MakerNote', 'UserComment', 'SubSecTime',
          'SubSecTimeOriginal', 'SubSecTimeDigitized', 'FlashpixVersion',
          'ColorSpace', 'PixelXDimension', 'PixelYDimension',
          'RelatedSoundFile', 'InteroperabilityIFDPointer',
          'SensingMethod', 'SceneType', 'CFAPattern', 'CustomRendered',
          'ExposureMode', 'WhiteBalance', 'DigitalZoomRatio',
          'FocalLengthIn35mmFilm', 'SceneCaptureType', 'GainControl',
          'Contrast', 'Saturation', 'Sharpness', 'DeviceSettingDescription',
          'SubjectDistanceRange', 'ImageUniqueID', 'LensSpecification',
          'LensMake', 'LensModel', 'LensSerialNumber'
        ],
        // Activer tous les groupes de métadonnées
        gps: true,
        interop: true,
        translateKeys: true,
        translateValues: true,
        reviveValues: true
      });

      return metadata;
    } catch (error) {
      console.warn('EXIF extraction failed:', error);
      return null;
    }
  }

  // Extraire la date de prise de vue avec gestion des fuseaux horaires
  static extractDateTaken(exifData: any): number | undefined {
    if (!exifData) return undefined;

    // Priorité des champs de date
    const dateFields = [
      'DateTimeOriginal',
      'DateTime',
      'DateTimeDigitized',
      'CreateDate',
      'ModifyDate'
    ];

    for (const field of dateFields) {
      const dateValue = exifData[field];
      if (dateValue) {
        try {
          let timestamp: number;

          if (dateValue instanceof Date) {
            timestamp = dateValue.getTime();
          } else if (typeof dateValue === 'string') {
            // Gérer les formats de date EXIF courants
            const dateStr = dateValue.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
            timestamp = Date.parse(dateStr);

            // Si la date est invalide, essayer d'autres formats
            if (isNaN(timestamp)) {
              const alternativeDate = new Date(dateValue);
              if (!isNaN(alternativeDate.getTime())) {
                timestamp = alternativeDate.getTime();
              } else {
                continue;
              }
            }
          } else if (typeof dateValue === 'number') {
            timestamp = dateValue;
          } else {
            continue;
          }

          // Validation basique
          const date = new Date(timestamp);
          const now = new Date();
          const minDate = new Date('1900-01-01');

          if (date >= minDate && date <= now) {
            return timestamp;
          }
        } catch (error) {
          console.warn(`Failed to parse date from ${field}:`, dateValue, error);
          continue;
        }
      }
    }

    return undefined;
  }

  // Extraire les coordonnées GPS
  static extractGPSCoordinates(exifData: any): { latitude: number; longitude: number } | undefined {
    if (!exifData || !exifData.GPSLatitude || !exifData.GPSLongitude) {
      return undefined;
    }

    try {
      const lat = this.convertGPSCoordinate(exifData.GPSLatitude, exifData.GPSLatitudeRef);
      const lng = this.convertGPSCoordinate(exifData.GPSLongitude, exifData.GPSLongitudeRef);

      if (lat !== null && lng !== null) {
        return { latitude: lat, longitude: lng };
      }
    } catch (error) {
      console.warn('GPS coordinate extraction failed:', error);
    }

    return undefined;
  }

  // Convertir les coordonnées GPS EXIF en degrés décimaux
  private static convertGPSCoordinate(coordinate: any, ref: string): number | null {
    if (!coordinate || !ref) return null;

    try {
      let degrees = 0;
      let minutes = 0;
      let seconds = 0;

      // Gérer différents formats de coordonnées
      if (Array.isArray(coordinate)) {
        degrees = coordinate[0] || 0;
        minutes = coordinate[1] || 0;
        seconds = coordinate[2] || 0;
      } else if (typeof coordinate === 'number') {
        degrees = coordinate;
      } else {
        return null;
      }

      const decimal = degrees + (minutes / 60) + (seconds / 3600);

      // Appliquer la direction (Nord/Sud, Est/Ouest)
      if (ref === 'S' || ref === 'W') {
        return -decimal;
      }

      return decimal;
    } catch (error) {
      console.warn('GPS coordinate conversion failed:', error);
      return null;
    }
  }

  // Extraire les informations de localisation (reverse geocoding simulé)
  static async extractLocationFromGPS(coordinates: { latitude: number; longitude: number }): Promise<string | undefined> {
    // Note: Pour un vrai reverse geocoding, il faudrait une API externe
    // Ici on retourne juste les coordonnées formatées
    if (!coordinates) return undefined;

    try {
      const { latitude, longitude } = coordinates;
      return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
    } catch (error) {
      console.warn('Location extraction from GPS failed:', error);
      return undefined;
    }
  }

  // Extraire les informations techniques de l'appareil
  static extractCameraInfo(exifData: any): {
    make?: string;
    model?: string;
    lens?: string;
    software?: string;
  } {
    if (!exifData) return {};

    return {
      make: exifData.Make,
      model: exifData.Model,
      lens: exifData.LensModel || exifData.Lens,
      software: exifData.Software
    };
  }

  // Extraire les paramètres de prise de vue
  static extractShootingInfo(exifData: any): {
    iso?: number;
    aperture?: number;
    shutterSpeed?: string;
    focalLength?: number;
    exposureCompensation?: number;
  } {
    if (!exifData) return {};

    return {
      iso: exifData.ISOSpeedRatings || exifData.ISO,
      aperture: exifData.FNumber || exifData.ApertureValue,
      shutterSpeed: exifData.ExposureTime ? `1/${Math.round(1 / exifData.ExposureTime)}` : exifData.ShutterSpeedValue,
      focalLength: exifData.FocalLength,
      exposureCompensation: exifData.ExposureBiasValue
    };
  }

  // Générer des mots-clés automatiques basés sur les EXIF
  static generateAutoKeywords(exifData: any): string[] {
    const keywords: string[] = [];

    if (!exifData) return keywords;

    // Marque et modèle de l'appareil
    if (exifData.Make) keywords.push(exifData.Make);
    if (exifData.Model) keywords.push(exifData.Model);

    // Logiciel utilisé
    if (exifData.Software) keywords.push(exifData.Software);

    // Type d'objectif
    if (exifData.FocalLength) {
      const focalLength = Math.round(exifData.FocalLength);
      if (focalLength < 35) keywords.push('wide-angle');
      else if (focalLength < 85) keywords.push('standard');
      else if (focalLength < 135) keywords.push('telephoto');
      else keywords.push('super-telephoto');
    }

    // Conditions de prise de vue
    if (exifData.ExposureTime) {
      const exposureTime = exifData.ExposureTime;
      if (exposureTime >= 1) keywords.push('long-exposure');
      else if (exposureTime <= 1/1000) keywords.push('fast-shutter');
    }

    // Ouverture
    if (exifData.FNumber) {
      const aperture = exifData.FNumber;
      if (aperture <= 2.8) keywords.push('wide-aperture');
      else if (aperture >= 8) keywords.push('narrow-aperture');
    }

    // ISO
    if (exifData.ISOSpeedRatings) {
      const iso = exifData.ISOSpeedRatings;
      if (iso >= 1600) keywords.push('high-iso');
      else if (iso <= 100) keywords.push('low-iso');
    }

    return [...new Set(keywords)]; // Éliminer les doublons
  }

  // Validation des métadonnées extraites
  static validateMetadata(metadata: any): boolean {
    if (!metadata) return false;

    // Vérifications de base
    const hasValidDate = metadata.dateTaken && !isNaN(new Date(metadata.dateTaken).getTime());
    const hasValidGPS = metadata.gpsCoordinates &&
      typeof metadata.gpsCoordinates.latitude === 'number' &&
      typeof metadata.gpsCoordinates.longitude === 'number';

    return hasValidDate || hasValidGPS || metadata.camera || metadata.shootingInfo;
  }
}
