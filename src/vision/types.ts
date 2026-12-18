export type Detection = {
  item: string;
  category: string;
  estimated_weight_kg: number;
  confidence: number;
};

/** A food item and where it is: box is [ymin, xmin, ymax, xmax] on a 0–1000 grid. */
export type Located = { item: string; box: [number, number, number, number]; confidence: number };

export interface VisionProvider {
  /** Identify food waste in a JPEG (base64, no data: prefix). Throws VisionUnavailableError when the model can't be reached. */
  detect(jpegBase64: string, catalog: string[]): Promise<Detection[]>;
  /** Name and place each food in a frame, for the live on-screen tags. Nothing is logged. */
  locate?(jpegBase64: string, catalog: string[]): Promise<Located[]>;
}

export class VisionUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VisionUnavailableError";
  }
}

export const CONFIDENCE_THRESHOLD = 0.7;
