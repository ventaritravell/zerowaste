export type Detection = {
  item: string;
  category: string;
  estimated_weight_kg: number;
  confidence: number;
};

export interface VisionProvider {
  /** Identify food waste in a JPEG (base64, no data: prefix). Throws VisionUnavailableError when the model can't be reached. */
  detect(jpegBase64: string, catalog: string[]): Promise<Detection[]>;
}

export class VisionUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VisionUnavailableError";
  }
}

export const CONFIDENCE_THRESHOLD = 0.7;
