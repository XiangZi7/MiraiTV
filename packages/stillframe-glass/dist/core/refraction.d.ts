/** 自定义三次肩部曲线：内侧连接处的值、斜率和曲率均平滑衔接。
 * 返回向内位移、表面斜率，以及 d(源深度)/d(屏幕深度)。
 * 同一曲面用于透射、图像折叠和边缘反射。
 * 最后一项为负表示局部回折，是边缘透镜的成像特征；
 * 应通过肩部宽度约束其范围，而不是把整条光路强制改成单调映射。 */
export declare const refractionProfile = "\nvec3 shoulderRay(float depth,float width,float base,float relief){\n  float b=max(width,.001);\n  float q=clamp(1.-depth/b,0.,1.);\n  float z=max(base,0.)+relief*(1.-q*q*q);\n  float slope=3.*relief*q*q/b;\n  float alpha=atan(slope);\n  float beta=asin(sin(alpha)/1.46);\n  float tangent=tan(alpha-beta);\n  float da=(-6.*relief*q/(b*b))/(1.+slope*slope);\n  float dd=da*(1.-cos(alpha)/(1.46*cos(beta)));\n  float derivative=slope*tangent+z*(1.+tangent*tangent)*dd;\n  return vec3(z*tangent,slope,1.+derivative);\n}\n";
