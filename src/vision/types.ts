export type Detection = {
  item: string;
  category: string;
  estimated_weight_kg: number;
  confidence: number;
  /** The food had gone off before it was thrown out. */
  spoiled?: boolean;
};

/** A food item and where it is: box is [ymin, xmin, ymax, xmax] on a 0–1000 grid. */
/** kg: the AI's rough weight of what is in the box (pieces × one piece), or null when it gave none. */
export type Located = { item: string; box: [number, number, number, number]; confidence: number; kg?: number | null };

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

/** A WhatsApp chat export (text), or a photo / PDF of a Metro ticket or distributor invoice. */
export type OrderSource = { text: string } | { file: { mimeType: string; data: string } };

/** One ordered item read from past orders. quantity is in unit: "kg", or "L" for liquids. */
export type ReadOrderLine = {
  date: string;
  item: string;
  quantity: number;
  unit: "kg" | "L";
  price_per_unit: number | null;
  category: string;
};

export interface OrderReader {
  /** Reads past orders into lines. Throws VisionUnavailableError when the model can't be reached. */
  readOrders(source: OrderSource, catalog: string[], today: Date): Promise<ReadOrderLine[]>;
}
