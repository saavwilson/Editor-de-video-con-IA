import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type {
  ExportProgressEvent,
  ProjectWorkspaceFile,
  StylePresetFile,
  TranscriptDocument
} from '../engine/types';
import type {
  AnalyzeAndTranscribeInput,
  AssembleClipsInput,
  FirebasePublicConfig,
  LumaCutApi,
  ToolId,
  ToolProgressEvent
} from '../shared/types';

const lumacutApi: LumaCutApi = {
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getSubtitlePresets: () => ipcRenderer.invoke('presets:list'),
  getAuthCapabilities: () => ipcRenderer.invoke('auth:capabilities'),
  signInWithGoogle: (firebaseConfig?: FirebasePublicConfig) =>
    ipcRenderer.invoke('auth:google-sign-in', firebaseConfig),
  cancelGoogleSignIn: () => ipcRenderer.invoke('auth:google-cancel'),
  pickVideoFile: () => ipcRenderer.invoke('dialog:pick-video'),
  pickSourceFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  pickAudioFile: () => ipcRenderer.invoke('dialog:pick-audio'),
  pickExportPath: (defaultName: string) =>
    ipcRenderer.invoke('dialog:pick-export-path', defaultName),
  authorizeMediaFile: (filePath: string) =>
    ipcRenderer.invoke('media:authorize-path', filePath),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  openExternalUrl: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  showItemInFolder: (filePath: string) =>
    ipcRenderer.invoke('shell:show-in-folder', filePath),
  getToolsStatus: () => ipcRenderer.invoke('tools:status'),
  installTool: (toolId: ToolId) => ipcRenderer.invoke('tools:install', toolId),
  cancelToolInstall: (toolId: ToolId) => ipcRenderer.invoke('tools:cancel', toolId),
  uninstallTool: (toolId: ToolId) => ipcRenderer.invoke('tools:uninstall', toolId),
  onToolProgress: (listener: (event: ToolProgressEvent) => void) => {
    const handler = (_ipcEvent: IpcRendererEvent, payload: ToolProgressEvent) => {
      listener(payload);
    };
    ipcRenderer.on('tools:progress', handler);
    return () => {
      ipcRenderer.removeListener('tools:progress', handler);
    };
  },
  probeVideo: (filePath: string) => ipcRenderer.invoke('engine:probe-video', filePath),
  inspectSourcePath: (targetPath: string) =>
    ipcRenderer.invoke('engine:inspect-source-path', targetPath),
  scanVideoFolder: (folderPath: string) =>
    ipcRenderer.invoke('engine:scan-folder', folderPath),
  assembleProjectClips: (input: AssembleClipsInput) =>
    ipcRenderer.invoke('engine:assemble-clips', input),
  analyzeAndTranscribe: (input: AnalyzeAndTranscribeInput) =>
    ipcRenderer.invoke('engine:analyze-and-transcribe', input),
  analyzeReferenceVideo: (filePath: string) =>
    ipcRenderer.invoke('engine:analyze-reference', filePath),
  loadProjectAssets: (projectId: string) =>
    ipcRenderer.invoke('engine:load-project-assets', projectId),
  saveProjectWorkspace: (projectId: string, workspace: ProjectWorkspaceFile) =>
    ipcRenderer.invoke('engine:save-workspace', projectId, workspace),
  saveStylePresetFile: (projectId: string, stylePreset: StylePresetFile) =>
    ipcRenderer.invoke('engine:save-style-preset', projectId, stylePreset),
  saveTranscriptFile: (projectId: string, transcript: TranscriptDocument) =>
    ipcRenderer.invoke('engine:save-transcript', projectId, transcript),
  exportMp4: (options) => ipcRenderer.invoke('engine:export-mp4', options),
  cancelEngineTask: (projectId: string) =>
    ipcRenderer.invoke('engine:cancel-task', projectId),
  onEngineProgress: (listener: (event: ExportProgressEvent) => void) => {
    const handler = (_ipcEvent: IpcRendererEvent, payload: ExportProgressEvent) => {
      listener(payload);
    };
    ipcRenderer.on('engine:progress', handler);
    return () => {
      ipcRenderer.removeListener('engine:progress', handler);
    };
  },
  loadAiSkills: () => ipcRenderer.invoke('ai:load-skills'),
  detectAntigravity: () => ipcRenderer.invoke('ai:detect-antigravity')
};

contextBridge.exposeInMainWorld('lumacut', lumacutApi);
