import type { BufferTarget } from "./device.js";

export function copyTargetRegion(
  gl: WebGLRenderingContext,
  source: BufferTarget,
  destination: BufferTarget,
  [x, y, width, height]: readonly [number, number, number, number],
  destinationX = 0,
  destinationY = 0,
) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, destination.texture);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, destinationX, destinationY, x, y, width, height);
}

// DOM images use a top-left origin and the compositor expects premultiplied RGBA.
export function withImageUnpack(gl: WebGLRenderingContext, upload: () => void) {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  try {
    upload();
  } finally {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
}

export function uploadImageTexture(
  gl: WebGLRenderingContext,
  unit: number,
  texture: WebGLTexture,
  source: TexImageSource,
) {
  gl.activeTexture(unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  withImageUnpack(gl, () => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  });
}
