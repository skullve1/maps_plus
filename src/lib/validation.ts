import { z } from "zod";

export const maxAlbumItems = 40;

function isUrl(value: string) {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

// Never throws: .url() failing does not stop later refinements, so a bare new URL() here would
// make safeParse throw on a malformed link instead of returning an issue.
function isHttpUrl(value: string) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

const albumUrlSchema = z
  .string()
  .trim()
  .max(2_000_000)
  .refine(
    (value) =>
      /^data:image\/(?:jpeg|png|webp|gif);base64,/.test(value) ||
      (value.length <= 2000 && /^https?:\/\//i.test(value) && isUrl(value)),
    "Album links must be http(s) URLs."
  );

export const albumItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  kind: z.enum(["image", "audio"]),
  title: z.string().trim().max(80).default(""),
  path: z.string().max(500).nullable().default(null),
  url: albumUrlSchema.nullable().default(null)
});

export const pinInputSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).default(""),
  place_name: z.string().trim().max(160).nullable().default(null),
  memory_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a full date.")
    .refine((value) => {
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) && value >= "1000-01-01" && value <= "2999-12-31";
    }, "Use a real date.")
    .nullable()
    .default(null),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  collection_id: z.string().uuid().nullable().default(null),
  image_path: z.string().max(500).nullable().default(null),
  image_external_url: z
    .string()
    .trim()
    .max(2000)
    .url()
    .refine(isHttpUrl, "Links must start with http:// or https://.")
    .nullable()
    .default(null),
  audio_path: z.string().max(500).nullable().default(null),
  audio_url: z
    .string()
    .trim()
    .max(2000)
    .url()
    .refine(isHttpUrl, "Links must start with http:// or https://.")
    .nullable()
    .default(null),
  album: z.array(albumItemSchema).max(maxAlbumItems).default([]),
  is_public: z.boolean().default(false)
});

export const collectionInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#687d61")
});

export const geocodeQuerySchema = z.object({
  q: z.string().trim().min(2).max(120)
});

export const reverseGeocodeQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180)
});

export type ValidPinInput = z.infer<typeof pinInputSchema>;
