import {
  maxPresetBytes,
  parseGlassMaterialPreset,
  serializeGlassMaterialPreset,
  type GlassMaterialPreset,
} from "./preset.js";

/** Attach local file controls to a material editor and detach them when the editor closes. */
export function mountPresetTools(
  root: HTMLElement,
  get: () => GlassMaterialPreset,
  apply: (preset: GlassMaterialPreset) => void,
): () => void {
  const doc = root.ownerDocument;
  const tools = doc.createElement("div");
  tools.className = "glass-preset-tools";
  tools.innerHTML = `
    <div class="glass-preset-actions">
      <button type="button" data-import-preset>导入材质 JSON</button>
      <button type="button" data-export-preset>导出材质 JSON</button>
    </div>
    <details>
      <summary>复制或粘贴材质 JSON</summary>
      <label>材质 JSON<textarea data-preset-json rows="3"></textarea></label>
      <div class="glass-preset-actions">
        <button type="button" data-copy-preset>复制当前预设</button>
        <button type="button" data-apply-json>应用粘贴的预设</button>
      </div>
    </details>
    <input type="file" accept="application/json,.json" hidden>
    <div role="status" class="glass-preset-status"></div>`;
  root.append(tools);
  const importButton = tools.querySelector<HTMLButtonElement>("[data-import-preset]")!;
  const exportButton = tools.querySelector<HTMLButtonElement>("[data-export-preset]")!;
  const input = tools.querySelector("input")!;
  const status = tools.querySelector<HTMLElement>('[role="status"]')!;
  const textarea = tools.querySelector("textarea")!;
  const copy = tools.querySelector<HTMLButtonElement>("[data-copy-preset]")!;
  const paste = tools.querySelector<HTMLButtonElement>("[data-apply-json]")!;
  let importVersion = 0;
  let disposed = false;

  paste.onclick = () => {
    importVersion++;
    try {
      apply(parseGlassMaterialPreset(textarea.value));
      status.textContent = "已应用材质预设";
    } catch (error) {
      status.textContent =
        error instanceof Error ? `无法导入 · ${error.message}` : "无法导入材质预设";
    }
  };
  copy.onclick = async () => {
    try {
      textarea.value = serializeGlassMaterialPreset(get());
    } catch {
      status.textContent = "无法生成材质预设";
      return;
    }
    try {
      await doc.defaultView!.navigator.clipboard.writeText(textarea.value);
      if (!disposed) status.textContent = "已复制材质预设";
    } catch {
      if (disposed) return;
      textarea.select();
      status.textContent = "预设已选中，可手动复制";
    }
  };

  importButton.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const request = ++importVersion;
    try {
      if (file.size > maxPresetBytes) throw new Error("预设文件超过 16 KB");
      status.textContent = "正在读取材质预设";
      const source = await file.text();
      if (request !== importVersion) return;
      apply(parseGlassMaterialPreset(source));
      status.textContent = "已导入材质预设";
    } catch (error) {
      if (request === importVersion)
        status.textContent =
          error instanceof Error ? `无法导入 · ${error.message}` : "无法导入材质预设";
    }
  };

  exportButton.onclick = () => {
    try {
      const json = serializeGlassMaterialPreset(get());
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const download = doc.createElement("a");
      download.href = url;
      download.download = "stillframe-glass-material.json";
      download.hidden = true;
      try {
        doc.body.append(download);
        download.click();
      } finally {
        download.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      status.textContent = "已导出材质预设";
    } catch {
      status.textContent = "无法导出材质预设";
    }
  };

  return () => {
    disposed = true;
    importVersion++;
    input.onchange =
      importButton.onclick =
      exportButton.onclick =
      copy.onclick =
      paste.onclick =
        null;
    tools.remove();
  };
}
