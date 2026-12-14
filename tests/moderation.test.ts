import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  evaluateModerationCategories,
  isModerationConfigured,
  normalizeImageForModeration,
  screenImage,
} from "../lib/moderation";

function solidImage(width: number, height: number) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 180, g: 120, b: 60 },
    },
  });
}

const MODERATION_ENV_KEYS = [
  "OPENAI_MODERATION_ENABLED",
  "OPENAI_API_KEY",
  "OPENAI_MODERATION_MODEL",
  "OPENAI_API_BASE_URL",
  "OPENAI_MODERATION_FAIL_OPEN",
] as const;

type ModerationEnvKey = (typeof MODERATION_ENV_KEYS)[number];

async function withEnv(
  values: Partial<Record<ModerationEnvKey, string | undefined>>,
  fn: () => void | Promise<void>,
) {
  const saved = {} as Record<ModerationEnvKey, string | undefined>;
  for (const key of MODERATION_ENV_KEYS) saved[key] = process.env[key];

  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  try {
    await fn();
  } finally {
    for (const key of MODERATION_ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test("sexual moderation categories are blocked", () => {
  const matched = evaluateModerationCategories(
    { sexual: true, harassment: false, violence: false },
    { sexual: 0.95, harassment: 0.1, violence: 0.05 },
  );
  assert.equal(matched.length, 1);
  assert.equal(matched[0].category, "sexual");
  assert.equal(matched[0].score, 0.95);
});

test("sexual/minors content is blocked", () => {
  const matched = evaluateModerationCategories(
    { "sexual/minors": true },
    { "sexual/minors": 0.88 },
  );
  assert.equal(matched.length, 1);
  assert.equal(matched[0].category, "sexual/minors");
});

test("non-sexual moderation categories are allowed", () => {
  const matched = evaluateModerationCategories(
    { harassment: true, violence: true, hate: false },
    { harassment: 0.8, violence: 0.7 },
  );
  assert.equal(matched.length, 0);
});

test("borderline sexual score is blocked even when the category boolean is false", () => {
  const matched = evaluateModerationCategories(
    { sexual: false, "sexual/minors": false },
    { sexual: 0.286, "sexual/minors": 0 },
    0.2,
  );
  assert.equal(matched.length, 1);
  assert.equal(matched[0].category, "sexual");
});

test("sexual score below the threshold is allowed", () => {
  const matched = evaluateModerationCategories(
    { sexual: false },
    { sexual: 0.05 },
    0.2,
  );
  assert.equal(matched.length, 0);
});

test("isModerationConfigured reflects environment configuration", async () => {
  await withEnv(
    {
      OPENAI_MODERATION_ENABLED: "false",
      OPENAI_API_KEY: "test-key",
    },
    () => {
      assert.equal(isModerationConfigured(), false);
    },
  );

  await withEnv(
    { OPENAI_MODERATION_ENABLED: "true", OPENAI_API_KEY: undefined },
    () => {
      assert.equal(isModerationConfigured(), false);
    },
  );

  await withEnv(
    { OPENAI_MODERATION_ENABLED: "true", OPENAI_API_KEY: "test-key" },
    () => {
      assert.equal(isModerationConfigured(), true);
    },
  );
});

test("screening is skipped without calling OpenAI when disabled", async () => {
  await withEnv({ OPENAI_MODERATION_ENABLED: "false" }, async () => {
    const input = await solidImage(100, 100).jpeg().toBuffer();
    const result = await screenImage(input);

    assert.equal(result.allowed, true);
    assert.equal(result.skipped, true);
  });
});

test("WebP is normalized to a bounded JPEG for moderation", async () => {
  const webp = await solidImage(300, 500).webp().toBuffer();
  const jpeg = await normalizeImageForModeration(webp);

  assert.equal(jpeg[0], 0xff);
  assert.equal(jpeg[1], 0xd8);

  const meta = await sharp(jpeg).metadata();
  assert.equal(meta.format, "jpeg");
  assert.ok((meta.width || 0) <= 2048);
  assert.ok((meta.height || 0) <= 2048);
});

test("images below the minimum dimension are rejected", async () => {
  const tiny = await solidImage(40, 40).png().toBuffer();
  await assert.rejects(() => normalizeImageForModeration(tiny));
});

test("flagged images are rejected when OpenAI marks them sexual", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        results: [
          {
            categories: { sexual: true, "sexual/minors": false },
            category_scores: { sexual: 0.92, "sexual/minors": 0.01 },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;

  try {
    await withEnv(
      { OPENAI_MODERATION_ENABLED: "true", OPENAI_API_KEY: "test-key" },
      async () => {
        const input = await solidImage(100, 100).jpeg().toBuffer();
        const result = await screenImage(input);

        assert.equal(result.allowed, false);
        assert.equal(result.reason, "flagged");
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("clean images are allowed after a successful OpenAI call", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        results: [
          {
            categories: { sexual: false, "sexual/minors": false },
            category_scores: { sexual: 0.01, "sexual/minors": 0.0 },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;

  try {
    await withEnv(
      { OPENAI_MODERATION_ENABLED: "true", OPENAI_API_KEY: "test-key" },
      async () => {
        const input = await solidImage(100, 100).jpeg().toBuffer();
        const result = await screenImage(input);

        assert.equal(result.allowed, true);
        assert.equal(result.skipped, false);
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstream failures block uploads by default (fail closed)", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response("upstream error", { status: 500 })) as typeof fetch;

  try {
    await withEnv(
      {
        OPENAI_MODERATION_ENABLED: "true",
        OPENAI_API_KEY: "test-key",
        OPENAI_MODERATION_FAIL_OPEN: "false",
      },
      async () => {
        const input = await solidImage(100, 100).jpeg().toBuffer();
        const result = await screenImage(input);

        assert.equal(result.allowed, false);
        assert.equal(result.reason, "error");
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
