import { shapeTransformGLSL } from "./transform.js";

/** Coverage, refraction and edge treatments share one signed distance and normal. */
export const contourGLSL = `
uniform vec4 uBounds;
uniform float uRadius, uDpr, uContinuous;
uniform float uStrokeWidth, uShadowBlur, uShadowSpread;
uniform vec4 uShadowOffset;
${shapeTransformGLSL}
vec3 contourField(vec2 p){
  vec2 halfSize=uBounds.zw*.5;
  vec2 local=p-uBounds.xy-halfSize;
  vec2 q=abs(local)-halfSize+uRadius;
  vec2 corner=max(q,0.);
  if(uContinuous>.5 && uRadius>0. && min(q.x,q.y)>0.){
    // Closest point on x^3+y^3=r^3 in one octant. Its tangent is (-t^2,1).
    float major=max(q.x,q.y),minor=min(q.x,q.y);
    float lo=0.,hi=1.,fLo=minor,fHi=minor-major;
    for(int i=0;i<8;i++){
      float t=.5*(lo+hi);
      float a=uRadius*pow(1.+t*t*t,-1./3.);
      float f=minor-major*t*t-a*t*(1.-t);
      if(f>0.){lo=t;fLo=f;}else{hi=t;fHi=f;}
    }
    float t=lo+(hi-lo)*fLo/max(fLo-fHi,1e-12);
    float a=uRadius*pow(1.+t*t*t,-1./3.);
    vec2 n=normalize(vec2(1.,t*t));
    float d=dot(vec2(major,minor)-a*vec2(1.,t),n);
    return vec3((q.x>=q.y?n:n.yx)*sign(local),d);
  }
  float len=length(corner);
  vec2 n=len>.0001 ? corner/len : (q.x>q.y?vec2(1.,0.):vec2(0.,1.));
  return vec3(n*sign(local),len+min(max(q.x,q.y),0.)-uRadius);
}
// Area cut off a square pixel by the contour's local tangent.
float edgeCoverage(vec2 p,vec3 field,float inset){
  float pixels=(field.z+inset)*uDpr;
  if(abs(pixels)>=.707107)return pixels<0.?1.:0.;
  if(uRadius==0. && uShapeRotation.x==1. && uShapeRotation.y==0.){
    vec2 halfSize=uBounds.zw*.5;
    vec2 local=abs(p-uBounds.xy-halfSize);
    halfSize=max(halfSize-inset,0.);
    vec2 hi=(halfSize-local)*uDpr+.5,lo=(-halfSize-local)*uDpr+.5;
    vec2 span=clamp(hi,0.,1.)-clamp(lo,0.,1.);
    return span.x*span.y;
  }
  vec2 n=abs(worldDirection(field.xy));
  float major=max(n.x,n.y),minor=min(n.x,n.y);
  if(minor<.0001)return clamp(.5-pixels,0.,1.);
  float tip=max(.5*(major+minor)-abs(pixels),0.);
  float area=tip<minor?tip*tip/(2.*major*minor):(tip-.5*minor)/major;
  return pixels<0.?1.-area:area;
}
vec4 analyticMasks(vec2 p,vec3 field){
  float cover=edgeCoverage(p,field,0.);
  float stroke=0.,shadow=0.;
  if(cover>0.){
    // Store the stroke as a fraction of the covered area. The surface applies
    // silhouette coverage once when compositing with the backdrop.
    if(uStrokeWidth>0.)stroke=1.-edgeCoverage(p,field,uStrokeWidth)/cover;
    if(uShadowBlur>0. || uShadowSpread!=0. || any(notEqual(uShadowOffset.xy,vec2(0.)))){
      vec2 hole=p-uShadowOffset.xy;
      vec3 shifted=field;
      if(any(notEqual(uShadowOffset.xy,vec2(0.))))shifted=contourField(hole);
      if(uShadowBlur>0.){
        float halfWidth=max(2.*uShadowBlur,.5/uDpr);
        shadow=smoothstep(-halfWidth,halfWidth,shifted.z+uShadowSpread);
      }else shadow=1.-edgeCoverage(hole,shifted,uShadowSpread);
    }
  }
  // Keep signed distance within +/- 8 CSS px in the mask's spare channel.
  float distanceBand=clamp(.5+field.z/16.,0.,1.);
  return vec4(clamp(stroke,0.,1.),shadow,distanceBand,cover);
}
`;
export const shapeMaskTile = `precision highp float;
uniform vec2 uResolution;
${contourGLSL}
void main(){
  vec2 p=point();
  gl_FragColor=analyticMasks(p,contourField(p));
}`;
export const sampleContourGLSL = `
uniform sampler2D uShapeMask;
uniform vec4 uMaskFrame;
vec4 contourMasks(vec2 p,vec3 field){
  if(uMaskFrame.z>0.){
    vec2 uv=(p*uDpr-uMaskFrame.xy)/uMaskFrame.zw;
    if(any(lessThan(uv,vec2(0.))) || any(greaterThanEqual(uv,vec2(1.))))return vec4(0.);
    return texture2D(uShapeMask,vec2(uv.x,1.-uv.y));
  }
  return analyticMasks(p,field);
}
`;
export const edgePaintGLSL = `
uniform vec4 uStrokeColor,uInsetShadowColor;
vec4 applyEdgePaint(vec4 base,vec4 masks){
  float shadow=uInsetShadowColor.a*masks.g;
  base=mix(base,vec4(uInsetShadowColor.rgb,1.),shadow);
  return mix(base,vec4(uStrokeColor.rgb,1.),uStrokeColor.a*masks.r);
}
vec4 applyEdgePaint(vec3 color,float alpha,vec4 masks){
  return applyEdgePaint(vec4(clamp(color,0.,1.)*alpha,alpha),masks);
}
`;
