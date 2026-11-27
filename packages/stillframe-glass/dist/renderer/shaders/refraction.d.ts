/** 背面到文字虚拟平面的距离，以导航高度为单位。 */
export declare const navigationBackdropGap = 0.38;
export declare const glassDispersion: number;
export declare function curvedLensProfile(height: number): {
    navigationRefraction: number;
    edgeDepth: number;
    relief: number;
    thickness: number;
    bend: number;
    curvature: number;
};
export declare const refractionProfile = "\n// Cauchy n(lambda) = A + B/lambda\u00B2, anchored at the yellow d line.\nvec3 navigationIndices(float spread){\n  const vec3 wavelength=vec3(.6563,.5461,.4861);\n  const vec3 invSq=1./(wavelength*wavelength);\n  return 1.46+spread*(invSq-1./(.5876*.5876))/(invSq.b-invSq.r);\n}\nfloat dielectricReflection(float cosI,float cosT,float eta){\n  float rs=(eta*cosI-cosT)/(eta*cosI+cosT);\n  float rp=(cosI-eta*cosT)/(cosI+eta*cosT);\n  return .5*(rs*rs+rp*rp);\n}\nstruct NavigationRay {\n  float imageHit;\n  float textHit;\n  float reflectance;\n};\n// x points inward in the radial section. The other axis points toward the viewer.\n// Both plane intersections are in CSS pixels.\nNavigationRay traceNavigationRay(vec2 frontNormal,float thickness,float gap,float n){\n  vec2 incident=vec2(0.,-1.);\n  vec2 inside=refract(incident,frontNormal,1./n);\n  float backHit=thickness*inside.x/(-inside.y);\n  vec2 outgoing=refract(inside,vec2(0.,1.),n);\n  if(outgoing.y>=0.)return NavigationRay(backHit,backHit,1.); // total internal reflection\n  float textHit=backHit+gap*outgoing.x/(-outgoing.y);\n  float front=dielectricReflection(frontNormal.y,-dot(inside,frontNormal),1./n);\n  float back=dielectricReflection(-inside.y,-outgoing.y,n);\n  return NavigationRay(backHit,textHit,1.-(1.-front)*(1.-back));\n}\n// Single-interface shoulder for other controls: displacement, slope, mapping derivative.\nvec3 shoulderRay(float depth,float width,float base,float relief){\n  float b=max(width,.001);\n  float q=clamp(1.-depth/b,0.,1.);\n  float z=max(base,0.)+relief*(1.-q*q*q);\n  float slope=3.*relief*q*q/b;\n  float alpha=atan(slope);\n  float beta=asin(sin(alpha)/1.46);\n  float tangent=tan(alpha-beta);\n  float da=(-6.*relief*q/(b*b))/(1.+slope*slope);\n  float dd=da*(1.-cos(alpha)/(1.46*cos(beta)));\n  float derivative=slope*tangent+z*(1.+tangent*tangent)*dd;\n  return vec3(z*tangent,slope,1.+derivative);\n}\n";
