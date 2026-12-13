export type AspectRatio = '9:16' | '16:9';

export type ReframeMode = 'fill' | 'blur-bg';

export type CutPacing = 'smooth' | 'viral' | 'fast';

export type SfxIntensity = 'low' | 'medium' | 'high';

export type AudioEnhancePreset = 'off' | 'clean-voice' | 'studio-podcast';

export type GraphicCueKind =
  | 'stat-counter'
  | 'keyword-callout'
  | 'checklist-card'
  | 'quote-highlight'
  | 'callout-alert';

export type GraphicPosition = 'top' | 'upper-center';

export type GraphicIntensity = 'subtle' | 'dynamic' | 'viral';

export interface SourceClip {
  id: string;
  path: string;
  fileName: string;
  durationSeconds: number;
  width: number;
  height: number;
  hasAudio: boolean;
  orientation: 'vertical' | 'horizontal' | 'square';
  enabled: boolean;
}

export interface FolderScanResult {
  folderPath: string;
  clips: SourceClip[];
  totalDurationSeconds: number;
}

export interface BackgroundMusicConfig {
  filePath: string | null;
  fileName: string | null;
  volumePct: number;
  autoDucking: boolean;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  startOffsetSeconds: number;
}

export interface ReactiveGraphicCue {
  id: string;
  kind: GraphicCueKind;
  start: number;
  end: number;
  badge: string;
  headline: string;
  subtext?: string;
  metricValue?: number;
  accentColor: 'amber' | 'lavender' | 'violet';
  position: GraphicPosition;
  triggerWord: string;
}

export interface ReactiveGraphicsConfig {
  enabled: boolean;
  showVoiceWave: boolean;
  intensity: GraphicIntensity;
  cues: ReactiveGraphicCue[];
}

export interface ProjectWorkspaceFile {
  version: 1;
  rawFolderPath: string | null;
  clips: SourceClip[];
  assembledVideoPath: string | null;
  assembledSignature: string | null;
  audioEnhance: AudioEnhancePreset;
  backgroundMusic: BackgroundMusicConfig;
  reactiveGraphics: ReactiveGraphicsConfig;
}

export type SubtitlePresetId =
  | 'hormozi'
  | 'apple-minimal'
  | 'neon-karaoke'
  | 'editorial-capsule';

export interface SubtitleLayoutConfig {
  fontSizePx: number;
  safeMarginBottomPct: number;
  safeMarginXPercent: number;
  maxWordsPerLine: number;
}

export interface SubtitlePreset {
  id: SubtitlePresetId;
  name: string;
  subtitle: string;
  description: string;
  fontWeight: number;
  uppercase: boolean;
  wordsPerChunk: number;
  activeWordColor: string;
  textColor: string;
  glowColor?: string;
  backdropBlur?: boolean;
  animation: 'pop' | 'fade' | 'karaoke' | 'slide';
  layoutByAspect: Record<AspectRatio, SubtitleLayoutConfig>;
  sampleWords: string[];
  activeSampleIndex: number;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  confidence?: number;
}

export interface TranscriptDocument {
  version: 1;
  language: string;
  durationSeconds: number;
  words: TranscriptWord[];
}

export interface StylePresetFile {
  version: 1;
  presetId: SubtitlePresetId;
  customFontWeight?: number;
  customActiveWordColor?: string;
  cutPacing: CutPacing;
  reframeMode: ReframeMode;
  dynamicZoom: boolean;
  sfxIntensity: SfxIntensity;
  audioEnhance?: AudioEnhancePreset;
  graphicsIntensity?: GraphicIntensity;
  layoutOverrides?: Partial<Record<AspectRatio, Partial<SubtitleLayoutConfig>>>;
}

export type EngineModuleState = 'ready' | 'pending-phase-3' | 'missing-tool';

export interface EngineStatus {
  ffmpeg: EngineModuleState;
  whisper: EngineModuleState;
  presetsLoaded: number;
}

export interface VideoMetadata {
  width: number;
  height: number;
  durationSeconds: number;
  fps: number;
  hasAudio: boolean;
  orientation: 'vertical' | 'horizontal' | 'square';
}

export interface SpeechSegment {
  start: number;
  end: number;
  duration: number;
}

export interface SilenceAnalysisResult {
  durationSeconds: number;
  silenceThresholdSeconds: number;
  segments: SpeechSegment[];
  removedSilenceSeconds: number;
  resultingDurationSeconds: number;
}

export interface ReferenceAnalysisResult {
  aspectRatio: AspectRatio;
  recommendedPacing: CutPacing;
  averagePauseSeconds: number;
  estimatedCutsPerMinute: number;
}

export interface ExportProgressEvent {
  projectId: string;
  stage:
    | 'assembling'
    | 'analyzing'
    | 'transcribing'
    | 'rendering'
    | 'done'
    | 'error'
    | 'cancelled';
  progressPct: number;
  message: string;
  outputPath?: string | null;
  errorMessage?: string | null;
}

export interface ExportMp4Options {
  projectId: string;
  inputPath: string;
  outputPath: string;
  aspectRatio: AspectRatio;
  reframeMode: ReframeMode;
  cutPacing: CutPacing;
  dynamicZoom: boolean;
  sfxIntensity: SfxIntensity;
  presetId: SubtitlePresetId;
  segments?: SpeechSegment[];
  transcript?: TranscriptDocument | null;
  clips?: SourceClip[];
  audioEnhance?: AudioEnhancePreset;
  backgroundMusic?: BackgroundMusicConfig;
  reactiveGraphics?: ReactiveGraphicsConfig;
}

export interface EngineTaskResult {
  outputPath: string;
  durationSeconds: number;
  sizeBytes: number;
}
