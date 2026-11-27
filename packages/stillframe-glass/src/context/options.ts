export function glassContextOptions(overlay: boolean): WebGLContextAttributes {
  return {
    alpha: overlay,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
    // 渲染器由事件驱动。在指针、滚动和点击触发的重绘
    // 之间保留最后一个完整帧，避免合成器某一帧
    // 暴露空白的默认帧缓冲区。
    preserveDrawingBuffer: true,
  };
}
