import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { InstalledToolPaths } from '../../shared/tools';
import { remapGraphicCuesToSegments } from '../graphics/cue-generator';
import { DEFAULT_SUBTITLE_PRESETS } from '../presets/default-presets';
import { getProjectWorkDir } from '../project-files';
import {
  escapeAssFilterPath,
  generateAssSubtitles
} from '../subtitles/ass-generator';
import type {
  EngineTaskResult,
  ExportMp4Options,
  ReactiveGraphicsConfig,
  SfxIntensity,
  SpeechSegment,
  TranscriptDocument
} from '../types';
import {
  assembleProjectClips,
  buildAudioEnhanceFilterChain,
  buildReframeFilterGraph,
  detectSpeechSegments,
  probeVideo,
  remapTranscriptToSegments
} from './index';

const SFX_GAIN_BY_INTENSITY: Record<SfxIntensity, number> = {
  low: 0,
  medium: 0.24,
  high: 0.42
};

export async function exportFinalMp4(
  tools: InstalledToolPaths,
  options: ExportMp4Options,
  onProgress: (pct: number, message: string) => void,
  signal?: AbortSignal
): Promise<EngineTaskResult> {
  if (!tools.ffmpeg || !tools.ffprobe) {
    throw new Error('Instala primero el Motor de Video y Audio (FFmpeg) en el Inicio.');
  }

  const workDir = getProjectWorkDir(options.projectId);
  let effectiveInputPath = options.inputPath;

  const enabledClips = (options.clips ?? []).filter(
    (c) => c.enabled && fs.existsSync(c.path)
  );
  if (enabledClips.length >= 2) {
    onProgress(5, `Preparando secuencia de ${enabledClips.length} clips…`);
    const assembled = await assembleProjectClips(
      tools.ffmpeg,
      tools.ffprobe,
      options.projectId,
      enabledClips,
      options.aspectRatio,
      options.reframeMode,
      null,
      onProgress,
      signal
    );
    effectiveInputPath = assembled.outputPath;
  } else if (enabledClips.length === 1) {
    effectiveInputPath = enabledClips[0].path;
  }

  if (!effectiveInputPath || !fs.existsSync(effectiveInputPath)) {
    throw new Error('No se encontró el archivo de video crudo en tu equipo.');
  }

  const metadata = await probeVideo(tools.ffprobe, effectiveInputPath);

  onProgress(10, 'Calculando cortes inteligentes…');
  let segments: SpeechSegment[] =
    options.segments && options.segments.length > 0 ? options.segments : [];

  if (segments.length === 0) {
    const analysis = await detectSpeechSegments(
      tools.ffmpeg,
      effectiveInputPath,
      metadata.durationSeconds,
      options.cutPacing,
      metadata.hasAudio,
      -32,
      signal
    );
    segments = analysis.segments;
  }

  // Keep filter_complex fast and safe on long videos by capping segment count if extreme
  if (segments.length > 60) {
    segments = [
      {
        start: 0,
        end: metadata.durationSeconds,
        duration: metadata.durationSeconds
      }
    ];
  }

  const totalTargetDuration = Math.max(
    0.5,
    segments.reduce((acc, s) => acc + s.duration, 0)
  );

  const preset =
    DEFAULT_SUBTITLE_PRESETS.find((p) => p.id === options.presetId) ??
    DEFAULT_SUBTITLE_PRESETS[0];

  const remappedTranscript: TranscriptDocument | null =
    options.transcript && options.transcript.words.length > 0
      ? remapTranscriptToSegments(options.transcript, segments)
      : null;

  const remappedGraphics: ReactiveGraphicsConfig | null =
    options.reactiveGraphics?.enabled
      ? {
          ...options.reactiveGraphics,
          cues: remapGraphicCuesToSegments(options.reactiveGraphics.cues, segments)
        }
      : null;

  const hasSubtitles = Boolean(
    remappedTranscript && remappedTranscript.words.length > 0
  );
  const hasGraphicOverlays = Boolean(
    remappedGraphics?.enabled &&
      (remappedGraphics.cues.length > 0 ||
        (remappedGraphics.showVoiceWave && hasSubtitles))
  );

  let assPath: string | null = null;
  if (hasSubtitles || hasGraphicOverlays) {
    assPath = path.join(workDir, 'render-subtitles.ass');
    const assContent = generateAssSubtitles(
      remappedTranscript,
      preset,
      options.aspectRatio,
      remappedGraphics
    );
    fs.writeFileSync(assPath, assContent, 'utf-8');
  }

  const filterParts: string[] = [];
  const concatInputs: string[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const applyZoom = options.dynamicZoom && i % 2 === 1;
    const zoomChain = applyZoom
      ? ',scale=trunc(iw*1.07/2)*2:trunc(ih*1.07/2)*2,crop=iw/1.07:ih/1.07'
      : '';

    filterParts.push(
      `[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(
        3
      )},setpts=PTS-STARTPTS${zoomChain}[v${i}]`
    );

    if (metadata.hasAudio) {
      filterParts.push(
        `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(
          3
        )},asetpts=PTS-STARTPTS[a${i}]`
      );
      concatInputs.push(`[v${i}][a${i}]`);
    } else {
      concatInputs.push(`[v${i}]`);
    }
  }

  const reframeInputLabel = '[v_concat]';
  const reframeOutputLabel = assPath ? '[v_reframed]' : '[v_out]';

  if (metadata.hasAudio) {
    filterParts.push(
      `${concatInputs.join('')}concat=n=${segments.length}:v=1:a=1[v_concat][a_concat]`
    );
  } else {
    filterParts.push(
      `${concatInputs.join('')}concat=n=${segments.length}:v=1:a=0[v_concat]`
    );
  }

  filterParts.push(
    buildReframeFilterGraph(
      options.aspectRatio,
      options.reframeMode,
      reframeInputLabel,
      reframeOutputLabel
    )
  );

  if (assPath) {
    const escapedAss = escapeAssFilterPath(assPath);
    filterParts.push(`[v_reframed]ass='${escapedAss}'[v_out]`);
  }

  const extraInputs: string[] = [];
  let nextInputIdx = 1;

  const musicConfig = options.backgroundMusic;
  const musicPath =
    musicConfig?.filePath && fs.existsSync(musicConfig.filePath)
      ? musicConfig.filePath
      : null;
  const musicVolumePct = Math.max(0, Math.min(100, musicConfig?.volumePct ?? 0));
  const hasMusic = Boolean(musicPath && musicVolumePct > 0);

  const sfxGain = SFX_GAIN_BY_INTENSITY[options.sfxIntensity];
  const popSfxPath = tools.sfxDir ? path.join(tools.sfxDir, 'pop.wav') : null;
  const hasSfx =
    metadata.hasAudio &&
    sfxGain > 0 &&
    segments.length > 1 &&
    popSfxPath &&
    fs.existsSync(popSfxPath);

  const mixInputs: string[] = [];

  if (metadata.hasAudio) {
    const voiceChain = buildAudioEnhanceFilterChain(
      options.audioEnhance ?? 'clean-voice'
    );
    filterParts.push(`[a_concat]${voiceChain}[a_voice_clean]`);

    if (hasMusic && musicConfig?.autoDucking) {
      filterParts.push('[a_voice_clean]asplit=2[a_voice_mix][a_voice_sc]');
      mixInputs.push('[a_voice_mix]');
    } else {
      mixInputs.push('[a_voice_clean]');
    }
  }

  if (hasMusic && musicPath && musicConfig) {
    const musicIdx = nextInputIdx++;
    const startOffset = Math.max(0, musicConfig.startOffsetSeconds || 0);
    extraInputs.push('-stream_loop', '-1');
    if (startOffset > 0) {
      extraInputs.push('-ss', startOffset.toFixed(2));
    }
    extraInputs.push('-i', musicPath);

    const fadeIn = Math.max(0, Math.min(3, musicConfig.fadeInSeconds ?? 0.8));
    const fadeOut = Math.max(0, Math.min(4, musicConfig.fadeOutSeconds ?? 1.5));
    const fadeOutStart = Math.max(0, totalTargetDuration - fadeOut).toFixed(3);
    const musicGain = Math.max(0.01, Math.min(0.85, musicVolumePct / 100)).toFixed(3);

    filterParts.push(
      `[${musicIdx}:a]atrim=0:${totalTargetDuration.toFixed(
        3
      )},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:st=0:d=${fadeIn.toFixed(
        2
      )},afade=t=out:st=${fadeOutStart}:d=${fadeOut.toFixed(2)},volume=${musicGain}[a_music_bed]`
    );

    if (metadata.hasAudio && musicConfig.autoDucking) {
      filterParts.push(
        '[a_music_bed][a_voice_sc]sidechaincompress=threshold=0.03:ratio=5:attack=25:release=300[a_music_ready]'
      );
      mixInputs.push('[a_music_ready]');
    } else {
      mixInputs.push('[a_music_bed]');
    }
  }

  if (hasSfx && popSfxPath) {
    const sfxIdx = nextInputIdx++;
    const cutOffsetsMs: number[] = [];
    let accSeconds = 0;
    for (let i = 0; i < segments.length - 1; i++) {
      accSeconds += segments[i].duration;
      if (cutOffsetsMs.length < 10) {
        cutOffsetsMs.push(Math.max(40, Math.round(accSeconds * 1000)));
      }
    }

    extraInputs.push('-i', popSfxPath);
    cutOffsetsMs.forEach((delayMs, idx) => {
      filterParts.push(
        `[${sfxIdx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${delayMs}|${delayMs},volume=${sfxGain}[sfx${idx}]`
      );
      mixInputs.push(`[sfx${idx}]`);
    });
  }

  const hasAnyOutputAudio = mixInputs.length > 0;
  if (mixInputs.length === 1) {
    filterParts.push(`${mixInputs[0]}alimiter=limit=0.95[a_out]`);
  } else if (mixInputs.length > 1) {
    filterParts.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:normalize=0,alimiter=limit=0.95[a_out]`
    );
  }

  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  const tempOutPath = `${options.outputPath}.tmp.mp4`;
  if (fs.existsSync(tempOutPath)) {
    fs.unlinkSync(tempOutPath);
  }

  const filterScriptPath = path.join(workDir, 'render-filter.txt');
  fs.writeFileSync(filterScriptPath, filterParts.join(';\n'), 'utf-8');

  onProgress(16, 'Renderizando video MP4 con audio, música y gráficos…');

  const ffmpegArgs = [
    '-y',
    '-hide_banner',
    '-i',
    effectiveInputPath,
    ...extraInputs,
    '-filter_complex_script',
    filterScriptPath,
    '-map',
    '[v_out]',
    ...(hasAnyOutputAudio ? ['-map', '[a_out]'] : ['-an']),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    ...(hasAnyOutputAudio ? ['-c:a', 'aac', '-b:a', '192k'] : []),
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    tempOutPath
  ];

  let lastReportedPct = 16;
  let lastReportTimestamp = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(tools.ffmpeg!, ffmpegArgs, {
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let stderrTail = '';
      proc.stderr?.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf-8')).slice(-800);
      });

      proc.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf-8');
        for (const line of text.split(/\r?\n/)) {
          if (line.startsWith('out_time_us=')) {
            const us = Number.parseInt(line.slice('out_time_us='.length), 10);
            if (Number.isFinite(us) && us > 0) {
              const sec = us / 1_000_000;
              const pct = Math.min(
                98,
                Math.max(16, 16 + Math.round((sec / totalTargetDuration) * 82))
              );
              const now = Date.now();
              if (pct > lastReportedPct && now - lastReportTimestamp >= 200) {
                lastReportedPct = pct;
                lastReportTimestamp = now;
                onProgress(pct, `Exportando MP4 (${pct}%)…`);
              }
            }
          }
        }
      });

      const onAbort = () => {
        proc.kill('SIGTERM');
        reject(new Error('TASK_CANCELLED'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      proc.on('error', (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      });

      proc.on('close', (code) => {
        signal?.removeEventListener('abort', onAbort);
        if (code === 0 && fs.existsSync(tempOutPath)) {
          resolve();
        } else {
          reject(
            new Error(
              `FFmpeg falló al exportar (código ${code}): ${stderrTail.slice(-260)}`
            )
          );
        }
      });
    });

    if (fs.existsSync(options.outputPath)) {
      fs.unlinkSync(options.outputPath);
    }
    fs.renameSync(tempOutPath, options.outputPath);

    const stat = fs.statSync(options.outputPath);
    onProgress(100, '¡Video MP4 exportado con éxito!');

    return {
      outputPath: options.outputPath,
      durationSeconds: Number(totalTargetDuration.toFixed(2)),
      sizeBytes: stat.size
    };
  } catch (err) {
    if (fs.existsSync(tempOutPath)) {
      try {
        fs.unlinkSync(tempOutPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  } finally {
    for (const tmp of [assPath, filterScriptPath]) {
      if (tmp && fs.existsSync(tmp)) {
        try {
          fs.unlinkSync(tmp);
        } catch {
          // ignore cleanup error
        }
      }
    }
  }
}
