export type PremultipliedColor = [number, number, number, number];
export declare function compositePremultiplied(base: PremultipliedColor, overlay: PremultipliedColor): PremultipliedColor;
export declare const foreground = "precision highp float;\nuniform sampler2D uSource; uniform sampler2D uForeground; uniform vec2 uResolution;\nvoid main(){\n  vec2 uv=gl_FragCoord.xy/uResolution;\n  vec4 base=texture2D(uSource,uv);\n  vec4 overlay=texture2D(uForeground,uv);\n  gl_FragColor=overlay+base*(1.-overlay.a);\n}";
