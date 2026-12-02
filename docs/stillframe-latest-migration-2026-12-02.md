# Stillframe 玻璃内核迁移 — 2026-12-02

将本地 Stillframe `src/glass` 的最新工作区快照迁移到
`packages/stillframe-glass/src`，并重建 JavaScript、source map 和类型声明。
来源包含尚未提交的修改；38 个依赖文件的 SHA-256 记录在包内
`provenance.json` 的 `currentSources`，历史来源信息继续保留。

## 迁移内容

- 帧计划、渲染目标管理、背景模糊缓存和成品图层缓存。
- 连续曲率轮廓、形状掩码、阴影与描边，以及可选的渐变/Kawase 模糊。
- 预设解析/导出工具、渲染诊断接口。
- 独立 spring 模块、共享动画调度器和速度相关工具的包入口导出。

保留 MiraiTV 的 Vue 宿主、原生 SVG 导航和现有材质默认值。
`renderer/types.ts` 保留兼容导出；既有 `render(...)` 调用继续有效。
图层缓存需设置 `cacheId` / `cacheBackdrop`，新轮廓和滤镜需显式配置；
它们不会自动覆盖 SVG 后端。spring 求解器与此前迁移版本一致，
Vue 按钮目前仍使用 CSS 过渡，本次没有将按钮动画改成弹簧。

## 验证

- 相关 Node 回归测试：35 项通过。
- 玻璃 dist 构建、Nuxt 生产打包和独立运行的 Nuxt 类型检查通过。
- Chromium 中对照 Stillframe 源码与打包输出：普通面板、增强轮廓和导航，
  各在 DPR 1、2 下测试，共 6 对场景的 GPU 像素逐字节一致。
- 验证缓存预热、清空后恢复、背景内容更新及 WebGL 错误状态。
- 原生 SVG 资源复用测试通过：滤镜节点稳定，返回既有尺寸复用像素缓存。
- 导航镜像来源、裁剪、动态更新、路由更换和卸载清理浏览器回归通过。

首次与生产构建并行运行的类型检查遇到生成类型缺失；构建完成后独立
运行类型检查退出码为 0，没有为此修改服务端业务代码。

本地验证日志、像素摘要和截图目录：
`/Users/qibiaobang/.cache/codex-validation/miraitv-stillframe-sync-20261202`。
这些结果验证迁移一致性，不代表 GTX 1660 实机性能测量。

本轮未提交或推送代码。

## 同日第二次增量同步

再次读取 Stillframe 当前工作区，相对上次快照同步 6 个修改文件，
新增 `renderer/pixel-transfer.ts`，依赖快照合计 39 个源文件。
新增模块统一图像上传、像素解包状态恢复和缓存区域复制；着色器的标量
默认值、uniform 声明及绑定由同一份字段表生成。spring 和材质默认值未变。

重新生成 dist 后，35 项回归测试通过，Nuxt 生产构建及随后独立运行的
类型检查退出码均为 0。6 组 WebGL 场景与当前 Stillframe 输出逐像素一致，
并且与上次迁移保存的像素摘要一致。39 个文件均通过源仓库和包内双向
SHA-256 校验。已有 Vue/SVG 宿主保持原有集成方式。

本次验证记录保存在
`/Users/qibiaobang/.cache/codex-validation/miraitv-stillframe-sync-20261202-refresh`。
仍未提交或推送远端。
