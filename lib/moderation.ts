import sharp from "sharp";

const MIN_IMAGE_DIMENSION = 80;
const MAX_NORMALIZED_DIMENSION = 2048;
// Base64 inflates payloads by ~33%; keep well under OpenAI's request limits.
const MAX_MODERATION_BYTES = 4 * 1024 * 1024;
const JPEG_QUALITY_STEPS = [85, 75, 65, 55, 45];

// OpenAI moderation categories that indicate nudity or explicit sexual content.
// `sexual/minors` is blocked separately because it is its own top-level category.
const BLOCKED_CATEGORIES = ["sexual", "sexual/minors"] as const;

// OpenAI's built-in `flagged` threshold is ~0.5, which lets a lot of nudity
// through. We block on the raw score so borderline images are still rejected.
const DEFAULT_SEXUAL_THRESHOLD = 0.2;

export type ModerationLabel = {
  category: string;
  score: number;
};

export type ModerationResult =
  | { allowed: true; skipped: boolean; labels: ModerationLabel[] }
  | {
      allowed: false;
      reason: "flagged" | "error";
      message: string;
      labels: ModerationLabel[];
    };

export function isModerationConfigured(): boolean {
  return Boolean(
    process.env.OPENAI_MODERATION_ENABLED?.toLowerCase() === "true" &&
      process.env.OPENAI_API_KEY,
  );
}

function isFailOpen(): boolean {
  return process.env.OPENAI_MODERATION_FAIL_OPEN?.toLowerCase() === "true";
}

function getModerationModel(): string {
  return process.env.OPENAI_MODERATION_MODEL?.trim() || "omni-moderation-latest";
}

function getModerationEndpoint(): string {
  const base = (
    process.env.OPENAI_API_BASE_URL?.trim() || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  return `${base}/moderations`;
}

export function getSexualThreshold(): number {
  const value = Number(process.env.OPENAI_MODERATION_SEXUAL_THRESHOLD);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    return DEFAULT_SEXUAL_THRESHOLD;
  }
  return value;
}

export function evaluateModerationCategories(
  categories: Record<string, boolean>,
  scores: Record<string, number> = {},
  threshold: number = getSexualThreshold(),
): ModerationLabel[] {
  const labels: ModerationLabel[] = [];
  for (const category of BLOCKED_CATEGORIES) {
    const score = scores[category] ?? 0;
    if (categories[category] || score >= threshold) {
      labels.push({ category, score });
    }
  }
  return labels;
}

/**
 * OpenAI accepts common image formats up to 20 MB. Oversized uploads and
 * formats like WebP/AVIF are normalized to a bounded JPEG before screening.
 */
export async function normalizeImageForModeration(
  input: Buffer,
): Promise<Buffer> {
  const metadata = await sharp(input, { failOn: "none" }).metadata();
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width < MIN_IMAGE_DIMENSION ||
    metadata.height < MIN_IMAGE_DIMENSION
  ) {
    throw new Error(
      `Image must be at least ${MIN_IMAGE_DIMENSION}x${MIN_IMAGE_DIMENSION} pixels.`,
    );
  }

  const base = sharp(input, { failOn: "none" })
    .rotate()
    .resize({
      width: MAX_NORMALIZED_DIMENSION,
      height: MAX_NORMALIZED_DIMENSION,
      fit: "inside",
      withoutEnlargement: true,
    });

  let encoded = await base
    .clone()
    .jpeg({ quality: JPEG_QUALITY_STEPS[0] })
    .toBuffer();

  for (const quality of JPEG_QUALITY_STEPS.slice(1)) {
    if (encoded.length <= MAX_MODERATION_BYTES) break;
    encoded = await base
      .clone()
      .jpeg({ quality })
      .toBuffer();
  }

  if (encoded.length > MAX_MODERATION_BYTES) {
    throw new Error("Image is too large to screen.");
  }

  return encoded;
}

export async function screenImage(input: Buffer): Promise<ModerationResult> {
  if (!isModerationConfigured()) {
    return { allowed: true, skipped: true, labels: [] };
  }

  let normalized: Buffer;
  try {
    normalized = await normalizeImageForModeration(input);
  } catch (err) {
    if (isFailOpen()) {
      return { allowed: true, skipped: true, labels: [] };
    }
    return {
      allowed: false,
      reason: "error",
      message:
        err instanceof Error
          ? err.message
          : "Image could not be prepared for screening.",
      labels: [],
    };
  }

  try {
    const dataUrl = `data:image/jpeg;base64,${normalized.toString("base64")}`;
    const response = await fetch(getModerationEndpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: getModerationModel(),
        input: [{ type: "image_url", image_url: { url: dataUrl } }],
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `OpenAI moderation request failed (${response.status}): ${detail.slice(0, 200)}`,
      );
    }

    const payload = (await response.json()) as {
      results?: Array<{
        categories?: Record<string, boolean>;
        category_scores?: Record<string, number>;
      }>;
    };

    const result = payload.results?.[0] ?? {};
    const labels = evaluateModerationCategories(
      result.categories ?? {},
      result.category_scores ?? {},
    );

    if (labels.length > 0) {
      console.warn(
        "[moderation] blocked image:",
        labels.map((l) => `${l.category}=${l.score.toFixed(4)}`).join(", "),
      );
      return {
        allowed: false,
        reason: "flagged",
        message:
          "This image was blocked because it appears to contain nudity or explicit content.",
        labels,
      };
    }

    if (process.env.OPENAI_MODERATION_DEBUG?.toLowerCase() === "true") {
      console.info(
        "[moderation] image allowed: sexual=%s sexual/minors=%s",
        (result.category_scores?.sexual ?? 0).toFixed(5),
        (result.category_scores?.["sexual/minors"] ?? 0).toFixed(5),
      );
    }

    return { allowed: true, skipped: false, labels: [] };
  } catch (err) {
    const detail =
      err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error("[moderation] OpenAI moderation failed:", detail);
    if (isFailOpen()) {
      return { allowed: true, skipped: true, labels: [] };
    }
    return {
      allowed: false,
      reason: "error",
      message:
        "Image screening is temporarily unavailable. Please try again shortly.",
      labels: [],
    };
  }
}
