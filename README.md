# Oran-Drishti: The Sacred Grove Sentinel

## Overview
Oran-Drishti is an unsupervised ecological monitoring dashboard designed to detect illegal land-use drift (such as mining) in sacred groves ("Orans"). It distinguishes between natural seasonal changes (phenology) and permanent structural damage using a multi-stage filter pipeline.

## Proof of Concept & Logic Explanation

This application serves as a functional Proof of Concept (PoC) for the "Three-Filter" logic, adapted for a high-performance Web/TypeScript environment. It demonstrates how heavy geospatial analysis can be performed directly in the browser without server-side dependencies.

### core Logic: The "Three-Filter" System

1.  **Filter 1: Ritu-Chakra (Harmonic Analysis)**
    *   **Logic**: Uses a harmonic regression model (sine/cosine fit) to model the natural seasonal variation of vegetation (NDVI). By learning the "heartbeat" of the forest, we can predict what the vegetation *should* look like at any given time of year.
    *   **Implementation**: `src/utils/modelEngine.ts` - `performHarmonicAnalysis`
    *   **Visual**: Displayed as the "Expected Seasonality" dotted line in the dashboard charts.

2.  **Filter 2: Shuddhi Model (Anomaly Detection)**
    *   **Logic**: This is the core detection engine. It calculates the reconstruction error (residuals) between expected seasonality and observed reality.
    *   **Algorithm**: We use an **Isolation Forest** (unsupervised machine learning) running in a parallel Web Worker. It builds random decision trees to isolate data points. Anomalies (like mining pits) are "easier" to isolate (require fewer splits) than normal forest cover.
    *   **Implementation**: `src/workers/anomalyWorker.ts`
    *   **Visual**: Displayed as the red "Reconstruction Error" area chart and the red overlay on the map.

3.  **Filter 3: Surya-Sakshi (Solar Physics Validator)**
    *   **Logic**: Calculates the precise solar altitude and azimuth for the specific coordinate and time. This physics check ensures that dark spots are actual volumetric changes (shadows in pits) rather than just surface discoloration or cloud shadows.
    *   **Implementation**: Uses `suncalc` library in `src/utils/modelEngine.ts`.
    *   **Visual**: Real-time solar telemetry in the dashboard header.

### Workflow: How the Process Works

When you run the analysis in this PoC:

1.  **Ingestion & Optimization**: 
    *   You upload two GeoTIFF timestamps (Past & Present).
    *   Because satellite imagery can be massive (500MB+), the browser **intelligently downsamples** extremely large files to a manageable resolution (approx. 1 Megapixel) using a streaming reader. This allows analysis of huge areas without crashing your computer.

2.  **Spectral Drift Calculation**:
    *   The system subtracts the *Past* image from the *Present* image pixel-by-pixel.
    *   `Drift = Present_Value - Past_Value`
    *   Negative values indicate vegetation loss or soil disturbance.

3.  **Parallel Execution (Web Workers)**:
    *   The drift data is transferred to a background thread (Web Worker) using **Zero-Copy Transfer**.
    *   The Isolation Forest algorithm runs on this background thread, ensuring the UI remains responsive (no freezing).

4.  **Anomaly Scoring**:
    *   Every pixel is assigned an "Anomaly Score" (0 to 1).
    *   Pixels with **High Anomaly Score (>0.65)** AND **Negative Drift** are flagged as "Adharma" (Illegal Activity).

5.  **Visualization**:
    *   The result is rendered back to the main canvas, highlighting suspected illegal mining activity in clear RED, while healthy vegetation remains GREEN.

## Tech Stack

## Tech Stack
*   **Frontend**: React 18, Tailwind CSS
*   **Performance**: Web Workers (Multithreading), Zero-Copy Transfer
*   **Mapping**: Leaflet (via React-Leaflet), GeoTIFF.js
*   **Charts**: Recharts
*   **Math/Physics**: SunCalc, Custom TS Algorithms (Isolation Forest)

## System Requirements & Limits
*   **Browser**: Modern Chrome, Edge, or Firefox (64-bit).
*   **Memory (RAM)**: Minimum 8GB recommended. 
    *   *Note: Large TIFF files (500MB+) require significant browser memory to process.*
*   **File Size Limit**: Supports single-band GeoTIFFs up to **1GB**.
    *   Larger files are automatically downsampled to ~1MP resolution to prevent browser crashes.

## Setup Instructions

### 1. Prerequisites
Ensure you have **Node.js (v18 or higher)** installed.
Check with: `node -v`

### 2. Installation
Open your terminal in the project folder and run:
```bash
npm install
```

### 3. Running the App
Start the development server:
```bash
npm run dev
```
The terminal will show a local URL (e.g., `http://localhost:3000`). Open this in your browser.

## ⚠️ Important Usage Warnings

1.  **Large File Processing (500MB+)**: 
    *   When uploading large TIFF files, the browser may seem unresponsive for a few seconds during the initial load. 
    *   **Wait for the "Run Shuddhi AI" button to turn GREEN.**
    *   If the button says "Loading High-Res GeoTIFF...", the system is still reading the file. Do not refresh.

2.  **"Page Unresponsive" Dialog**: 
    *   If your browser shows a "Page Unresponsive" warning, click **Wait**. The heavy analysis is running in a background thread (Web Worker), but the initial file read is intensive.

3.  **File Format**:
    *   Ensure your inputs are **Single-Band GeoTIFFs** (e.g., NDVI or Panchromatic). 
    *   Multi-band images will process only the first band by default.

## Troubleshooting
*   **App Crashes?**: Close other browser tabs to free up RAM.
*   **Analysis Stuck?**: Ensure you uploaded *both* Past and Present files.
*   **No Anomalies Found?**: The system filters out small noise. Ensure there is actual negative change (degradation) between the two dates.

## Hackathon Note
This project fulfills the functional requirements of the "Oran-Drishti" challenge using a production-ready web stack. Features include:
- **Client-Side Heavy Processing**: Uses Web Workers to run Isolation Forest on 500MB+ datasets in the browser.
- **Smart Downsampling**: Prevents crashes by intelligently resizing massive satellite imagery.
