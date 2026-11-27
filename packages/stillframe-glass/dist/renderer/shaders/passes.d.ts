export declare const vertex = "attribute vec2 aPosition;\nvoid main(){gl_Position=vec4(aPosition,0.0,1.0);}";
export declare const copy = "precision highp float;\nuniform sampler2D uSource; uniform vec2 uResolution;\nvoid main(){gl_FragColor=texture2D(uSource,gl_FragCoord.xy/uResolution);}";
export declare const diffusion: string;
export declare const blur: string;
