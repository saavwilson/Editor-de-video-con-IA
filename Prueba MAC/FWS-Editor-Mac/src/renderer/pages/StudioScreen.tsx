import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type FC
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  Monitor,
  Music,
  Plus,
  RefreshCw,
  Scissors,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X
} from 'lucide-react';
import { generateLocalGraphicCues } from '@engine/graphics/cue-generator';
import { DEFAULT_SUBTITLE_PRESETS } from '@engine/presets/default-presets';
import type {
  AspectRatio,
  AudioEnhancePreset,
  BackgroundMusicConfig,
  CutPacing,
  ExportProgressEvent,
  GraphicIntensity,
  ProjectWorkspaceFile,
  ReactiveGraphicCue,
  ReactiveGraphicsConfig,
  ReframeMode,
  ReferenceAnalysisResult,
  SfxIntensity,
  SilenceAnalysisResult,
  SourceClip,
  SpeechSegment,
  StylePresetFile,
  SubtitlePreset,
  SubtitlePresetId,
  TranscriptDocument,
  VideoMetadata
} from '@engine/types';
import type {
  AiEditorialReview,
  LumaProject,
  ToolStatus,
  UserProfile
} from '@shared/types';
import { AiDirectorPanel } from '../components/AiDirectorPanel';
import { BrandLogo } from '../components/BrandLogo';
import { LiveVideoPreview } from '../components/LiveVideoPreview';
import { SubtitlePresetCard } from '../components/SubtitlePresetCard';
import { ToolsInstallerPanel } from '../components/ToolsInstallerPanel';
import { generateAiGraphicCues } from '../services/ai-agents';
import { saveUserStylePreset } from '../services/presets';
import type { ProjectUpdatePatch } from '../services/projects';

interface StudioScreenProps {
  user: UserProfile;
  project: LumaProject;
  onBack: () => void;
  onUpdateProject: (projectId: string, patch: ProjectUpdatePatch) => Promise<void>;
}

const AUTOSAVE_DEBOUNCE_MS = 400;
const EMPTY_SEGMENTS: SpeechSegment[] = [];

const DEFAULT_BACKGROUND_MUSIC_STATE: BackgroundMusicConfig = {
  filePath: null,
  fileName: null,
  volumePct: 18,
  autoDucking: true,
  fadeInSeconds: 0.8,
  fadeOutSeconds: 1.5,
  startOffsetSeconds: 0
};

const DEFAULT_REACTIVE_GRAPHICS_STATE: ReactiveGraphicsConfig = {
  enabled: true,
  showVoiceWave: true,
  intensity: 'dynamic',
  cues: []
};

function createDefaultWorkspaceState(): ProjectWorkspaceFile {
  return {
    version: 1,
    rawFolderPath: null,
    clips: [],
    assembledVideoPath: null,
    assembledSignature: null,
    audioEnhance: 'clean-voice',
    backgroundMusic: { ...DEFAULT_BACKGROUND_MUSIC_STATE },
    reactiveGraphics: { ...DEFAULT_REACTIVE_GRAPHICS_STATE, cues: [] }
  };
}

export const StudioScreen: FC<StudioScreenProps> = ({
  user,
  project,
  onBack,
  onUpdateProject
}) => {
  const [presets, setPresets] = useState<SubtitlePreset[]>(DEFAULT_SUBTITLE_PRESETS);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle'
  );

  // Project draft state
  const [draftTitle, setDraftTitle] = useState(project.title);
  const [draftAspectRatio, setDraftAspectRatio] = useState<AspectRatio>(
    project.aspectRatio
  );
  const [draftPresetId, setDraftPresetId] = useState<SubtitlePresetId>(
    project.presetId
  );
  const [draftSourcePath, setDraftSourcePath] = useState<string | null>(
    project.localSourcePath
  );
  const [draftReframeMode, setDraftReframeMode] = useState<ReframeMode>(
    project.settings.reframeMode
  );
  const [draftCutPacing, setDraftCutPacing] = useState<CutPacing>(
    project.settings.cutPacing
  );
  const [draftDynamicZoom, setDraftDynamicZoom] = useState<boolean>(
    project.settings.dynamicZoom
  );
  const [draftSfxIntensity, setDraftSfxIntensity] = useState<SfxIntensity>(
    project.settings.sfxIntensity
  );

  // Media & Engine state
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [musicUrl, setMusicUrl] = useState<string | null>(null);
  const [videoMetadata, setVideoMetadata] = useState<VideoMetadata | null>(null);
  const [silenceAnalysis, setSilenceAnalysis] =
    useState<SilenceAnalysisResult | null>(null);
  const [transcript, setTranscript] = useState<TranscriptDocument | null>(null);
  const [transcriptDraftText, setTranscriptDraftText] = useState('');
  const [previewJumpCuts, setPreviewJumpCuts] = useState(true);
  const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{
    time: number;
    nonce: number;
  } | null>(null);

  // Workspace state (folder clips, assembled cache, audio enhance, music, live graphics)
  const [workspace, setWorkspace] = useState<ProjectWorkspaceFile>(() =>
    createDefaultWorkspaceState()
  );
  const [workspaceLoadedForId, setWorkspaceLoadedForId] = useState<string | null>(
    null
  );
  const [isScanningFolder, setIsScanningFolder] = useState(false);
  const [isGeneratingGraphics, setIsGeneratingGraphics] = useState(false);
  const [graphicsNotice, setGraphicsNotice] = useState<string | null>(null);

  // Reference cloning state
  const [referenceResult, setReferenceResult] =
    useState<ReferenceAnalysisResult | null>(null);
  const [isAnalyzingRef, setIsAnalyzingRef] = useState(false);

  // Task progress & tools state
  const [isAnalyzingSource, setIsAnalyzingSource] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [engineProgress, setEngineProgress] = useState<ExportProgressEvent | null>(
    null
  );
  const [engineError, setEngineError] = useState<string | null>(null);
  const [engineWarning, setEngineWarning] = useState<string | null>(null);
  const [exportedPath, setExportedPath] = useState<string | null>(
    project.localOutputPath
  );
  const [presetSavedFeedback, setPresetSavedFeedback] = useState<string | null>(null);

  const [toolsStatus, setToolsStatus] = useState<ToolStatus[]>([]);
  const [toolsDialogOpen, setToolsDialogOpen] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [isDraggingSource, setIsDraggingSource] = useState(false);

  const toolsDialogRef = useRef<HTMLDialogElement>(null);
  const toolsDialogTitleId = useId();
  const aiDialogRef = useRef<HTMLDialogElement>(null);
  const aiDialogTitleId = useId();
  const pendingPatchRef = useRef<ProjectUpdatePatch>({});
  const debounceTimerRef = useRef<number | null>(null);
  const projectIdRef = useRef(project.id);

  // Sync project switches
  useEffect(() => {
    projectIdRef.current = project.id;
    setDraftTitle(project.title);
    setDraftAspectRatio(project.aspectRatio);
    setDraftPresetId(project.presetId);
    setDraftSourcePath(project.localSourcePath);
    setDraftReframeMode(project.settings.reframeMode);
    setDraftCutPacing(project.settings.cutPacing);
    setDraftDynamicZoom(project.settings.dynamicZoom);
    setDraftSfxIntensity(project.settings.sfxIntensity);
    setExportedPath(project.localOutputPath);
    setSilenceAnalysis(null);
    setTranscript(null);
    setTranscriptDraftText('');
    setReferenceResult(null);
    setEngineError(null);
    setEngineWarning(null);
    setWorkspace(createDefaultWorkspaceState());
    setWorkspaceLoadedForId(null);
    setGraphicsNotice(null);
    setPreviewCurrentTime(0);
    setSeekRequest(null);
    pendingPatchRef.current = {};
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setSaveState('idle');
  }, [project.id]);

  // Load presets, tools status, and saved project assets from disk
  useEffect(() => {
    const bridge = window.lumacut;
    if (!bridge) {
      return;
    }

    let active = true;

    void bridge.getSubtitlePresets().then((loaded) => {
      if (active && loaded.length > 0) {
        setPresets(loaded);
      }
    });

    void bridge.getToolsStatus().then((list) => {
      if (active) {
        setToolsStatus(list);
      }
    });

    void bridge
      .loadProjectAssets(project.id)
      .then(async (assets) => {
        if (!active) {
          return;
        }
        if (assets.transcript) {
          setTranscript(assets.transcript);
          setTranscriptDraftText(
            assets.transcript.words.map((w) => w.word).join(' ')
          );
        }

        if (assets.workspace) {
          setWorkspace(assets.workspace);
          if (
            assets.workspace.assembledVideoPath ||
            assets.workspace.clips.find((c) => c.enabled)?.path
          ) {
            setDraftSourcePath(
              assets.workspace.assembledVideoPath ??
                assets.workspace.clips.find((c) => c.enabled)?.path ??
                project.localSourcePath
            );
          }
          setWorkspaceLoadedForId(project.id);
          return;
        }

        // Seed workspace from legacy localSourcePath (either a folder or a single video)
        if (project.localSourcePath) {
          try {
            const inspection = await bridge.inspectSourcePath(
              project.localSourcePath
            );
            if (!active) {
              return;
            }
            if (inspection.kind === 'folder') {
              const scan = await bridge.scanVideoFolder(inspection.path);
              if (!active) {
                return;
              }
              const seeded: ProjectWorkspaceFile = {
                ...createDefaultWorkspaceState(),
                rawFolderPath: scan.folderPath,
                clips: scan.clips
              };
              setWorkspace(seeded);
              if (scan.clips.length > 0) {
                setDraftSourcePath(scan.clips[0].path);
              }
              setWorkspaceLoadedForId(project.id);
              return;
            }
            if (inspection.kind === 'file') {
              let singleClip: SourceClip = {
                id: 'clip-initial',
                path: inspection.path,
                fileName:
                  inspection.path.split(/[\\/]/).pop() ?? inspection.path,
                durationSeconds: 0,
                width: 1080,
                height: 1920,
                hasAudio: true,
                orientation: 'vertical',
                enabled: true
              };
              try {
                const meta = await bridge.probeVideo(inspection.path);
                singleClip = {
                  ...singleClip,
                  durationSeconds: meta.durationSeconds,
                  width: meta.width,
                  height: meta.height,
                  hasAudio: meta.hasAudio,
                  orientation: meta.orientation
                };
              } catch {
                // ffprobe may not be installed yet
              }
              if (!active) {
                return;
              }
              setWorkspace({
                ...createDefaultWorkspaceState(),
                clips: [singleClip]
              });
              setWorkspaceLoadedForId(project.id);
              return;
            }
          } catch {
            // ignore inspection errors
          }
        }

        setWorkspaceLoadedForId(project.id);
      })
      .catch(() => {
        if (active) {
          setWorkspaceLoadedForId(project.id);
        }
      });

    const unsubProgress = bridge.onEngineProgress((event) => {
      if (event.projectId === projectIdRef.current) {
        setEngineProgress(event);
      }
    });

    return () => {
      active = false;
      unsubProgress();
    };
  }, [project.id, project.localSourcePath]);

  // Persist workspace to local project-workspace.json whenever modified
  useEffect(() => {
    const bridge = window.lumacut;
    if (!bridge || workspaceLoadedForId !== project.id) {
      return;
    }
    const timer = window.setTimeout(() => {
      void bridge.saveProjectWorkspace(project.id, workspace).catch(() => {});
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [workspace, project.id, workspaceLoadedForId]);

  // Authorize background music file for <audio src="fws-media://...">
  useEffect(() => {
    const bridge = window.lumacut;
    const musicPath = workspace.backgroundMusic.filePath;
    if (!bridge || !musicPath) {
      setMusicUrl(null);
      return;
    }
    let active = true;
    void bridge
      .authorizeMediaFile(musicPath)
      .then((url) => {
        if (active) {
          setMusicUrl(url);
        }
      })
      .catch(() => {
        if (active) {
          setMusicUrl(null);
        }
      });
    return () => {
      active = false;
    };
  }, [workspace.backgroundMusic.filePath]);

  const enabledClips = workspace.clips.filter((c) => c.enabled);
  const firstEnabledClipPath = enabledClips[0]?.path ?? null;
  const effectivePreviewSourcePath =
    enabledClips.length >= 2 && workspace.assembledVideoPath
      ? workspace.assembledVideoPath
      : firstEnabledClipPath ?? draftSourcePath;

  // Authorize local media file for <video src="fws-media://...">
  useEffect(() => {
    const bridge = window.lumacut;
    if (!bridge || !effectivePreviewSourcePath) {
      setMediaUrl(null);
      setVideoMetadata(null);
      return;
    }

    let active = true;
    void bridge.authorizeMediaFile(effectivePreviewSourcePath).then((url) => {
      if (active) {
        setMediaUrl(url);
      }
    });

    void bridge
      .probeVideo(effectivePreviewSourcePath)
      .then((meta) => {
        if (active) {
          setVideoMetadata(meta);
        }
      })
      .catch(() => {
        // FFprobe may not be installed yet; ignore silently
      });

    return () => {
      active = false;
    };
  }, [effectivePreviewSourcePath]);

  // Manage tools dialog
  useEffect(() => {
    const dialog = toolsDialogRef.current;
    if (!dialog) {
      return;
    }
    if (toolsDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!toolsDialogOpen && dialog.open) {
      dialog.close();
    }
  }, [toolsDialogOpen]);

  useEffect(() => {
    const dialog = toolsDialogRef.current;
    if (!dialog) {
      return;
    }
    const handleClose = () => {
      dialog.returnValue = '';
      setToolsDialogOpen(false);
      void window.lumacut?.getToolsStatus().then(setToolsStatus);
    };
    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  // Manage AI Director dialog
  useEffect(() => {
    const dialog = aiDialogRef.current;
    if (!dialog) {
      return;
    }
    if (aiDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!aiDialogOpen && dialog.open) {
      dialog.close();
    }
  }, [aiDialogOpen]);

  useEffect(() => {
    const dialog = aiDialogRef.current;
    if (!dialog) {
      return;
    }
    const handleClose = () => {
      dialog.returnValue = '';
      setAiDialogOpen(false);
    };
    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  const flushPendingChanges = useCallback(async () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const patchToSave = pendingPatchRef.current;
    if (Object.keys(patchToSave).length === 0) {
      return;
    }
    pendingPatchRef.current = {};
    setSaveState('saving');

    try {
      await onUpdateProject(projectIdRef.current, patchToSave);
      setSaveState('saved');
    } catch {
      pendingPatchRef.current = { ...patchToSave, ...pendingPatchRef.current };
      setSaveState('error');
    }
  }, [onUpdateProject]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      if (Object.keys(pendingPatchRef.current).length > 0) {
        const remaining = pendingPatchRef.current;
        pendingPatchRef.current = {};
        void onUpdateProject(projectIdRef.current, remaining).catch(() => {});
      }
    };
  }, [onUpdateProject]);

  const queuePatch = (patch: ProjectUpdatePatch) => {
    pendingPatchRef.current = {
      ...pendingPatchRef.current,
      ...patch,
      ...(patch.settings
        ? {
            settings: {
              ...pendingPatchRef.current.settings,
              ...patch.settings
            }
          }
        : {})
    };
    setSaveState('saving');

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      void flushPendingChanges();
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  const activePreset =
    presets.find((item) => item.id === draftPresetId) ?? presets[0];

  const ffmpegReady =
    toolsStatus.find((t) => t.id === 'ffmpeg')?.state === 'installed';
  const whisperReady =
    toolsStatus.find((t) => t.id === 'whisper-engine')?.state === 'installed' &&
    toolsStatus.find((t) => t.id === 'whisper-model')?.state === 'installed';
  const aiSkillsReady =
    toolsStatus.find((t) => t.id === 'ai-agents')?.state === 'installed';
  const installedCount = toolsStatus.filter((t) => t.state === 'installed').length;
  const totalToolsCount = toolsStatus.length || 5;

  const appendClipFromFilePath = async (filePath: string) => {
    const bridge = window.lumacut;
    if (!bridge) {
      return;
    }
    let meta: VideoMetadata | null = null;
    try {
      meta = await bridge.probeVideo(filePath);
    } catch {
      // ffprobe may not be ready
    }
    const newClip: SourceClip = {
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      path: filePath,
      fileName: filePath.split(/[\\/]/).pop() ?? filePath,
      durationSeconds: meta?.durationSeconds ?? 0,
      width: meta?.width ?? 1080,
      height: meta?.height ?? 1920,
      hasAudio: meta?.hasAudio ?? true,
      orientation: meta?.orientation ?? 'vertical',
      enabled: true
    };
    setWorkspace((prev) => ({
      ...prev,
      clips: [...prev.clips, newClip],
      assembledVideoPath: null,
      assembledSignature: null
    }));
    setDraftSourcePath((prev) => prev ?? filePath);
    setSilenceAnalysis(null);
    setTranscript(null);
    setTranscriptDraftText('');
    setEngineError(null);
    setEngineWarning(null);
    if (!project.localSourcePath && workspace.clips.length === 0) {
      queuePatch({ localSourcePath: filePath });
    }
  };

  const applyScannedFolder = (
    folderPath: string,
    scannedClips: SourceClip[],
    preserveExistingOrder = false
  ) => {
    setWorkspace((prev) => {
      let nextClips = scannedClips;
      if (preserveExistingOrder && prev.clips.length > 0) {
        const scannedByPath = new Map(scannedClips.map((c) => [c.path, c]));
        const kept: SourceClip[] = [];
        for (const old of prev.clips) {
          const fresh = scannedByPath.get(old.path);
          if (fresh) {
            kept.push({ ...fresh, id: old.id, enabled: old.enabled });
            scannedByPath.delete(old.path);
          }
        }
        nextClips = [...kept, ...Array.from(scannedByPath.values())];
      }
      return {
        ...prev,
        rawFolderPath: folderPath,
        clips: nextClips,
        assembledVideoPath: null,
        assembledSignature: null
      };
    });

    if (scannedClips.length > 0) {
      setDraftSourcePath(scannedClips[0].path);
    }
    setSilenceAnalysis(null);
    setTranscript(null);
    setTranscriptDraftText('');
    setEngineError(null);
    setEngineWarning(null);
    queuePatch({ localSourcePath: folderPath });
  };

  const handlePickSourceFolder = async () => {
    const bridge = window.lumacut;
    if (!bridge) {
      return;
    }
    const chosenFolder = await bridge.pickSourceFolder();
    if (!chosenFolder) {
      return;
    }
    setIsScanningFolder(true);
    setEngineError(null);
    try {
      const scan = await bridge.scanVideoFolder(chosenFolder);
      applyScannedFolder(scan.folderPath, scan.clips, false);
      if (scan.clips.length === 0) {
        setEngineWarning(
          'La carpeta seleccionada no contiene videos (.mp4, .mov, .mkv, .webm).'
        );
      }
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsScanningFolder(false);
    }
  };

  const handleRefreshFolder = async () => {
    const bridge = window.lumacut;
    if (!bridge || !workspace.rawFolderPath) {
      return;
    }
    setIsScanningFolder(true);
    setEngineError(null);
    try {
      const scan = await bridge.scanVideoFolder(workspace.rawFolderPath);
      applyScannedFolder(scan.folderPath, scan.clips, true);
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsScanningFolder(false);
    }
  };

  const handlePickSourceVideo = async () => {
    const bridge = window.lumacut;
    if (!bridge) {
      return;
    }
    const chosen = await bridge.pickVideoFile();
    if (chosen) {
      await appendClipFromFilePath(chosen);
    }
  };

  const handleDropSource = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingSource(false);
    const bridge = window.lumacut;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (!bridge || files.length === 0) {
      return;
    }

    for (const file of files) {
      const localPath = bridge.getPathForFile(file);
      if (!localPath) {
        continue;
      }
      try {
        const inspection = await bridge.inspectSourcePath(localPath);
        if (inspection.kind === 'folder') {
          const scan = await bridge.scanVideoFolder(inspection.path);
          applyScannedFolder(scan.folderPath, scan.clips, false);
          return;
        }
        if (inspection.kind === 'file') {
          await appendClipFromFilePath(inspection.path);
        }
      } catch {
        // ignore invalid drop entry
      }
    }
  };

  const handleMoveClip = (index: number, delta: -1 | 1) => {
    setWorkspace((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.clips.length) {
        return prev;
      }
      const next = [...prev.clips];
      [next[index], next[target]] = [next[target], next[index]];
      return {
        ...prev,
        clips: next,
        assembledVideoPath: null,
        assembledSignature: null
      };
    });
  };

  const handleToggleClip = (clipId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      clips: prev.clips.map((c) =>
        c.id === clipId ? { ...c, enabled: !c.enabled } : c
      ),
      assembledVideoPath: null,
      assembledSignature: null
    }));
  };

  const handleRemoveClip = (clipId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      clips: prev.clips.filter((c) => c.id !== clipId),
      assembledVideoPath: null,
      assembledSignature: null
    }));
  };

  const handleAnalyzeAndTranscribe = async (pacingOverride?: CutPacing) => {
    const bridge = window.lumacut;
    const activeClips = workspace.clips.filter((c) => c.enabled);
    const fallbackInput = effectivePreviewSourcePath;
    if (!bridge || (!fallbackInput && activeClips.length === 0)) {
      return;
    }

    setEngineError(null);
    setEngineWarning(null);
    setIsAnalyzingSource(true);

    try {
      const result = await bridge.analyzeAndTranscribe({
        projectId: project.id,
        inputPath: fallbackInput ?? activeClips[0].path,
        pacing: pacingOverride ?? draftCutPacing,
        clips: activeClips,
        aspectRatio: draftAspectRatio,
        reframeMode: draftReframeMode,
        existingSignature: workspace.assembledSignature,
        graphicsIntensity: workspace.reactiveGraphics.intensity
      });

      setDraftSourcePath(result.effectiveSourcePath);
      setVideoMetadata(result.metadata);
      setSilenceAnalysis(result.silenceAnalysis);
      setWorkspace((prev) => ({
        ...prev,
        assembledVideoPath:
          activeClips.length >= 2 ? result.effectiveSourcePath : null,
        assembledSignature: result.assembledSignature,
        reactiveGraphics: {
          ...prev.reactiveGraphics,
          cues:
            result.graphicCues.length > 0
              ? result.graphicCues
              : prev.reactiveGraphics.cues
        }
      }));

      if (result.transcript) {
        setTranscript(result.transcript);
        setTranscriptDraftText(
          result.transcript.words.map((w) => w.word).join(' ')
        );
      }
      if (result.warningMessage) {
        setEngineWarning(result.warningMessage);
      }
      if (result.transcriptPath) {
        queuePatch({ localTranscriptPath: result.transcriptPath });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('TASK_CANCELLED')) {
        setEngineError(msg);
      }
    } finally {
      setIsAnalyzingSource(false);
    }
  };

  const handlePickBackgroundMusic = async () => {
    const bridge = window.lumacut;
    if (!bridge) {
      return;
    }
    const chosenAudio = await bridge.pickAudioFile();
    if (!chosenAudio) {
      return;
    }
    const audioName = chosenAudio.split(/[\\/]/).pop() ?? chosenAudio;
    setWorkspace((prev) => ({
      ...prev,
      backgroundMusic: {
        ...prev.backgroundMusic,
        filePath: chosenAudio,
        fileName: audioName
      }
    }));
  };

  const handleGenerateAiGraphics = async () => {
    if (!transcript || transcript.words.length === 0) {
      setEngineError(
        'Primero analiza tus videos para generar la transcripción y los gráficos sincronizados.'
      );
      return;
    }
    setIsGeneratingGraphics(true);
    setGraphicsNotice(null);
    setEngineError(null);
    try {
      const res = await generateAiGraphicCues(
        transcript,
        draftTitle,
        draftAspectRatio,
        workspace.reactiveGraphics.intensity
      );
      setWorkspace((prev) => ({
        ...prev,
        reactiveGraphics: {
          ...prev.reactiveGraphics,
          enabled: true,
          cues: res.cues
        }
      }));
      setGraphicsNotice(
        res.source === 'firebase-ai-logic'
          ? `${res.cues.length} gráficos generados con Gemini (${res.modelUsed}).`
          : `${res.cues.length} gráficos generados según tus palabras clave.`
      );
      window.setTimeout(() => setGraphicsNotice(null), 4000);
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsGeneratingGraphics(false);
    }
  };

  const handleGenerateLocalGraphics = () => {
    if (!transcript || transcript.words.length === 0) {
      setEngineError(
        'Primero ejecuta "Procesar proyecto" para tener la transcripción.'
      );
      return;
    }
    const cues = generateLocalGraphicCues(
      transcript,
      workspace.reactiveGraphics.intensity
    );
    setWorkspace((prev) => ({
      ...prev,
      reactiveGraphics: {
        ...prev.reactiveGraphics,
        enabled: true,
        cues
      }
    }));
    setGraphicsNotice(`${cues.length} gráficos automáticos aplicados.`);
    window.setTimeout(() => setGraphicsNotice(null), 3000);
  };

  const handleAddGraphicCueHere = () => {
    const start = Number(Math.max(0, previewCurrentTime).toFixed(2));
    const end = Number((start + 2.8).toFixed(2));
    const newCue: ReactiveGraphicCue = {
      id: `manual-${Date.now()}`,
      kind: 'keyword-callout',
      start,
      end,
      badge: 'DESTACADO',
      headline: 'Punto clave del video',
      subtext: 'Gráfico interactivo',
      accentColor: 'amber',
      position: 'top',
      triggerWord: ''
    };
    setWorkspace((prev) => ({
      ...prev,
      reactiveGraphics: {
        ...prev.reactiveGraphics,
        enabled: true,
        cues: [...prev.reactiveGraphics.cues, newCue].sort(
          (a, b) => a.start - b.start
        )
      }
    }));
  };

  const handleUpdateGraphicHeadline = (cueId: string, headline: string) => {
    setWorkspace((prev) => ({
      ...prev,
      reactiveGraphics: {
        ...prev.reactiveGraphics,
        cues: prev.reactiveGraphics.cues.map((c) =>
          c.id === cueId ? { ...c, headline: headline.slice(0, 40) } : c
        )
      }
    }));
  };

  const handleRemoveGraphicCue = (cueId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      reactiveGraphics: {
        ...prev.reactiveGraphics,
        cues: prev.reactiveGraphics.cues.filter((c) => c.id !== cueId)
      }
    }));
  };

  const handleAnalyzeReference = async () => {
    const bridge = window.lumacut;
    if (!bridge) {
      return;
    }

    const refPath = await bridge.pickVideoFile();
    if (!refPath) {
      return;
    }

    setIsAnalyzingRef(true);
    setEngineError(null);
    try {
      const refInfo = await bridge.analyzeReferenceVideo(refPath);
      setReferenceResult(refInfo);
      setDraftAspectRatio(refInfo.aspectRatio);
      setDraftCutPacing(refInfo.recommendedPacing);
      queuePatch({
        aspectRatio: refInfo.aspectRatio,
        settings: {
          reframeMode: draftReframeMode,
          cutPacing: refInfo.recommendedPacing,
          dynamicZoom: draftDynamicZoom,
          sfxIntensity: draftSfxIntensity
        }
      });
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsAnalyzingRef(false);
    }
  };

  const handleSaveTranscriptEdits = async () => {
    const bridge = window.lumacut;
    if (!bridge || !transcript) {
      return;
    }

    const editedTokens = transcriptDraftText.trim().split(/\s+/).filter(Boolean);
    if (editedTokens.length === 0) {
      return;
    }

    try {
      const updatedWords = transcript.words.map((orig, idx) => ({
        ...orig,
        word: editedTokens[idx] ?? orig.word
      }));

      const nextDoc: TranscriptDocument = {
        ...transcript,
        words: updatedWords
      };
      setTranscript(nextDoc);
      const savedPath = await bridge.saveTranscriptFile(project.id, nextDoc);
      queuePatch({ localTranscriptPath: savedPath });
      setPresetSavedFeedback('Subtítulos actualizados en transcript.json');
      window.setTimeout(() => setPresetSavedFeedback(null), 2500);
    } catch (err) {
      setEngineError(
        err instanceof Error ? err.message : 'No se pudo guardar transcript.json'
      );
    }
  };

  const buildCurrentStylePresetFile = (): StylePresetFile => ({
    version: 1,
    presetId: draftPresetId,
    cutPacing: draftCutPacing,
    reframeMode: draftReframeMode,
    dynamicZoom: draftDynamicZoom,
    sfxIntensity: draftSfxIntensity,
    audioEnhance: workspace.audioEnhance,
    graphicsIntensity: workspace.reactiveGraphics.intensity
  });

  const handleSaveStylePreset = async () => {
    try {
      const styleFile = buildCurrentStylePresetFile();
      let localPresetPath: string | null = null;
      if (window.lumacut) {
        localPresetPath = await window.lumacut.saveStylePresetFile(
          project.id,
          styleFile
        );
        queuePatch({ localStylePresetPath: localPresetPath });
      }

      await saveUserStylePreset(
        user,
        `${draftTitle.trim() || 'Estilo'} (${activePreset.name})`,
        draftPresetId,
        styleFile
      );

      setPresetSavedFeedback('Preset guardado en style-preset.json y en tu cuenta.');
      window.setTimeout(() => setPresetSavedFeedback(null), 3000);
    } catch (err) {
      setEngineError(
        err instanceof Error ? err.message : 'No se pudo guardar el preset.'
      );
    }
  };

  const handleApplyAiReview = async (review: AiEditorialReview) => {
    const nextPresetId = review.stylist.recommendedPresetId;
    const nextReframe = review.stylist.recommendedReframeMode;
    const nextPacing = review.retention.recommendedPacing;
    const nextZoom = review.retention.recommendedDynamicZoom;
    const nextSfx = review.finalQa.recommendedSfxIntensity;

    setDraftPresetId(nextPresetId);
    setDraftReframeMode(nextReframe);
    setDraftCutPacing(nextPacing);
    setDraftDynamicZoom(nextZoom);
    setDraftSfxIntensity(nextSfx);

    let localTranscriptPath = project.localTranscriptPath;
    if (transcript && review.stylist.wordCorrections.length > 0) {
      const updatedWords = [...transcript.words];
      for (const corr of review.stylist.wordCorrections) {
        if (corr.index >= 0 && corr.index < updatedWords.length) {
          updatedWords[corr.index] = {
            ...updatedWords[corr.index],
            word: corr.correctedWord.trim()
          };
        }
      }
      const nextTranscript: TranscriptDocument = {
        ...transcript,
        words: updatedWords
      };
      setTranscript(nextTranscript);
      setTranscriptDraftText(updatedWords.map((w) => w.word).join(' '));
      if (window.lumacut) {
        localTranscriptPath = await window.lumacut.saveTranscriptFile(
          project.id,
          nextTranscript
        );
      }
    }

    const nextStyleFile: StylePresetFile = {
      version: 1,
      presetId: nextPresetId,
      cutPacing: nextPacing,
      reframeMode: nextReframe,
      dynamicZoom: nextZoom,
      sfxIntensity: nextSfx
    };

    let localStylePresetPath = project.localStylePresetPath;
    if (window.lumacut) {
      localStylePresetPath = await window.lumacut.saveStylePresetFile(
        project.id,
        nextStyleFile
      );
    }

    await onUpdateProject(project.id, {
      presetId: nextPresetId,
      ...(localTranscriptPath ? { localTranscriptPath } : {}),
      ...(localStylePresetPath ? { localStylePresetPath } : {}),
      settings: {
        reframeMode: nextReframe,
        cutPacing: nextPacing,
        dynamicZoom: nextZoom,
        sfxIntensity: nextSfx
      }
    });

    setPresetSavedFeedback('Guía profesional de los 3 Agentes IA aplicada.');
    window.setTimeout(() => setPresetSavedFeedback(null), 3500);
  };

  const handleExportMp4 = async () => {
    const bridge = window.lumacut;
    if (!bridge) {
      return;
    }
    const activeClips = workspace.clips.filter((c) => c.enabled);
    const fallbackInput = effectivePreviewSourcePath ?? draftSourcePath;
    if (!fallbackInput && activeClips.length === 0) {
      setEngineError(
        'Primero selecciona la carpeta o agrega al menos un video crudo.'
      );
      return;
    }
    if (!ffmpegReady) {
      setToolsDialogOpen(true);
      return;
    }

    const savePath = await bridge.pickExportPath(
      `${draftTitle || 'FWS-Video'}-${draftAspectRatio.replace(':', 'x')}`
    );
    if (!savePath) {
      return;
    }

    setEngineError(null);
    setIsExporting(true);

    try {
      const styleFilePath = await bridge.saveStylePresetFile(
        project.id,
        buildCurrentStylePresetFile()
      );
      await bridge.saveProjectWorkspace(project.id, workspace);

      const result = await bridge.exportMp4({
        projectId: project.id,
        inputPath: fallbackInput ?? activeClips[0].path,
        outputPath: savePath,
        aspectRatio: draftAspectRatio,
        reframeMode: draftReframeMode,
        cutPacing: draftCutPacing,
        dynamicZoom: draftDynamicZoom,
        sfxIntensity: draftSfxIntensity,
        presetId: draftPresetId,
        segments: silenceAnalysis?.segments,
        transcript,
        clips: activeClips,
        audioEnhance: workspace.audioEnhance,
        backgroundMusic: workspace.backgroundMusic,
        reactiveGraphics: workspace.reactiveGraphics
      });

      setExportedPath(result.outputPath);
      await onUpdateProject(project.id, {
        status: 'exported',
        localOutputPath: result.outputPath,
        localStylePresetPath: styleFilePath
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('TASK_CANCELLED')) {
        setEngineError(msg);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleBackClick = async () => {
    await flushPendingChanges();
    if (window.lumacut && workspaceLoadedForId === project.id) {
      await window.lumacut
        .saveProjectWorkspace(project.id, workspace)
        .catch(() => {});
    }
    onBack();
  };

  const folderName = workspace.rawFolderPath
    ? workspace.rawFolderPath.split(/[\\/]/).filter(Boolean).pop() ??
      workspace.rawFolderPath
    : null;
  const totalClipsDuration = Number(
    enabledClips.reduce((acc, c) => acc + c.durationSeconds, 0).toFixed(1)
  );
  const step1Done = enabledClips.length > 0 || Boolean(effectivePreviewSourcePath);
  const step2Done = Boolean(transcript && transcript.words.length > 0);
  const step3Done =
    workspace.audioEnhance !== 'off' || Boolean(workspace.backgroundMusic.filePath);
  const step4Done =
    workspace.reactiveGraphics.enabled &&
    workspace.reactiveGraphics.cues.length > 0;

  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <header className="border-b border-border-subtle bg-surface/65 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={() => void handleBackClick()}
              className="inline-flex items-center gap-2 rounded-2xl border border-border-subtle bg-canvas px-3.5 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-brand-lavender/50"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Tus Proyectos
            </button>
            <BrandLogo compact />

            <input
              type="text"
              value={draftTitle}
              maxLength={120}
              aria-label="Título del proyecto"
              onChange={(e) => {
                setDraftTitle(e.target.value);
                queuePatch({ title: e.target.value.trim() || 'Sin título' });
              }}
              className="w-48 rounded-xl border border-transparent bg-transparent px-2.5 py-1 text-base font-bold text-text-primary transition-colors hover:border-border-subtle focus:border-brand-lavender focus:bg-canvas sm:w-64"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="hidden text-xs text-text-secondary md:inline">
              Carpeta · Cortes · Subtítulos · Audio y Gráficos
            </span>

            {(!ffmpegReady || !whisperReady || !aiSkillsReady) && window.lumacut && (
              <button
                type="button"
                onClick={() => setToolsDialogOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-brand-lavender/40 bg-brand-violet/20 px-3 py-1 text-xs font-semibold text-brand-lavender hover:bg-brand-violet/35"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Herramientas ({installedCount}/{totalToolsCount})
              </button>
            )}

            <button
              type="button"
              onClick={() => setAiDialogOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-brand-lavender/50 bg-surface-elevated px-3.5 py-1.5 text-xs font-semibold text-brand-lavender transition-colors hover:bg-brand-violet/25"
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              Guía IA (3 Agentes)
            </button>

            {saveState === 'error' ? (
              <button
                type="button"
                onClick={() => void flushPendingChanges()}
                className="inline-flex items-center gap-1.5 rounded-full border border-accent-amber/40 bg-surface px-3 py-1 text-xs font-medium text-accent-amber"
              >
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Reintentar guardado
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-3 py-1 text-xs text-text-secondary">
                <Check className="h-3.5 w-3.5 text-brand-lavender" aria-hidden="true" />
                {saveState === 'saving' ? 'Guardando…' : 'Guardado'}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-6">
        {engineError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border border-accent-amber/40 bg-surface px-4 py-3 text-xs text-accent-amber"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {engineError}
            </span>
            <button
              type="button"
              onClick={() => setEngineError(null)}
              className="text-text-secondary hover:text-text-primary"
            >
              Cerrar
            </button>
          </div>
        )}

        {engineWarning && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-lavender/30 bg-surface px-4 py-3 text-xs text-text-secondary"
          >
            <span>{engineWarning}</span>
            <button
              type="button"
              onClick={() => setToolsDialogOpen(true)}
              className="font-semibold text-brand-lavender hover:underline"
            >
              Abrir instalador de herramientas
            </button>
          </div>
        )}

        {/* Barra de flujo secuencial en 4 pasos */}
        <nav
          aria-label="Flujo de edición"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {(
            [
              { n: 1, label: 'Carpeta y Cortes', done: step1Done && Boolean(silenceAnalysis) },
              { n: 2, label: 'Subtítulos', done: step2Done },
              { n: 3, label: 'Audio y Música', done: step3Done },
              { n: 4, label: 'Gráficos en Vivo', done: step4Done }
            ] as const
          ).map((step) => (
            <div
              key={step.n}
              className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs ${
                step.done
                  ? 'border-brand-lavender/45 bg-surface-elevated text-text-primary'
                  : 'border-border-subtle bg-surface text-text-secondary'
              }`}
            >
              <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  step.done
                    ? 'bg-brand-violet text-text-primary'
                    : 'bg-canvas text-text-secondary'
                }`}
              >
                {step.done ? <Check className="h-3 w-3" aria-hidden="true" /> : step.n}
              </span>
              <span className="truncate font-semibold">{step.label}</span>
            </div>
          ))}
        </nav>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* COLUMNA IZQUIERDA: Carpeta de tomas crudas y formato */}
          <section
            aria-label="Material y formato"
            className="flex flex-col gap-4 lg:col-span-3"
          >
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingSource(true);
              }}
              onDragLeave={() => setIsDraggingSource(false)}
              onDrop={(e) => void handleDropSource(e)}
              className={`flex flex-col gap-3 rounded-2xl border p-4 transition-colors ${
                isDraggingSource
                  ? 'border-brand-lavender bg-surface-elevated'
                  : 'border-border-subtle bg-surface'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-text-primary">
                  Carpeta de videos crudos
                </h2>
                <Film className="h-4 w-4 text-brand-lavender" aria-hidden="true" />
              </div>

              <button
                type="button"
                disabled={!window.lumacut || isScanningFolder}
                onClick={() => void handlePickSourceFolder()}
                className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border-subtle bg-canvas/80 px-3 py-4 text-center transition-colors hover:border-brand-lavender/50 disabled:opacity-60"
              >
                <Upload className="h-5 w-5 text-brand-lavender" aria-hidden="true" />
                <span className="line-clamp-2 w-full text-xs font-semibold text-text-primary">
                  {isScanningFolder
                    ? 'Leyendo carpeta…'
                    : folderName
                      ? folderName
                      : 'Elegir carpeta del proyecto'}
                </span>
                <span className="text-[11px] text-text-secondary">
                  {enabledClips.length > 0
                    ? `${enabledClips.length} ${
                        enabledClips.length === 1 ? 'clip' : 'clips'
                      } · ${totalClipsDuration}s totales`
                    : 'Deja tus clips ahí o arrastra la carpeta aquí'}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!window.lumacut}
                  onClick={() => void handlePickSourceVideo()}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-text-primary hover:border-brand-lavender/50 disabled:opacity-50"
                >
                  <Plus className="h-3 w-3 text-brand-lavender" aria-hidden="true" />
                  Agregar clip
                </button>
                <button
                  type="button"
                  disabled={!window.lumacut || !workspace.rawFolderPath || isScanningFolder}
                  onClick={() => void handleRefreshFolder()}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-text-secondary hover:border-brand-lavender/50 hover:text-text-primary disabled:opacity-45"
                >
                  <RefreshCw className="h-3 w-3 text-brand-lavender" aria-hidden="true" />
                  Actualizar
                </button>
              </div>

              {workspace.clips.length > 0 && (
                <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-0.5">
                  {workspace.clips.map((clip, idx) => (
                    <div
                      key={clip.id}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] transition-colors ${
                        clip.enabled
                          ? 'border-border-subtle bg-canvas text-text-primary'
                          : 'border-border-subtle/50 bg-canvas/40 text-text-secondary opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={clip.enabled}
                        onChange={() => handleToggleClip(clip.id)}
                        aria-label={`Incluir ${clip.fileName}`}
                        className="h-3.5 w-3.5 shrink-0 accent-brand-violet"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">
                          {idx + 1}. {clip.fileName}
                        </p>
                        <p className="text-[10px] text-text-secondary">
                          {clip.durationSeconds > 0
                            ? `${clip.durationSeconds.toFixed(1)}s`
                            : 'Listo'}{' '}
                          · {clip.width}×{clip.height}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveClip(idx, -1)}
                          aria-label="Subir clip"
                          className="rounded p-1 text-text-secondary hover:bg-surface hover:text-text-primary disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === workspace.clips.length - 1}
                          onClick={() => handleMoveClip(idx, 1)}
                          aria-label="Bajar clip"
                          className="rounded p-1 text-text-secondary hover:bg-surface hover:text-text-primary disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveClip(clip.id)}
                          aria-label={`Quitar ${clip.fileName}`}
                          className="rounded p-1 text-text-secondary hover:bg-surface hover:text-accent-amber"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(enabledClips.length > 0 || effectivePreviewSourcePath) && (
                <button
                  type="button"
                  disabled={isAnalyzingSource || !ffmpegReady}
                  onClick={() => void handleAnalyzeAndTranscribe()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-violet px-3.5 py-2.5 text-xs font-semibold text-text-primary transition-colors hover:bg-brand-indigo disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {isAnalyzingSource
                      ? 'Procesando clips…'
                      : whisperReady
                        ? 'Procesar: Cortes + Subtítulos + Gráficos'
                        : 'Detectar auto-cortes'}
                  </span>
                </button>
              )}

              {isAnalyzingSource && engineProgress && (
                <div className="flex flex-col gap-1.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      className="h-full rounded-full bg-brand-lavender transition-all duration-150"
                      style={{ width: `${Math.max(6, engineProgress.progressPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-text-secondary">
                    <span className="truncate">{engineProgress.message}</span>
                    <button
                      type="button"
                      onClick={() => void window.lumacut?.cancelEngineTask(project.id)}
                      className="text-brand-lavender hover:underline"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Formato 9:16 vs 16:9 */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-border-subtle bg-surface p-4">
              <span className="text-xs font-semibold text-text-primary">
                Formato de salida
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDraftAspectRatio('9:16');
                    queuePatch({ aspectRatio: '9:16' });
                  }}
                  aria-pressed={draftAspectRatio === '9:16'}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold transition-colors ${
                    draftAspectRatio === '9:16'
                      ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                      : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5 text-brand-lavender" aria-hidden="true" />
                  9:16
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftAspectRatio('16:9');
                    queuePatch({ aspectRatio: '16:9' });
                  }}
                  aria-pressed={draftAspectRatio === '16:9'}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold transition-colors ${
                    draftAspectRatio === '16:9'
                      ? 'border-brand-lavender bg-brand-indigo/30 text-text-primary'
                      : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5 text-brand-lavender" aria-hidden="true" />
                  16:9
                </button>
              </div>
            </div>

            {/* Video de referencia opcional */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-border-subtle bg-surface p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">
                  Video de referencia (opcional)
                </span>
                <Wand2 className="h-3.5 w-3.5 text-brand-lavender" aria-hidden="true" />
              </div>
              <p className="text-[11px] leading-relaxed text-text-secondary">
                Clona automáticamente el formato y ritmo de cortes de un video viral que
                te guste.
              </p>
              <button
                type="button"
                disabled={!window.lumacut || !ffmpegReady || isAnalyzingRef}
                onClick={() => void handleAnalyzeReference()}
                className="rounded-xl border border-border-subtle bg-canvas px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-brand-lavender/50 disabled:opacity-50"
              >
                {isAnalyzingRef ? 'Analizando ritmo…' : 'Clonar estilo de referencia'}
              </button>
              {referenceResult && (
                <p className="text-[11px] text-brand-lavender">
                  Clonado: {referenceResult.aspectRatio} · ritmo{' '}
                  {referenceResult.recommendedPacing} (~
                  {referenceResult.estimatedCutsPerMinute} cortes/min)
                </p>
              )}
            </div>

            {/* Corrección rápida de texto transcrito */}
            {transcript && transcript.words.length > 0 && (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-border-subtle bg-surface p-4">
                <span className="text-xs font-semibold text-text-primary">
                  Subtítulos detectados ({transcript.words.length} palabras)
                </span>
                <textarea
                  rows={4}
                  value={transcriptDraftText}
                  onChange={(e) => setTranscriptDraftText(e.target.value)}
                  aria-label="Editar texto de subtítulos"
                  className="w-full rounded-xl border border-border-subtle bg-canvas p-2.5 text-xs leading-relaxed text-text-primary"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveTranscriptEdits()}
                  className="rounded-xl border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-semibold text-brand-lavender hover:border-brand-lavender/50"
                >
                  Guardar corrección en transcript.json
                </button>
              </div>
            )}
          </section>

          {/* COLUMNA CENTRO: Vista Previa en Vivo */}
          <section className="flex flex-col gap-3 lg:col-span-5">
            <LiveVideoPreview
              videoUrl={mediaUrl}
              musicUrl={musicUrl}
              aspectRatio={draftAspectRatio}
              reframeMode={draftReframeMode}
              dynamicZoom={draftDynamicZoom}
              audioEnhance={workspace.audioEnhance}
              backgroundMusic={workspace.backgroundMusic}
              reactiveGraphics={workspace.reactiveGraphics}
              activePreset={activePreset}
              transcript={transcript}
              speechSegments={silenceAnalysis?.segments ?? EMPTY_SEGMENTS}
              previewJumpCuts={previewJumpCuts}
              onToggleJumpCuts={setPreviewJumpCuts}
              seekRequest={seekRequest}
              onCurrentTimeChange={setPreviewCurrentTime}
            />

            {silenceAnalysis && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-surface px-4 py-3 text-xs">
                <span className="inline-flex items-center gap-2 text-text-primary">
                  <Scissors className="h-3.5 w-3.5 text-brand-lavender" aria-hidden="true" />
                  Se quitaron{' '}
                  <strong>{silenceAnalysis.removedSilenceSeconds}s</strong> de silencios
                </span>
                <span className="text-text-secondary">
                  {silenceAnalysis.segments.length} bloques · Duración final{' '}
                  <strong className="text-text-primary">
                    {silenceAnalysis.resultingDurationSeconds}s
                  </strong>
                </span>
              </div>
            )}
          </section>

          {/* COLUMNA DERECHA: Controles Simples y Exportar MP4 */}
          <aside
            aria-label="Controles simples"
            className="flex flex-col gap-4 lg:col-span-4"
          >
            <div className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-text-primary">
                  Estilo de subtítulos
                </h2>
                <span className="text-[11px] text-brand-lavender">4 presets</span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                {presets.map((preset) => (
                  <SubtitlePresetCard
                    key={preset.id}
                    preset={preset}
                    selected={preset.id === activePreset.id}
                    onSelect={(id) => {
                      setDraftPresetId(id);
                      queuePatch({ presetId: id });
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Volume2 className="h-4 w-4 text-brand-lavender" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-text-primary">
                    Audio y Música
                  </h2>
                </div>
                <span className="text-[11px] text-brand-lavender">Paso 3</span>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-text-secondary">
                  Mejora automática de voz
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'off', label: 'Original' },
                      { id: 'clean-voice', label: 'Voz Limpia' },
                      { id: 'studio-podcast', label: 'Estudio Pro' }
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setWorkspace((prev) => ({
                          ...prev,
                          audioEnhance: item.id as AudioEnhancePreset
                        }))
                      }
                      aria-pressed={workspace.audioEnhance === item.id}
                      className={`rounded-xl border py-2 text-[11px] font-semibold transition-colors ${
                        workspace.audioEnhance === item.id
                          ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                          : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border-subtle bg-canvas/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                    <Music className="h-3.5 w-3.5 text-brand-lavender" aria-hidden="true" />
                    Canción de fondo
                  </span>
                  {workspace.backgroundMusic.filePath && (
                    <button
                      type="button"
                      onClick={() =>
                        setWorkspace((prev) => ({
                          ...prev,
                          backgroundMusic: {
                            ...prev.backgroundMusic,
                            filePath: null,
                            fileName: null
                          }
                        }))
                      }
                      className="text-[11px] text-text-secondary hover:text-accent-amber"
                    >
                      Quitar
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!window.lumacut}
                  onClick={() => void handlePickBackgroundMusic()}
                  className="truncate rounded-xl border border-dashed border-border-subtle bg-canvas px-3 py-2 text-left text-xs font-semibold text-text-primary transition-colors hover:border-brand-lavender/50 disabled:opacity-50"
                >
                  {workspace.backgroundMusic.fileName ??
                    'Elegir canción (MP3, WAV, M4A)…'}
                </button>

                {workspace.backgroundMusic.filePath && (
                  <div className="flex flex-col gap-2 pt-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-text-secondary">
                        Volumen: {workspace.backgroundMusic.volumePct}%
                      </span>
                      <input
                        type="range"
                        min={2}
                        max={60}
                        step={1}
                        value={workspace.backgroundMusic.volumePct}
                        aria-label="Volumen de la canción de fondo"
                        onChange={(e) => {
                          const nextVol = Number.parseInt(e.target.value, 10);
                          setWorkspace((prev) => ({
                            ...prev,
                            backgroundMusic: {
                              ...prev.backgroundMusic,
                              volumePct: Number.isFinite(nextVol) ? nextVol : 18
                            }
                          }));
                        }}
                        className="w-32 accent-brand-lavender"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-text-secondary">Inicio canción (seg)</span>
                      <input
                        type="number"
                        min={0}
                        max={600}
                        step={1}
                        value={workspace.backgroundMusic.startOffsetSeconds}
                        aria-label="Segundo inicial de la canción"
                        onChange={(e) => {
                          const val = Math.max(
                            0,
                            Number.parseInt(e.target.value || '0', 10) || 0
                          );
                          setWorkspace((prev) => ({
                            ...prev,
                            backgroundMusic: {
                              ...prev.backgroundMusic,
                              startOffsetSeconds: val
                            }
                          }));
                        }}
                        className="w-20 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-right text-xs text-text-primary"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-text-secondary">
                        Bajar música al hablar
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={workspace.backgroundMusic.autoDucking}
                        onClick={() =>
                          setWorkspace((prev) => ({
                            ...prev,
                            backgroundMusic: {
                              ...prev.backgroundMusic,
                              autoDucking: !prev.backgroundMusic.autoDucking
                            }
                          }))
                        }
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                          workspace.backgroundMusic.autoDucking
                            ? 'border-brand-lavender bg-brand-violet text-text-primary'
                            : 'border-border-subtle bg-surface text-text-secondary'
                        }`}
                      >
                        {workspace.backgroundMusic.autoDucking ? 'Sí' : 'No'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-brand-lavender" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-text-primary">
                    Gráficos en Tiempo Real
                  </h2>
                </div>
                <span className="text-[11px] text-brand-lavender">Paso 4</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  role="switch"
                  aria-checked={workspace.reactiveGraphics.enabled}
                  onClick={() =>
                    setWorkspace((prev) => ({
                      ...prev,
                      reactiveGraphics: {
                        ...prev.reactiveGraphics,
                        enabled: !prev.reactiveGraphics.enabled
                      }
                    }))
                  }
                  className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    workspace.reactiveGraphics.enabled
                      ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                      : 'border-border-subtle bg-canvas text-text-secondary'
                  }`}
                >
                  Tarjetas IA: {workspace.reactiveGraphics.enabled ? 'Sí' : 'No'}
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={workspace.reactiveGraphics.showVoiceWave}
                  onClick={() =>
                    setWorkspace((prev) => ({
                      ...prev,
                      reactiveGraphics: {
                        ...prev.reactiveGraphics,
                        showVoiceWave: !prev.reactiveGraphics.showVoiceWave
                      }
                    }))
                  }
                  className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    workspace.reactiveGraphics.showVoiceWave
                      ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                      : 'border-border-subtle bg-canvas text-text-secondary'
                  }`}
                >
                  Onda de voz: {workspace.reactiveGraphics.showVoiceWave ? 'Sí' : 'No'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'subtle', label: 'Sutil' },
                    { id: 'dynamic', label: 'Dinámico' },
                    { id: 'viral', label: 'Viral' }
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      setWorkspace((prev) => ({
                        ...prev,
                        reactiveGraphics: {
                          ...prev.reactiveGraphics,
                          intensity: item.id as GraphicIntensity
                        }
                      }))
                    }
                    aria-pressed={workspace.reactiveGraphics.intensity === item.id}
                    className={`rounded-xl border py-1.5 text-[11px] font-semibold transition-colors ${
                      workspace.reactiveGraphics.intensity === item.id
                        ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                        : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={isGeneratingGraphics || !transcript}
                  onClick={() => void handleGenerateAiGraphics()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-violet px-2.5 py-2 text-[11px] font-semibold text-text-primary transition-colors hover:bg-brand-indigo disabled:opacity-50"
                >
                  <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                  {isGeneratingGraphics ? 'Creando…' : 'Generar con Gemini'}
                </button>

                <button
                  type="button"
                  disabled={!transcript}
                  onClick={handleGenerateLocalGraphics}
                  className="rounded-xl border border-border-subtle bg-canvas px-2.5 py-2 text-[11px] font-semibold text-brand-lavender hover:border-brand-lavender/50 disabled:opacity-45"
                >
                  Auto
                </button>

                <button
                  type="button"
                  disabled={!effectivePreviewSourcePath}
                  onClick={handleAddGraphicCueHere}
                  className="rounded-xl border border-border-subtle bg-canvas px-2.5 py-2 text-[11px] font-semibold text-text-primary hover:border-brand-lavender/50 disabled:opacity-45"
                >
                  + Aquí
                </button>
              </div>

              {graphicsNotice && (
                <p className="text-[11px] text-brand-lavender">{graphicsNotice}</p>
              )}

              {workspace.reactiveGraphics.cues.length > 0 && (
                <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto pr-0.5">
                  {workspace.reactiveGraphics.cues.map((cue) => (
                    <div
                      key={cue.id}
                      className="flex items-center gap-2 rounded-xl border border-border-subtle bg-canvas px-2.5 py-1.5"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSeekRequest({ time: cue.start, nonce: Date.now() })
                        }
                        title="Ir a este momento"
                        className="shrink-0 rounded-lg bg-surface px-2 py-1 text-[10px] font-bold tabular-nums text-brand-lavender hover:bg-brand-violet/30"
                      >
                        {cue.start.toFixed(1)}s
                      </button>
                      <input
                        type="text"
                        value={cue.headline}
                        maxLength={40}
                        aria-label={`Texto gráfico en ${cue.start.toFixed(1)}s`}
                        onChange={(e) =>
                          handleUpdateGraphicHeadline(cue.id, e.target.value)
                        }
                        className="min-w-0 flex-1 bg-transparent text-xs font-medium text-text-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveGraphicCue(cue.id)}
                        aria-label="Eliminar gráfico"
                        className="shrink-0 rounded p-1 text-text-secondary hover:text-accent-amber"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface p-4">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-brand-lavender" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-text-primary">
                  Controles Simples
                </h2>
              </div>

              {/* Ritmo de cortes */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-text-secondary">Ritmo de cortes</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'smooth', label: 'Suave' },
                      { id: 'viral', label: 'Viral' },
                      { id: 'fast', label: 'Rápido' }
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setDraftCutPacing(item.id);
                        queuePatch({
                          settings: {
                            reframeMode: draftReframeMode,
                            cutPacing: item.id,
                            dynamicZoom: draftDynamicZoom,
                            sfxIntensity: draftSfxIntensity
                          }
                        });
                      }}
                      aria-pressed={draftCutPacing === item.id}
                      className={`rounded-xl border py-2 text-xs font-semibold transition-colors ${
                        draftCutPacing === item.id
                          ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                          : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reencuadre */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-text-secondary">Reencuadre inteligente</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'fill', label: 'Rellenar pantalla' },
                      { id: 'blur-bg', label: 'Fondo difuminado' }
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setDraftReframeMode(item.id);
                        queuePatch({
                          settings: {
                            reframeMode: item.id,
                            cutPacing: draftCutPacing,
                            dynamicZoom: draftDynamicZoom,
                            sfxIntensity: draftSfxIntensity
                          }
                        });
                      }}
                      aria-pressed={draftReframeMode === item.id}
                      className={`rounded-xl border py-2 text-xs font-semibold transition-colors ${
                        draftReframeMode === item.id
                          ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                          : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Zoom dinámico */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-text-secondary">Zoom dinámico</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draftDynamicZoom}
                  onClick={() => {
                    const next = !draftDynamicZoom;
                    setDraftDynamicZoom(next);
                    queuePatch({
                      settings: {
                        reframeMode: draftReframeMode,
                        cutPacing: draftCutPacing,
                        dynamicZoom: next,
                        sfxIntensity: draftSfxIntensity
                      }
                    });
                  }}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    draftDynamicZoom
                      ? 'border-brand-lavender bg-brand-violet text-text-primary'
                      : 'border-border-subtle bg-canvas text-text-secondary'
                  }`}
                >
                  {draftDynamicZoom ? 'Activado' : 'Desactivado'}
                </button>
              </div>

              {/* Sonidos de impacto */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-text-secondary">Sonidos de impacto (SFX)</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'low', label: 'Bajo' },
                      { id: 'medium', label: 'Medio' },
                      { id: 'high', label: 'Alto' }
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setDraftSfxIntensity(item.id);
                        queuePatch({
                          settings: {
                            reframeMode: draftReframeMode,
                            cutPacing: draftCutPacing,
                            dynamicZoom: draftDynamicZoom,
                            sfxIntensity: item.id
                          }
                        });
                      }}
                      aria-pressed={draftSfxIntensity === item.id}
                      className={`rounded-xl border py-2 text-xs font-semibold transition-colors ${
                        draftSfxIntensity === item.id
                          ? 'border-brand-lavender bg-brand-violet/25 text-text-primary'
                          : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setAiDialogOpen(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-brand-lavender/45 bg-brand-violet/20 px-3 py-2.5 text-xs font-semibold text-text-primary transition-colors hover:bg-brand-violet/35"
              >
                <Bot className="h-4 w-4 text-brand-lavender" aria-hidden="true" />
                Abrir Guía IA (3 Agentes)
              </button>

              <button
                type="button"
                onClick={() => void handleSaveStylePreset()}
                className="rounded-xl border border-border-subtle bg-canvas px-3 py-2 text-xs font-semibold text-brand-lavender transition-colors hover:border-brand-lavender/50"
              >
                Guardar preset (style-preset.json)
              </button>

              {presetSavedFeedback && (
                <p className="text-center text-[11px] text-brand-lavender">
                  {presetSavedFeedback}
                </p>
              )}

              {/* Exportar MP4 (10% Ámbar Dorado exclusivo) */}
              {isExporting && engineProgress ? (
                <div className="flex flex-col gap-2 rounded-2xl border border-accent-amber/40 bg-canvas p-3.5">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-accent-amber transition-all duration-150"
                      style={{ width: `${Math.max(5, engineProgress.progressPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-primary">{engineProgress.message}</span>
                    <button
                      type="button"
                      onClick={() => void window.lumacut?.cancelEngineTask(project.id)}
                      className="font-semibold text-brand-lavender hover:underline"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!window.lumacut || (!effectivePreviewSourcePath && enabledClips.length === 0)}
                  onClick={() => void handleExportMp4()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent-amber px-5 py-3.5 text-sm font-bold text-canvas transition-colors hover:bg-accent-amber-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Exportar MP4
                </button>
              )}

              {exportedPath && !isExporting && (
                <div className="flex flex-col gap-2 rounded-xl border border-accent-amber/35 bg-canvas/85 p-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-accent-amber">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Video exportado listo
                  </span>
                  <button
                    type="button"
                    onClick={() => void window.lumacut?.showItemInFolder(exportedPath)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-surface px-3 py-2 text-xs font-semibold text-text-primary hover:border-brand-lavender/50"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-brand-lavender" aria-hidden="true" />
                    Abrir carpeta del video
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      <dialog
        ref={toolsDialogRef}
        aria-labelledby={toolsDialogTitleId}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-[min(94vw,760px)] rounded-2xl border border-border-subtle bg-surface p-6 text-text-primary shadow-2xl shadow-brand-violet/20"
      >
        <div className="mb-4 flex items-center justify-between gap-4">
          <h1 id={toolsDialogTitleId} className="text-lg font-bold text-text-primary">
            Herramientas de edición local
          </h1>
          <button
            type="button"
            autoFocus
            onClick={() => toolsDialogRef.current?.close()}
            aria-label="Cerrar ventana"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border-subtle bg-canvas text-text-secondary transition-colors hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ToolsInstallerPanel alwaysExpanded />
      </dialog>

      <dialog
        ref={aiDialogRef}
        aria-labelledby={aiDialogTitleId}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-[min(94vw,860px)] rounded-2xl border border-border-subtle bg-surface p-6 text-text-primary shadow-2xl shadow-brand-violet/20"
      >
        <div className="mb-4 flex items-center justify-between gap-4">
          <h1 id={aiDialogTitleId} className="text-lg font-bold text-text-primary">
            Guía IA · 3 Agentes de Edición Profesional
          </h1>
          <button
            type="button"
            autoFocus
            onClick={() => aiDialogRef.current?.close()}
            aria-label="Cerrar ventana"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border-subtle bg-canvas text-text-secondary transition-colors hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <AiDirectorPanel
          reviewInput={{
            projectTitle: draftTitle,
            aspectRatio: draftAspectRatio,
            currentPresetId: draftPresetId,
            currentPacing: draftCutPacing,
            currentReframeMode: draftReframeMode,
            currentDynamicZoom: draftDynamicZoom,
            currentSfxIntensity: draftSfxIntensity,
            videoMetadata,
            silenceAnalysis,
            transcript
          }}
          skillsInstalled={aiSkillsReady}
          onInstallSkillsClick={() => {
            setAiDialogOpen(false);
            setToolsDialogOpen(true);
          }}
          onApplyReview={handleApplyAiReview}
        />
      </dialog>
    </div>
  );
};
