export const MAX_TASK_LENGTH = 160;

// Local fallback and stable labels are intentionally small and editorially controlled.
const profiles = {
  slides: ["制作 PPT", "Create a presentation", ["制作ppt", "生成ppt", "生成幻灯片", "可编辑的幻灯片", "导出pptx", "导出可编辑的 .pptx", "ai ppt", "presentation maker", "generate slides", "presentation tool", "slide deck builder"], /ppt|powerpoint|幻灯片|演示文稿|presentation|slides?\b|slide deck/iu],
  "image-background": ["图片去背景", "Remove an image background", ["抠图", "去背景", "remove background", "background removal", "remove image background"], /抠图|(?:去除?|去掉|移除|换|删掉|删除)(?:图片)?背景|白底图|background.{0,20}(?:remov|chang)|(?:remov|chang).{0,35}background/iu],
  "image-compress": ["压缩图片", "Compress images", ["图片压缩", "压缩图片", "压缩照片", "image compression", "image compressor", "compress image"], /(?:压缩.{0,5}(?:图|照片)|(?:图|照片).{0,5}压缩)|compress.{0,22}(?:image|photo|jpg|png)/iu],
  "image-generate": ["生成图片", "Generate images", ["生成图片", "文生图", "AI绘画", "image generation", "image generator", "text-to-image"], /文生图|ai\s*绘画|(?:生成|画一张).{0,10}(?:图|海报)|generat.{0,25}(?:image|photo)|text.to.image/iu],
  "image-edit": ["编辑图片", "Edit images", ["图片编辑", "编辑图片", "图片处理", "图像编辑", "image editor", "photo editing", "edit image"], /(?:图片|照片|图像)(?:编辑|处理|美化)|(?:编辑|处理|修).{0,8}(?:图片|照片|图像)|(?:edit|process).{0,24}(?:image|photo)|(?:image|photo) edit/iu],
  "video-transcribe": ["视频转文字", "Transcribe video", ["视频转文字", "视频转录", "视频字幕", "video transcription", "transcribe video", "video to text"], /视频.{0,8}(?:转文字|转录|字幕)|(?:transcrib|transcription).{0,24}video|video.{0,12}(?:to text|subtitles?|transcription)/iu],
  resume: ["制作简历", "Build a résumé", ["简历", "résumé", "resume builder", "cv builder"], /简历|résumé|\b(?:resume builder|resume writing|cv|(?:my|a) resume)\b/iu],
  pdf: ["处理 PDF", "Work with PDFs", ["PDF"], /\bpdf\b/iu],
  other: ["", "", [], /$^/]
};

export const TASK_INTENTS = Object.freeze(Object.keys(profiles));
export const TASK_LABELS = Object.freeze(Object.fromEntries(TASK_INTENTS.map((key) => [key, profiles[key][0]])));

export function taskLabel(intent, locale) {
  return Object.hasOwn(profiles, intent) ? profiles[intent][locale === "en" ? 1 : 0] : "";
}

export function localTask(query) {
  const text = query.normalize("NFKC");
  const intent = TASK_INTENTS.find((key) => profiles[key][3].test(text)) || "other";
  return { intent, terms: profiles[intent][2] };
}

export function taskTerms(intent) {
  return Object.hasOwn(profiles, intent) ? profiles[intent][2] : [];
}

export function validTaskResult(value) {
  if (!value || typeof value !== "object" || !TASK_INTENTS.includes(value.intent) || !Array.isArray(value.terms)) return null;
  const terms = [...new Set(value.terms.filter((term) => typeof term === "string")
    .map((term) => term.normalize("NFKC").trim())
    .filter((term) => term.length >= 2 && term.length <= 34 && /^[\p{L}\p{N}][\p{L}\p{N} .+#_()\-]*$/u.test(term)))].slice(0, 4);
  return { intent: value.intent, terms };
}

export function mayTrackKeyword(value) {
  // Preserve short keyword analytics; never send AI tasks, email addresses or phone-like values.
  return value.length <= 40 && !/@|\d{7,}|https?:|[?？。]/iu.test(value)
    && !/我想|我要|帮我|需要|(?:^|\s)(?:i want|i need|help me|how (?:do|can) i)(?:\s|$)/iu.test(value)
    && value.trim().split(/\s+/).length <= 5;
}
