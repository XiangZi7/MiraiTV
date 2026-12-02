import { surfaceScalarUniforms } from "../optical-types.js";
import { outerShadowGLSL } from "../../plugin/optics/outer-shadow.js";
import { contourGLSL, sampleContourGLSL, edgePaintGLSL } from "../../plugin/geometry/contour-shader.js";
import { buttonColorGLSL } from "./button-color.js";
import { refractionProfile } from "./refraction.js";
import { clearGlassGLSL } from "./clear-glass.js";
// 平滑厚度场决定表面法线。斯涅尔折射采样
// 模糊后的场景；固定光源和菲涅耳项赋予边缘曲率。
const shape = contourGLSL + sampleContourGLSL + outerShadowGLSL + `
uniform vec2 uBlurRamp;
float rampWeight(vec2 p){
  if(dot(uBlurRamp,uBlurRamp)==0.)return 1.;
  vec2 local=(p-uBounds.xy)/uBounds.zw-.5;
  return smoothstep(0.,1.,.5+dot(local,uBlurRamp));
}
`;

export const surface = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uDiffuse;
uniform sampler2D uFocused;
uniform vec2 uResolution; uniform vec4 uTint; uniform vec4 uGlassTint;
uniform vec4 uLens; // 厚度、位移、饱和度、反射
${surfaceScalarUniforms.map(({ uniform }) => `uniform float ${uniform};`).join("\n")}
uniform float uBackdropGap;
uniform sampler2D uNavigationBase; uniform sampler2D uNavigationText;
uniform vec4 uNavigationBounds; uniform float uNavigationContent;
uniform float uNavigationAtlas;
${shape}
${edgePaintGLSL}
${refractionProfile}
${buttonColorGLSL}
uniform vec2 uRimLight;
uniform vec4 uPressGlow;
vec3 linearLight(vec3 c){
  return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
}
vec3 displayLight(vec3 c){
  return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));
}
${clearGlassGLSL}
vec3 legibleTransmission(vec3 color){
  vec3 scene=linearLight(clamp(color,0.,1.));
  float luminance=dot(scene,vec3(.2126,.7152,.0722));
  // 连续肩部响应限制明亮背景亮度，同时保留色相。
  // 少量中性亮度下限可防止暗场景变成黑色平板。
  // 这一步在固定边缘反射前作用于漫射光，
  // 不改变覆盖率。选中透镜不能再次应用此处理。
  // 保持相同低亮度斜率（0.5），拓宽高光肩部，让颜色在
  // 浅色天空中继续变化，而不是压成单一石板灰。
  return displayLight(scene*(.20/(luminance+.40))+vec3(.008));
}
vec4 transmittedScene(vec2 uv,float clarity){
  if(uClearGlass>.5)return mix(texture2D(uDiffuse,uv),texture2D(uSource,uv),clarity);
  // 弯曲边缘保留细节，内部传递漫射光。
  // 混合预乘采样值，避免卡片间隙出现暗边。
  vec4 detail=mix(texture2D(uSource,uv),texture2D(uFocused,uv),uVolume);
  return mix(texture2D(uDiffuse,uv),detail,clarity);
}
vec2 navigationUv(vec2 screenUv){
  vec2 css=vec2(screenUv.x,1.-screenUv.y)*uResolution/uDpr;
  vec2 local=(css-uNavigationBounds.xy)/uNavigationBounds.zw;
  return vec2(local.x,1.-local.y);
}
vec4 sampleNavigationRay(NavigationRay path,vec2 uv,vec2 inward,float clarity,float edgeFocus){
  vec2 limit=.5/uResolution;
  vec2 textUv=clamp(uv+path.textHit*inward,limit,1.-limit);
  if(uNavigationContent<.5)return transmittedScene(textUv,clarity);
  // 壁纸位于背面与文字虚拟平面之间。沿同一条出射光线前进四分之一
  // 间距，让边缘带动图片纹理，同时保留连续、正向的成像。
  float imageHit=mix(path.imageHit,path.textHit,.25);
  vec2 imageUv=clamp(uv+imageHit*inward,limit,1.-limit);
  vec4 base=texture2D(uNavigationBase,navigationUv(imageUv));
  // 透明孔保留前序表单玻璃的光学背景；页面图片始终使用正向光路。
  if(base.a<1.)base+=transmittedScene(imageUv,clarity)*(1.-base.a);
  vec2 textPoint=navigationUv(textUv);
  vec4 text;
  if(uNavigationAtlas>.5){
    textPoint.x*=.5;
    text=mix(texture2D(uNavigationText,textPoint+vec2(.5,0.)),
      texture2D(uNavigationText,textPoint),edgeFocus);
  }else text=texture2D(uNavigationText,textPoint);
  return text+base*(1.-text.a);
}
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  vec2 p=point();
  vec4 below=texture2D(uSource,uv);
  if(uShadowOpacity>=0.){
    gl_FragColor=mix(below,vec4(uTint.rgb,1.),outerShadowCoverage(p));
    return;
  }
  vec3 field=contourField(p); float distance=field.z;
  vec4 masks=contourMasks(p,field);
  float alpha=masks.a*rampWeight(p);
  if(alpha<=0.){gl_FragColor=below;return;}
  if(dot(uBlurRamp,uBlurRamp)>0.){
    vec4 blurred=texture2D(uDiffuse,uv);
    vec4 filterColor=blurred*(1.-uTint.a)+vec4(uTint.rgb*uTint.a,uTint.a);
    gl_FragColor=mix(below,applyEdgePaint(filterColor,masks),alpha);
    return;
  }
  vec2 local=p-uBounds.xy-uBounds.zw*.5;
  vec2 halfSize=uBounds.zw*.5;
  vec2 outward=field.xy;
  if(uClearGlass>.5 && uContinuous<.5)outward=clearGlassDirection(local,halfSize,uRadius,uEdgeDepth);
  outward=worldDirection(outward);
  float rho=clamp(1.+distance/max(1.,min(halfSize.x,halfSize.y)),0.,.995);
  float clarity=clamp(uCurvature,0.,1.)*(.18+.62*rho*rho)*clamp(uClarity,0.,1.);
  float thin=pow(clamp(1.+distance/max(uEdgeDepth,1.),0.,1.),2.);
  clarity=mix(clarity,mix(clamp(uClarity,0.,.69),.69,thin),uVolume);
  if(uRimLens>.5)clarity=0.;
  if(uClearGlass>.5)clarity=clamp(uClarity,0.,1.);
  vec3 normal;
  vec3 optical=vec3(0.,0.,1.);
  vec3 navigationReflection=vec3(0.);
  vec4 sampleColor,redSample,blueSample;
  vec2 limit=.5/uResolution;
  if(uNavigationRefraction>.5){
    float width=max(.001,min(uEdgeDepth,min(halfSize.x,halfSize.y)-.5));
    float q=clamp(1.+min(distance,0.)/width,0.,1.);
    float slope=3.*uRelief*q*q/width;
    vec2 frontNormal=normalize(vec2(-slope,1.));
    normal=vec3(-outward*frontNormal.x,frontNormal.y);
    float thickness=uLens.x+uRelief*(1.-q*q*q);
    float gap=uBackdropGap;
    vec2 inward=vec2(-outward.x,outward.y)*uDpr/uResolution;
    vec3 indices=navigationIndices(uDispersion);
    NavigationRay green=traceNavigationRay(frontNormal,thickness,gap,indices.g);
    sampleColor=sampleNavigationRay(green,uv,inward,clarity,thin);
    redSample=sampleColor;
    blueSample=sampleColor;
    navigationReflection=vec3(green.reflectance);
    if(q>0. && uDispersion>0.){
      NavigationRay red=traceNavigationRay(frontNormal,thickness,gap,indices.r);
      NavigationRay blue=traceNavigationRay(frontNormal,thickness,gap,indices.b);
      redSample=sampleNavigationRay(red,uv,inward,clarity,thin);
      blueSample=sampleNavigationRay(blue,uv,inward,clarity,thin);
      navigationReflection=vec3(red.reflectance,green.reflectance,blue.reflectance);
    }
  }else{
    float band=max(.1,min(uLens.x,min(halfSize.x,halfSize.y)));
    float t=clamp(-distance/band,0.,1.);
    // 三次平滑厚度渐变的导数在两个端点均为零。
    float slope=6.*t*(1.-t);
    normal=normalize(vec3(outward*slope,1.));
    vec3 convex=vec3(outward*rho,sqrt(max(.01,1.-rho*rho)));
    normal=normalize(mix(normal,convex,clamp(uCurvature,0.,1.)));
    if(uEdgeDepth>0.){
      // 平坦光学内部与弯曲边缘连接，连接处斜率为零。
      // SDF 深度使相同截面环绕胶囊两端。
      float edge=clamp(1.+distance/uEdgeDepth,0.,1.);
      normal=normalize(vec3(outward*(2.*edge*edge),1.));
    }
    vec3 ray=refract(vec3(0.,0.,-1.),normal,1./1.46);
    vec2 shift=ray.xy/max(abs(ray.z),.3)*uLens.y;
    // 浅层主体透镜也会沿胶囊长轴放大。
    if(uEdgeDepth<=0.) shift-=worldDirection(local*vec2(.07,.12))*uCurvature;
    if(uRelief>0.){
      float width=min(uEdgeDepth,min(halfSize.x,halfSize.y)-.5);
      optical=shoulderRay(max(-distance,0.),width,uLens.x,uRelief);
      if(uClearGlass>.5)optical=clearGlassRay(max(-distance,0.),width,uLens.x,uRelief);
      normal=normalize(vec3(outward*optical.y,1.));
      shift=-outward*optical.x;
    }
    if(uRimLens>.5){
      float q=clamp(1.+distance/max(uEdgeDepth,.001),0.,1.);
      float sag=1.-sqrt(max(0.,1.-q*q));
      shift=-outward*sag*uLens.y;
    }
    vec2 offset=vec2(shift.x,-shift.y)*uDpr/uResolution;
    vec2 sampleUv=clamp(uv+offset,limit,1.-limit);
    sampleColor=transmittedScene(sampleUv,clarity);
    // 透明材质的色散以 CSS 像素计，不随折射位移放大成彩色带。
    vec2 dispersionOffset=uClearGlass>.5
      ?vec2(outward.x,-outward.y)*uDispersion*uDpr/uResolution
        *clamp(optical.x,0.,1.)
      :offset*uDispersion;
    redSample=transmittedScene(clamp(sampleUv+dispersionOffset,limit,1.-limit),clarity);
    blueSample=transmittedScene(clamp(sampleUv-dispersionOffset,limit,1.-limit),clarity);
  }
  if(uEdgeReturn>0. && uRelief<=0.){
    // 第二个压缩后的局部背景视图环绕边缘。
    // 其轴向沿胶囊法线变化，使端部与直边连续衔接。
    // 此视图同时传递明暗纹理，不叠加白色轮廓。
    // 内部保持空间对齐，选中透镜不重复此折射。
    float depth=max(-distance,0.);
    // 边界折叠视图保留内部对比度，
    // 避免形成微弱重影；在 4 个 CSS 像素内衔接普通视图。
    // 每条边先映射中心，再向源图像分散。因此移动的
    // 文字会同时改变两侧压缩边缘图像的位置。
    float returnWeight=uEdgeReturn*(1.-smoothstep(1.5,4.,depth));
    vec2 medial=screenPoint()-outward*(min(halfSize.x,halfSize.y)-depth);
    vec2 returnPoint=medial+outward*(depth-.35)*5.5;
    vec2 returnUv=clamp(vec2(returnPoint.x/uResolution.x*uDpr,1.-returnPoint.y/uResolution.y*uDpr),limit,1.-limit);
    // 对压缩像素的覆盖范围积分，避免细线经过
    // 陡峭映射时因采样相位变化而闪烁。
    vec2 footprint=vec2(outward.x,-outward.y)*2.75/uResolution;
    vec4 focusedReturn=texture2D(uFocused,returnUv)*.5
      +texture2D(uFocused,clamp(returnUv-footprint,limit,1.-limit))*.25
      +texture2D(uFocused,clamp(returnUv+footprint,limit,1.-limit))*.25;
    vec4 returned=mix(texture2D(uDiffuse,returnUv),focusedReturn,uVolume);
    sampleColor=mix(sampleColor,returned,returnWeight);
    redSample=mix(redSample,returned,returnWeight);
    blueSample=mix(blueSample,returned,returnWeight);
  }
  // 中间纹理均使用预乘颜色，模糊卷积也不例外。
  vec3 color=sampleColor.rgb/max(sampleColor.a,.00001);
  color.r=redSample.r/max(redSample.a,.00001);
  color.b=blueSample.b/max(blueSample.a,.00001);
  float luma=dot(color,vec3(.2126,.7152,.0722));
  color=mix(vec3(luma),color,uLens.z);
  if(uClearGlass>.5){
    color=clearGlassColor(color,optical,outward,max(-distance,0.));
    float outputAlpha=sampleColor.a+(1.-sampleColor.a)*uTint.a;
    gl_FragColor=mix(below,applyEdgePaint(color,outputAlpha,masks),alpha);
    return;
  }
  // 弯曲边缘材质更薄，透射更多场景对比度。这是
  // 来自背景的光，而非动态白色轮廓。中心仍在
  // 文字下方保留完整亮度压缩。
  // 导航栏透射作为单一材质整体调整。在此豁免白色
  // 片段，会使白色区域在滚动时始终保持相同亮度。
  // 其他控件保留局部高光响应。
  float highlightRetention=1.-smoothstep(.40,.95,dot(linearLight(clamp(color,0.,1.)),vec3(.2126,.7152,.0722)));
  highlightRetention=mix(highlightRetention,1.,uContextual);
  // 导航栏肩部曲线改变源坐标，而非主体曝光。
  // 基于深度的吸收和色度处理即使在纯色背景上也会绘出
  // 第二条胶囊形色带；仅为其他控件保留这种旧响应。
  float uniformBody=step(.001,uRelief)*uContextual;
  float absorption=uLegibility*highlightRetention*(1.-mix(.42,.08,uContextual)*pow(rho,4.)*clamp(uCurvature,0.,1.)*(1.-uniformBody));
  if(uLegibility>0.) {
    vec3 transmitted=legibleTransmission(color);
    if(uVolume>0.){
      // 曝光控制中性光照，而不是各颜色通道的
      // 对比度。透射色度由局部光路厚度决定。
      // 这样保留图像暖色，同时不会抬亮相邻暗色主体。
      vec3 scene=linearLight(clamp(color,0.,1.));
      float energy=dot(scene,vec3(.2126,.7152,.0722));
      // 保持相同低亮度斜率，同时让受光纸张和皮肤保留
      // 中性光。过早进入肩部压缩并独立处理色度，会先削弱
      // 互补色通道，使整个体积看起来被染色。
      // 在饱和彩色壁纸上保留低强度通道，避免中性环境光把蓝色冲成灰色。
      float chromaRange=max(max(scene.r,scene.g),scene.b)-min(min(scene.r,scene.g),scene.b);
      float ambient=.008-.005*uNavigationRefraction*smoothstep(.02,.18,chromaRange);
      float neutral=energy*.40/(energy+.80)+ambient;
      float path=1.-.35*thin*(1.-uniformBody);
      vec3 chroma=(scene-vec3(energy))*exp(-.86*path);
      transmitted=mix(transmitted,displayLight(max(vec3(0.),vec3(neutral)+chroma)),uVolume);
    }
    color=mix(color,transmitted,clamp(absorption,0.,1.));
  }
  float tintAlpha=uTint.a*(uLegibility>0.?highlightRetention:1.);
  float outputAlpha=sampleColor.a+(1.-sampleColor.a)*tintAlpha;
  if(uColorize>.5) color=accentSurface(clamp(color,0.,1.),uTint);
  else color=(color*sampleColor.a*(1.-tintAlpha)+uTint.rgb*tintAlpha)/max(outputAlpha,.00001);
  if(uSelection>0.){
    // 整个胶囊使用统一色调：逐片段调整会反转亮场景中的细小
    // 暗色线条，产生虚假轮廓而不是折射。
    float selectionLight=uSelectionTone;
    vec3 selectionTint=mix(vec3(.95,.96,.98),vec3(.08),selectionLight);
    float selectionAlpha=mix(.085,.55,selectionLight)*uSelection;
    color=mix(color,selectionTint,selectionAlpha);
    vec3 selectedLinear=linearLight(clamp(color,0.,1.));
    float selectedLuma=dot(selectedLinear,vec3(.2126,.7152,.0722));
    float excess=max(0.,selectedLuma-.14);
    float ceiling=.14+.03*excess/(.03+excess);
    if(selectedLuma>.14)color=displayLight(selectedLinear*ceiling/selectedLuma);
    outputAlpha=outputAlpha+(1.-outputAlpha)*selectionAlpha;
  }
  vec3 light=normalize(vec3(-.6,-.8,1.6));
  float spec=pow(max(dot(reflect(-light,normal),vec3(0.,0.,1.)),0.),24.);
  float fresnel=.035+.965*pow(1.-normal.z,5.);
  float rim=exp(-pow(max(-distance,0.)/1.15,2.));
  float directional=.2+.8*max(dot(outward,normalize(vec2(-1.,-1.))),0.);
  vec3 bevel=color+uLens.w*(spec*.16+fresnel*.13+rim*directional*.55);
  bevel-=uLens.w*.10*exp(-max(-distance,0.)/3.)*max(dot(outward,normalize(vec2(1.,1.))),0.);
  // 弯曲边缘反射两个宽幅环境光源。窄高光
  // 位于柔和暗反射外侧，使中心保持透明。
  // 与内嵌白色描边不同，这种形状在无纹理场景中依然成立。
  float depth=max(-distance,0.);
  float upper=max(dot(outward,normalize(vec2(-.45,-1.))),0.);
  float lower=max(dot(outward,normalize(vec2(.65,1.))),0.);
  float glint=exp(-pow((depth-.35)/.65,2.));
  float returnBand=exp(-pow((depth-1.65)/1.15,2.));
  float shoulder=exp(-pow((depth-3.2)/2.3,2.));
  vec3 curved=color;
  curved*=1.-uLens.w*returnBand*(.12+.23*lower);
  curved+=uLens.w*(glint*(.14+.66*upper+.36*lower)+shoulder*upper*.10);
  if(uEnvironment>0. && uSelection<.5){
    // 通过替换透射能量反射环境，而不是叠加白色。
    // 加法高光在白色背景上会被截断，抹去整个圆润截面。
    // 宽幅中性环境提供柔和主体反射。其随
    // 掠射角变化幅度应较小，否则集中的暗反射在
    // 白色背景上会像黑色垫圈。将中心响应保留在 controlBodyColor。
    // 随背景变化的导航栏从背景获取边界图像。
    // 固定亮边会遮住局部图像，看起来像平板边框。
    vec3 lowLightReflection=mix(curved,color,uAdaptiveReflection);
    float brightResponse=smoothstep(.45,.85,dot(linearLight(clamp(color,0.,1.)),vec3(.2126,.7152,.0722)));
    float reflectance=clamp(uLens.w*(.8+.15*(1.-normal.z)),0.,.65);
    vec3 environmentLight=vec3(.20);
    // 即使切换到暗图像，浅色材质仍承载反射光照。
    // 材质状态独立趋于稳定；源图像始终即时更新，不产生拖尾。
    float bodyResponse=uBodyReflection<0.?1.-uLegibility:clamp(uBodyReflection,0.,1.);
    brightResponse=mix(brightResponse,bodyResponse,uAdaptiveReflection);
    reflectance=mix(reflectance,.55,uAdaptiveReflection);
    environmentLight=mix(environmentLight,vec3(.50),uAdaptiveReflection);
    curved=displayLight(mix(linearLight(clamp(color,0.,1.)),environmentLight,reflectance));
    // 小型亮光源仅在掠射角可见。类似滤色的
    // 混合保留高光余量，避免白色填充被截断。
    curved=mix(curved,vec3(1.),clamp(glint*uLens.w*(.3+2.*upper+lower)*(1.-uAdaptiveReflection),0.,1.));
    curved=mix(lowLightReflection,curved,brightResponse);
  }
  color=mix(bevel,curved,clamp(uEnvironment,0.,1.));
  if(uRelief>0. && uNavigationRefraction<.5){
    // 反射与适度压缩响应共用光线几何。
    // 高光宽度应独立于肩部宽度，避免出现灰带。
    float edgeLight=max(fresnel-.035,0.)*exp(-depth/1.8);
    float concentration=clamp(1.-abs(optical.z),0.,1.)*exp(-depth/3.);
    vec3 body=mix(color,curved,clamp(uEnvironment,0.,1.));
    body*=1.-uLens.w*concentration*.045;
    color=mix(body,vec3(1.),clamp(uLens.w*edgeLight*(.7+1.8*upper),0.,.25));
  }
  // 调用方显式声明的 .glassEffect(... .tint(...)) 染色。
  // 与材质自身的色调分开，并先于独立描边合成。
  float styledAlpha=outputAlpha+(1.-outputAlpha)*uGlassTint.a;
  color=(color*outputAlpha*(1.-uGlassTint.a)+uGlassTint.rgb*uGlassTint.a)/max(styledAlpha,.00001);
  outputAlpha=styledAlpha;
  if(uNavigationRefraction>.5){
    // 屏幕只提供后方场景。用环境光近似反射方向的辐亮度，两个界面决定其占比。
    vec3 scene=linearLight(clamp(below.rgb/max(below.a,.00001),0.,1.));
    vec3 environment=vec3(.04+.55*glint*(.45+.55*upper))+scene*.35;
    vec3 weight=mix(navigationReflection*clamp(uLens.w,0.,1.),vec3(1.),step(vec3(1.),navigationReflection));
    color=displayLight(mix(linearLight(clamp(color,0.,1.)),environment,weight));
  }
  // 柔和掠射反射沿外法线分布，衰减范围覆盖
  // 多个物理像素，避免旧实现中固定一像素白色描边。
  float facing=.35+.65*pow(abs(dot(outward,normalize(vec2(-.6,-.8)))),2.);
  float outline=exp(-max(-distance,0.)/1.25)*facing*uEdgeHighlight;
  if(uSelection>.5 && uEdgeHighlight>0.){
    // 独立的 0.8px 左上亮、右下暗轮廓；不扩大为模糊光晕。
    float gradient=clamp(.5-.25*(local.x/halfSize.x+local.y/halfSize.y),0.,1.);
    // SwiftUI stroke 以路径为中心，内侧只占线宽的一半。
    float stroke=1.-smoothstep(0.,.8,max(-distance,0.));
    outline=stroke*mix(.08,.34,gradient)*uEdgeHighlight;
  }
  if(dot(uRimLight,uRimLight)>.0001){
    float direction=max(0.,dot(outward,normalize(uRimLight)));
    outline=exp(-max(-distance,0.)/1.25)*direction*uEdgeHighlight;
  }
  if(uPressGlow.z>0.){
    vec2 center=uBounds.xy+uBounds.zw*uPressGlow.xy;
    float halo=1.-smoothstep(0.,max(1.,min(halfSize.x,halfSize.y)*1.5),length(p-center));
    color=mix(color,vec3(1.),clamp(halo*uPressGlow.z,0.,1.));
  }
  if(uRimLens>.5) {
    float depth=max(-distance,0.);
    float band=.5*(glassErf((depth+.9)/.226274)-glassErf((depth-.9)/.226274));
    float directional=dot(uRimLight,uRimLight)>.0001 ? max(0.,dot(outward,normalize(uRimLight))) : abs(dot(outward,vec2(.70710678)));
    // 镜面高光在着色后叠加，避免蓝色染上边缘。
    color+=vec3(1.4*band*directional*uEdgeHighlight);
  } else color=mix(color,vec3(1.),outline);
  outputAlpha=max(outputAlpha,outline);
  gl_FragColor=mix(below,applyEdgePaint(color,outputAlpha,masks),alpha);
}`;
export const mask = `precision highp float;
uniform sampler2D uSource; uniform vec2 uResolution;
${shape}
void main(){
  vec2 p=point();
  float a=uShadowOpacity>=0.?outerShadowCoverage(p):contourMasks(p,contourField(p)).a*rampWeight(p);
  gl_FragColor=vec4(a);
}`;

export const present = `precision highp float;
uniform sampler2D uSource; uniform sampler2D uMask; uniform sampler2D uForeground;
uniform sampler2D uBackdrop;
uniform vec2 uResolution;
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  float covered=texture2D(uMask,uv).a;
  vec4 body=vec4(0.);
  if(covered>0.){
    body=texture2D(uSource,uv);
    // The surface pass already mixed the glass with the uncovered backdrop.
    // Remove that backdrop before the window compositor adds the real page.
    if(covered<1.)body-=texture2D(uBackdrop,uv)*(1.-covered);
    body.a=clamp(body.a,0.,covered);
    body.rgb=clamp(body.rgb,vec3(0.),vec3(body.a));
  }
  vec4 foreground=texture2D(uForeground,uv);
  gl_FragColor=foreground+body*(1.-foreground.a);
}`;
