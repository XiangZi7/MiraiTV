import type { Layer } from "../../renderer/optical-types.js";

export type GlassMaterialPreset = Pick<
  Layer,
  | "blur" | "clarity" | "bend" | "tint" | "saturation" | "reflection" | "radius"
  | "insetShadowColor" | "insetShadowBlur" | "insetShadowOffset" | "strokeWidth" | "strokeColor"
> & Required<Pick<Layer, "cornerProfile" | "blurAlgorithm">>;

const format = "stillframe-glass-material";
const version = 1;
export const maxPresetBytes = 16 * 1024;

const scalarLimits = {
  blur: 32, clarity: 1, bend: 28, saturation: 2, reflection: 1, radius: 80,
};
const optionalScalarLimits = { insetShadowBlur: 64, strokeWidth: 32 };
const colorKeys = ["tint", "strokeColor", "insetShadowColor"] as const;
const keys = new Set([
  ...Object.keys(scalarLimits), ...Object.keys(optionalScalarLimits), ...colorKeys,
  "insetShadowOffset", "cornerProfile", "blurAlgorithm",
]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

function bounded(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function vector(value: unknown, length: number, min: number, max: number) {
  return Array.isArray(value) && value.length === length &&
    Array.from(value).every((channel) => bounded(channel, min, max));
}

function validateMaterial(value: unknown): asserts value is GlassMaterialPreset {
  if (!record(value)) throw new Error("缺少有效的材质数据");
  for (const key of Object.keys(value)) {
    if (!keys.has(key)) throw new Error("包含未知的材质字段");
  }
  for (const [key, max] of Object.entries(scalarLimits)) {
    if (!Object.hasOwn(value, key) || !bounded(value[key], 0, max)) throw new Error(`${key} 超出范围`);
  }
  for (const [key, max] of Object.entries(optionalScalarLimits)) {
    if (value[key] !== undefined && !bounded(value[key], 0, max)) throw new Error(`${key} 超出范围`);
  }
  for (const key of colorKeys) {
    if ((key === "tint" || value[key] !== undefined) && !vector(value[key], 4, 0, 1))
      throw new Error(`${key} 需要四个 0 到 1 的数值`);
  }
  if (value.insetShadowOffset !== undefined && !vector(value.insetShadowOffset, 2, -64, 64))
    throw new Error("insetShadowOffset 需要两个 −64 到 64 的数值");
  if (value.cornerProfile !== "continuous" && value.cornerProfile !== "circular")
    throw new Error("未知的圆角类型");
  if (value.blurAlgorithm !== "gaussian" && value.blurAlgorithm !== "kawase")
    throw new Error("未知的模糊算法");
}

export function parseGlassMaterialPreset(source: string): GlassMaterialPreset {
  if (source.length > maxPresetBytes) throw new Error("预设文件超过 16 KB");
  let document: unknown;
  try {
    document = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("JSON 格式无效");
  }
  if (
    !record(document) ||
    document.format !== format ||
    document.version !== version ||
    Object.keys(document).length !== 3
  ) throw new Error("需要 Stillframe 玻璃材质预设（v1）");
  validateMaterial(document.material);
  return document.material;
}

export function serializeGlassMaterialPreset(material: GlassMaterialPreset) {
  validateMaterial(material);
  return JSON.stringify({ format, version, material }, null, 2) + "\n";
}
