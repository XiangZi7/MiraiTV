/** 背面到文字虚拟平面的距离，以导航高度为单位。 */
export const navigationBackdropGap = 0.38;

// nF - nC = (nd - 1) / Vd，参考折射率 1.46，虚拟玻璃阿贝数 32。
export const glassDispersion = 0.46 / 32;

export function curvedLensProfile(height: number) {
  return {
    navigationRefraction: 1,
    edgeDepth: height / 3,
    relief: height / 4,
    thickness: height / 9,
    bend: 0,
    curvature: 1,
  };
}

export const refractionProfile = `
// Cauchy n(lambda) = A + B/lambda², anchored at the yellow d line.
vec3 navigationIndices(float spread){
  const vec3 wavelength=vec3(.6563,.5461,.4861);
  const vec3 invSq=1./(wavelength*wavelength);
  return 1.46+spread*(invSq-1./(.5876*.5876))/(invSq.b-invSq.r);
}
float dielectricReflection(float cosI,float cosT,float eta){
  float rs=(eta*cosI-cosT)/(eta*cosI+cosT);
  float rp=(cosI-eta*cosT)/(cosI+eta*cosT);
  return .5*(rs*rs+rp*rp);
}
struct NavigationRay {
  float imageHit;
  float textHit;
  float reflectance;
};
// x points inward in the radial section. The other axis points toward the viewer.
// Both plane intersections are in CSS pixels.
NavigationRay traceNavigationRay(vec2 frontNormal,float thickness,float gap,float n){
  vec2 incident=vec2(0.,-1.);
  vec2 inside=refract(incident,frontNormal,1./n);
  float backHit=thickness*inside.x/(-inside.y);
  vec2 outgoing=refract(inside,vec2(0.,1.),n);
  if(outgoing.y>=0.)return NavigationRay(backHit,backHit,1.); // total internal reflection
  float textHit=backHit+gap*outgoing.x/(-outgoing.y);
  float front=dielectricReflection(frontNormal.y,-dot(inside,frontNormal),1./n);
  float back=dielectricReflection(-inside.y,-outgoing.y,n);
  return NavigationRay(backHit,textHit,1.-(1.-front)*(1.-back));
}
// Single-interface shoulder for other controls: displacement, slope, mapping derivative.
vec3 shoulderRay(float depth,float width,float base,float relief){
  float b=max(width,.001);
  float q=clamp(1.-depth/b,0.,1.);
  float z=max(base,0.)+relief*(1.-q*q*q);
  float slope=3.*relief*q*q/b;
  float alpha=atan(slope);
  float beta=asin(sin(alpha)/1.46);
  float tangent=tan(alpha-beta);
  float da=(-6.*relief*q/(b*b))/(1.+slope*slope);
  float dd=da*(1.-cos(alpha)/(1.46*cos(beta)));
  float derivative=slope*tangent+z*(1.+tangent*tangent)*dd;
  return vec3(z*tangent,slope,1.+derivative);
}
`;
