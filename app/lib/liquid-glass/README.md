# Liquid glass integration

MiraiTV imports the checked-in ESM distribution in `packages/stillframe-glass/dist/`.
Rebuild it with `pnpm build:glass`; run `pnpm build` for the Nuxt production build.

Chromium uses native SVG backdrop displacement. Navigation keeps separate live
background and text/icon mirrors, using one circular rim field with ordered
sampling, disabled radial depth blending and 12px Gaussian diffusion. Foreground
controls keep their own readability backgrounds. A separate CSS rim stays sharp.

Nearby DOM sections are cached and synchronized across scrolling, source updates,
fades and route changes. Navigation crossing a real video temporarily uses native
backdrop composition rather than a cloned poster. Mirrored media cannot load
independent video sources. SVG paths remain transparent; mask icons retain color.

Player controls use an empty optical background and independent text/scroll layer.
Unsupported browsers retain the patched html2canvas/WebGL adapter. Reduced
transparency uses the CSS fallback. The plugin releases observers and resources
on disposal. Rendering differs from the original Stillframe and reference WebGL
renderers; this is not pixel-identical reproduction.

Source records are in the package NOTICE and provenance manifest. The public
reference project was inspected for circular lens behavior; no external shader
or demo assets were copied.
