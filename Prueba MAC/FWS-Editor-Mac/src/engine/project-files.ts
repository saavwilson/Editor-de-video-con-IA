import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type {
  BackgroundMusicConfig,
  ProjectWorkspaceFile,
  ReactiveGraphicsConfig,
  StylePresetFile,
  TranscriptDocument
} from './types';

export const DEFAULT_BACKGROUND_MUSIC: BackgroundMusicConfig = {
  filePath: null,
  fileName: null,
  volumePct: 18,
  autoDucking: true,
  fadeInSeconds: 0.8,
  fadeOutSeconds: 1.5,
  startOffsetSeconds: 0
};

export const DEFAULT_REACTIVE_GRAPHICS: ReactiveGraphicsConfig = {
  enabled: true,
  showVoiceWave: true,
  intensity: 'dynamic',
  cues: []
};

export function createDefaultProjectWorkspace(): ProjectWorkspaceFile {
  return {
    version: 1,
    rawFolderPath: null,
    clips: [],
    assembledVideoPath: null,
    assembledSignature: null,
    audioEnhance: 'clean-voice',
    backgroundMusic: { ...DEFAULT_BACKGROUND_MUSIC },
    reactiveGraphics: { ...DEFAULT_REACTIVE_GRAPHICS, cues: [] }
  };
}

function getProjectsRootDir(): string {
  return path.join(app.getPath('userData'), 'fws-projects');
}

export function getProjectWorkDir(projectId: string): string {
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dir = path.join(getProjectsRootDir(), safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getProjectAssetPath(projectId: string, filename: string): string {
  return path.join(getProjectWorkDir(projectId), filename);
}

export function saveStylePresetFile(
  projectId: string,
  presetFile: StylePresetFile
): string {
  const filePath = getProjectAssetPath(projectId, 'style-preset.json');
  fs.writeFileSync(filePath, JSON.stringify(presetFile, null, 2), 'utf-8');
  return filePath;
}

export function loadStylePresetFile(projectId: string): StylePresetFile | null {
  const filePath = getProjectAssetPath(projectId, 'style-preset.json');
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StylePresetFile;
  } catch {
    return null;
  }
}

export function saveTranscriptFile(
  projectId: string,
  transcript: TranscriptDocument
): string {
  const filePath = getProjectAssetPath(projectId, 'transcript.json');
  fs.writeFileSync(filePath, JSON.stringify(transcript, null, 2), 'utf-8');
  return filePath;
}

export function loadTranscriptFile(projectId: string): TranscriptDocument | null {
  const filePath = getProjectAssetPath(projectId, 'transcript.json');
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as TranscriptDocument;
  } catch {
    return null;
  }
}

export function saveProjectWorkspaceFile(
  projectId: string,
  workspace: ProjectWorkspaceFile
): string {
  const filePath = getProjectAssetPath(projectId, 'project-workspace.json');
  fs.writeFileSync(filePath, JSON.stringify(workspace, null, 2), 'utf-8');
  return filePath;
}

export function loadProjectWorkspaceFile(
  projectId: string
): ProjectWorkspaceFile | null {
  const filePath = getProjectAssetPath(projectId, 'project-workspace.json');
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const raw = JSON.parse(
      fs.readFileSync(filePath, 'utf-8')
    ) as Partial<ProjectWorkspaceFile>;
    const defaults = createDefaultProjectWorkspace();
    return {
      version: 1,
      rawFolderPath:
        typeof raw.rawFolderPath === 'string' ? raw.rawFolderPath : null,
      clips: Array.isArray(raw.clips) ? raw.clips : [],
      assembledVideoPath:
        typeof raw.assembledVideoPath === 'string'
          ? raw.assembledVideoPath
          : null,
      assembledSignature:
        typeof raw.assembledSignature === 'string'
          ? raw.assembledSignature
          : null,
      audioEnhance:
        raw.audioEnhance === 'off' ||
        raw.audioEnhance === 'clean-voice' ||
        raw.audioEnhance === 'studio-podcast'
          ? raw.audioEnhance
          : defaults.audioEnhance,
      backgroundMusic: {
        ...DEFAULT_BACKGROUND_MUSIC,
        ...(raw.backgroundMusic ?? {})
      },
      reactiveGraphics: {
        ...DEFAULT_REACTIVE_GRAPHICS,
        ...(raw.reactiveGraphics ?? {}),
        cues: Array.isArray(raw.reactiveGraphics?.cues)
          ? raw.reactiveGraphics.cues
          : []
      }
    };
  } catch {
    return null;
  }
}
