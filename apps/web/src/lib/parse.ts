export const MAX_FILE_MB = 20;

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'csv', 'md', 'markdown', 'txt', 'png', 'jpg', 'jpeg'];

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg']);

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

export function isSupportedFile(name: string): boolean {
  return SUPPORTED_EXTENSIONS.includes(getExtension(name));
}

export function isImageFile(name: string): boolean {
  return IMAGE_EXTENSIONS.has(getExtension(name));
}

export function mimeFromExt(ext: string): string {
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export interface ParsedFile {
  kind: 'text' | 'image';
  text?: string;
  dataUrl?: string;
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

async function parsePdf(buffer: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    parts.push(strings.join(' '));
  }
  await doc.destroy();
  return parts.join('\n\n');
}

async function parseDocx(buffer: ArrayBuffer): Promise<string> {
  const mammothMod = await import('mammoth');
  const mammoth = (mammothMod as unknown as { default?: typeof mammothMod }).default ?? mammothMod;
  const result = await mammoth.extractRawText({ arrayBuffer: buffer });
  return result.value;
}

async function parseSpreadsheet(buffer: ArrayBuffer): Promise<string> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array' });
  const parts: string[] = [];
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const csv = XLSX.utils.sheet_to_csv(sheet);
    if (csv.trim()) parts.push(`# 工作表：${sheetName}\n${csv}`);
  }
  return parts.join('\n\n');
}

/** 在浏览器本地解析资料：文档抽取文本，图片转为 data URL 交给视觉模型。 */
export async function parseFile(file: File): Promise<ParsedFile> {
  const ext = getExtension(file.name);
  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new Error(`不支持的文件类型：${file.name}`);
  }
  if (isImageFile(file.name)) {
    return { kind: 'image', dataUrl: await fileToDataUrl(file) };
  }
  let text = '';
  if (ext === 'pdf') {
    text = await parsePdf(await file.arrayBuffer());
  } else if (ext === 'docx') {
    text = await parseDocx(await file.arrayBuffer());
  } else if (ext === 'xlsx') {
    text = await parseSpreadsheet(await file.arrayBuffer());
  } else if (ext === 'csv') {
    const raw = await file.text();
    // 统一换行，避免不同平台 CSV 行尾影响模型
    text = raw.replace(/\r\n?/g, '\n');
  } else {
    text = await file.text();
  }
  // 去掉提取文本中的 NUL 控制字符
  text = text.split(String.fromCharCode(0)).join('').trim();
  if (!text) throw new Error(`未能从「${file.name}」中提取到文本内容`);
  return { kind: 'text', text };
}