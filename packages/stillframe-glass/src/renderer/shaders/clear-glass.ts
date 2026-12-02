/** 菜单专用透明材质：主体保留色度，折射与边缘光照共用曲面。
 * 四次截面在内侧平滑接回平面；外侧截断陡坡，避免无限采样梯度。
 * 只借鉴公开参考中的光学分层原则，不引入其渲染器或 SVG 滤镜。 */
export const clearGlassGLSL = `
vec3 clearGlassRay(float depth,float width,float base,float relief){
  float b=max(width,.001);
  float q=.9*clamp(1.-depth/b,0.,1.);
  float h=pow(1.-q*q*q*q,.25);
  float h0=pow(1.-.9*.9*.9*.9,.25);
  float scale=relief/(1.-h0);
  float z=base+scale*(h-h0);
  float slope=scale*.9*q*q*q/(b*h*h*h);
  float ds=-3.*scale*.9*.9*q*q/(b*b*pow(h,7.));
  float alpha=atan(slope);
  float beta=asin(sin(alpha)/1.46);
  float tangent=tan(alpha-beta);
  float da=ds/(1.+slope*slope);
  float dt=da*(1.-cos(alpha)/(1.46*cos(beta)));
  return vec3(z*tangent,slope,1.+slope*tangent+z*(1.+tangent*tangent)*dt);
}
vec2 clearGlassDirection(vec2 local,vec2 halfSize,float radius,float width){
  // 更大的方向圆角让直边的光路逐渐绕向圆角，覆盖轮廓仍用原始 SDF。
  float r=min(radius+width,min(halfSize.x,halfSize.y)-.5);
  vec2 corner=max(abs(local)-(halfSize-r),0.);
  if(length(corner)>.0001)return normalize(corner)*sign(local);
  return abs(local.x)-halfSize.x>abs(local.y)-halfSize.y
    ?vec2(sign(local.x),0.):vec2(0.,sign(local.y));
}
vec3 clearGlassColor(vec3 color,vec3 optical,vec2 outward,float depth){
  vec3 scene=linearLight(clamp(color,0.,1.));
  float energy=dot(scene,vec3(.2126,.7152,.0722));
  // 用统一能量增益限制亮背景，保留各通道比例；不再单独压低色度。
  vec3 readable=displayLight(scene*(.82/(1.+3.*energy))+vec3(.004));
  color=mix(color,readable,uLegibility);
  color=mix(color,uTint.rgb,uTint.a);
  // 光路映射的导数描述局部拉伸。暗部与反射都只作用于窄边缘。
  float window=exp(-depth/2.4);
  float loss=uLens.w*(1.-clamp(sqrt(abs(optical.z)),0.,1.))*.12*window;
  float nz=inversesqrt(1.+optical.y*optical.y);
  float grazing=sqrt(max(0.,1.-nz*nz));
  float facing=dot(outward,normalize(vec2(-.6,-.8)));
  float directional=.25+.75*max(facing,0.)+.35*max(-facing,0.);
  float line=exp(-pow((depth-.4)/.62,2.));
  float gleam=pow(grazing,16.)*window;
  float light=uLens.w*(line*.48+gleam*.52)*directional;
  float dark=uLens.w*max(-facing,0.)*exp(-pow((depth-1.7)/1.1,2.))*.18;
  color*=1.-loss-dark;
  return mix(color,vec3(1.),clamp(light,0.,.65));
}
`;
