// Web Worker for Oran-Drishti Anomaly Detection
// Handles CPU-intensive Isolation Forest calculations off the main thread

self.onmessage = (e: MessageEvent) => {
  const { drift, width, height } = e.data;
  const n = drift.length;

  console.log(`[Worker] Starting analysis on ${n} pixels...`);

  try {
    const numTrees = 10;
    const subSampleSize = Math.min(n, 256);
    const heightLimit = Math.ceil(Math.log2(subSampleSize));

    // --- Isolation Forest Implementation (Copied for Worker Scope) ---
    
    // Helper to build a random tree on a subsample
    const buildTree = (data: Float32Array, depth: number): any => {
        if (depth >= heightLimit || data.length <= 1) {
            return { type: 'leaf', size: data.length };
        }
        
        let min = Infinity;
        let max = -Infinity;
        for(let i=0; i<data.length; i++) {
            if(data[i] < min) min = data[i];
            if(data[i] > max) max = data[i];
        }

        if (min === max) {
            return { type: 'leaf', size: data.length };
        }

        const splitValue = min + Math.random() * (max - min);
        // Pre-allocate less often or just filter
        // Optimization: Use simple array push for construction speed in worker
        const left: number[] = [];
        const right: number[] = [];

        for(let i=0; i<data.length; i++) {
            if (data[i] < splitValue) left.push(data[i]);
            else right.push(data[i]);
        }

        return {
            type: 'node',
            splitValue,
            left: buildTree(new Float32Array(left), depth + 1),
            right: buildTree(new Float32Array(right), depth + 1)
        };
    };

    // Helper to calculate path length
    const pathLength = (val: number, node: any, depth: number): number => {
        if (node.type === 'leaf') {
            return depth + c(node.size);
        }
        if (val < node.splitValue) {
            return pathLength(val, node.left, depth + 1);
        } else {
            return pathLength(val, node.right, depth + 1);
        }
    };

    const c = (size: number): number => {
        if (size <= 1) return 0;
        return 2 * (Math.log(size - 1) + 0.5772156649) - (2 * (size - 1) / size);
    };

    // Build Forest
    const forest: any[] = [];
    for (let i = 0; i < numTrees; i++) {
        const sample = new Float32Array(subSampleSize);
        for (let j = 0; j < subSampleSize; j++) {
            sample[j] = drift[Math.floor(Math.random() * n)];
        }
        forest.push(buildTree(sample, 0));
    }

    // Score all points
    // Chunk processing to avoid blocking even the worker indefinitely (though less critical)
    const anomalies = new Uint8Array(n);
    let count = 0;
    let maxScore = -Infinity;
    let minScore = Infinity;

    const anomalyThreshold = 0.65;

    for (let i = 0; i < n; i++) {
        let avgPathLen = 0;
        for (let j = 0; j < numTrees; j++) {
            avgPathLen += pathLength(drift[i], forest[j], 0);
        }
        avgPathLen /= numTrees;
        
        const score = Math.pow(2, -avgPathLen / c(subSampleSize));
        
        if (score < minScore) minScore = score;
        if (score > maxScore) maxScore = score;

        if (score > anomalyThreshold && drift[i] < -0.05) {
            anomalies[i] = 1;
            count++;
        }
    }

    console.log(`[Worker] Analysis complete. Found ${count} anomalies.`);

    // Send back results
    // Transfer anomalies array buffer to avoid copy
    self.postMessage({ 
        success: true, 
        anomalies, 
        count, 
        stats: { maxScore, minScore, threshold: anomalyThreshold } 
    }, { transfer: [anomalies.buffer] });

  } catch (err) {
    self.postMessage({ success: false, error: String(err) });
  }
};
