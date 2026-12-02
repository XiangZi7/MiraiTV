export type PremultipliedColor = [number, number, number, number];

export function compositePremultiplied(
  base: PremultipliedColor,
  overlay: PremultipliedColor,
): PremultipliedColor {
  const remaining = 1 - overlay[3];
  return [
    overlay[0] + base[0] * remaining,
    overlay[1] + base[1] * remaining,
    overlay[2] + base[2] * remaining,
    overlay[3] + base[3] * remaining,
  ];
}

export const foreground = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uForeground; uniform vec2 uResolution;
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  vec4 base=texture2D(uSource,uv);
  vec4 overlay=texture2D(uForeground,uv);
  gl_FragColor=overlay+base*(1.-overlay.a);
}`;
