import { fromBlob } from 'geotiff';

const DEFAULT_MAX_PIXELS = 1024 * 1024; // 1MP resampled target
const DEFAULT_MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1GB limit

export interface RasterData {
  width: number;
  height: number;
  data: Float32Array | Uint16Array | Uint8Array;
  min: number;
  max: number;
}

export interface GeoTiffLoadOptions {
  maxPixels?: number;
  maxUploadBytes?: number;
}

const getTargetDimensions = (width: number, height: number, maxPixels: number) => {
  const totalPixels = width * height;
  if (totalPixels <= maxPixels) {
    return { width, height };
  }

  const scale = Math.sqrt(maxPixels / totalPixels);
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
};

export const loadGeoTiff = async (file: File, options: GeoTiffLoadOptions = {}): Promise<RasterData> => {
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  const maxUploadBytes = options.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;

  if (file.size > maxUploadBytes) {
    throw new Error(`GeoTIFF is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Max supported size is ${(maxUploadBytes / (1024 * 1024)).toFixed(0)} MB.`);
  }

  // Use fromBlob instead of loading strict ArrayBuffer to save memory.
  // This allows the parser to read chunks as needed and avoids 2x memory overhead.
  
  const tiff = await fromBlob(file);
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  
  // Aggressively downsample if unrelated huge dimensions
  const target = getTargetDimensions(width, height, maxPixels);
  
  console.log(`Loading GeoTIFF: Original ${width}x${height}, Resampling to ${target.width}x${target.height}`);

  const rasters = await image.readRasters({
    width: target.width,
    height: target.height,
    interleave: false, // DO NOT interleave, we want separate bands
    // samples: [0], // Auto-detect or default to first
  });
  
  // Normalize band selection:
  // rasters might be [band1, band2, ...] or just a TypedArray if single band.
  // geotiff.js readRasters behavior varies by 'interleave' and structure.
  
  let data: Float32Array | Uint16Array | Uint8Array;
  
  if (Array.isArray(rasters)) {
     // Multi-band, take first
     data = rasters[0] as any;
  } else {
     // Single band
     data = rasters as any;
  }

  // Ensure data is Float32 for subsequent math
  if (!(data instanceof Float32Array)) {
    data = Float32Array.from(data);
  }
  
  let min = Infinity;
  let max = -Infinity;
  
  // Calculate min/max for normalization
  for (let i = 0; i < data.length; i++) {
    const val = data[i];
    if (val < min) min = val;
    if (val > max) max = val;
  }

  return { width: target.width, height: target.height, data, min, max };
};

export const calculateDrift = (past: RasterData, present: RasterData): Float32Array => {
  if (past.width !== present.width || past.height !== present.height) {
    throw new Error("Image dimensions do not match");
  }

  const length = past.data.length;
  const drift = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    drift[i] = Number(present.data[i]) - Number(past.data[i]);
  }

  return drift;
};


export const detectAnomalies = async (drift: Float32Array): Promise<{ anomalies: Uint8Array, count: number, stats: any }> => {
  return new Promise((resolve, reject) => {
    // Determine path based on Vite's import.meta.url
    // In dev, this works. In prod, Vite puts the worker in assets.
    const worker = new Worker(new URL('../workers/anomalyWorker.ts', import.meta.url), { type: 'module' });

    worker.onmessage = (e) => {
      const { success, error, anomalies, count, stats } = e.data;
      worker.terminate();
      
      if (success) {
        resolve({ anomalies, count, stats });
      } else {
        console.error("Worker Error:", error);
        // Fallback to sync if worker fails? 
        // For now, reject to surface error.
        reject(error);
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(err);
    };

    // Send data
    // We CAN transfer the drift buffer if we don't need it on the main thread anymore, 
    // but React ref might hold it. Safest to copy for now (browser handles structured clone).
    // If memory is tight, transfer: [drift.buffer] but drift acts as a view, so check buffer usage.
    worker.postMessage({ drift: drift }, [drift.buffer]); 
  });
};

/* 
// Old Sync Implementation (kept for reference or fallback if needed)
export const detectAnomaliesSync = (drift: Float32Array): { anomalies: Uint8Array, count: number, stats: any } => {
  // ... (previous code)
};
*/


export const calculateSunPosition = (lat: number, lon: number, date: Date): number => {
  // Simplified solar altitude calculation for the web prototype
  // In the Python version, we use 'pysolar' for high precision.
  // Here we use a simplified approximation for the Aravalli latitude (approx 24.5N)
  
  // Day of year
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  const oneDay = 1000 * 60 * 60 * 24;
  const day = Math.floor(diff / oneDay);
  
  // Approximate declination
  const declination = 23.45 * Math.sin((2 * Math.PI / 365) * (day - 81));
  
  // Hour angle (assuming noon for max shadow contrast in demo)
  const hourAngle = 0; 
  
  // Latitude in radians
  const latRad = lat * (Math.PI / 180);
  const decRad = declination * (Math.PI / 180);
  
  // Elevation formula
  const elevation = Math.asin(Math.sin(latRad) * Math.sin(decRad) + 
                              Math.cos(latRad) * Math.cos(decRad) * Math.cos(hourAngle));
                              
  return elevation * (180 / Math.PI);
};

export const validateShadowDepth = (sunAltitude: number, anomalyScore: number): boolean => {
  // Prong 3: Surya-Sakshi Logic
  // If sun is high (>30 deg) and we still see deep dark anomalies (high score),
  // it implies volumetric depth (mining pit) rather than just surface discoloration.
  return sunAltitude > 30 && anomalyScore > 0.5;
};

export const renderToCanvas = (raster: RasterData, canvas: HTMLCanvasElement, overlay?: Uint8Array) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { width, height, data, min, max } = raster;
  canvas.width = width;
  canvas.height = height;

  // Use nearest neighbor for crisp pixels on small images (like 50x50)
  ctx.imageSmoothingEnabled = false;

  const imageData = ctx.createImageData(width, height);
  const range = max - min || 1;

  for (let i = 0; i < data.length; i++) {
    const val = data[i];
    const normalized = (val - min) / range;
    const pixelIdx = i * 4;

    // Render grayscale base
    const gray = Math.floor(normalized * 255);
    
    if (overlay && overlay[i] === 1) {
      // Red overlay for anomalies
      imageData.data[pixelIdx] = 255;     // R
      imageData.data[pixelIdx + 1] = 0;   // G
      imageData.data[pixelIdx + 2] = 0;   // B
      imageData.data[pixelIdx + 3] = 255; // A
    } else {
      // Green scale for vegetation (NIR)
      // Darker green for higher values
      imageData.data[pixelIdx] = 0;       // R
      imageData.data[pixelIdx + 1] = gray;// G
      imageData.data[pixelIdx + 2] = 0;   // B
      imageData.data[pixelIdx + 3] = 255; // A
    }
  }

  ctx.putImageData(imageData, 0, 0);
};

