import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import {
  Music,
  Pause,
  Play,
  Scissors,
  Sparkles,
  Volume2,
  VolumeX
} from 'lucide-react';
import type {
  AspectRatio,
  AudioEnhancePreset,
  BackgroundMusicConfig,
  ReactiveGraphicsConfig,
  ReframeMode,
  SpeechSegment,
  SubtitlePreset,
  TranscriptDocument,
  TranscriptWord
} from '@engine/types';
import { ReactiveGraphicsOverlay } from './ReactiveGraphicsOverlay';

interface LiveVideoPreviewProps {
  videoUrl: string | null;
  musicUrl: string | null;
  aspectRatio: AspectRatio;
  reframeMode: ReframeMode;
  dynamicZoom: boolean;
  audioEnhance: AudioEnhancePreset;
  backgroundMusic: BackgroundMusicConfig;
  reactiveGraphics: ReactiveGraphicsConfig;
  activePreset: SubtitlePreset;
  transcript: TranscriptDocument | null;
  speechSegments: SpeechSegment[];
  previewJumpCuts: boolean;
  onToggleJumpCuts: (next: boolean) => void;
  seekRequest?: { time: number; nonce: number } | null;
  onCurrentTimeChange?: (time: number) => void;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface CaptionChunk {
  start: number;
  end: number;
  words: TranscriptWord[];
}

function buildCaptionChunks(
  words: TranscriptWord[],
  wordsPerChunk: number
): CaptionChunk[] {
  if (words.length === 0) {
    return [];
  }

  const limit = Math.max(1, wordsPerChunk);
  const chunks: CaptionChunk[] = [];
  let bucket: TranscriptWord[] = [];

  for (const w of words) {
    const prev = bucket[bucket.length - 1];
    const gap = prev ? w.start - prev.end : 0;
    if (bucket.length > 0 && (bucket.length >= limit || gap > 0.55)) {
      chunks.push({
        start: bucket[0].start,
        end: bucket[bucket.length - 1].end,
        words: bucket
      });
      bucket = [];
    }
    bucket.push(w);
    if (/[.!?]$/.test(w.word.trim()) && bucket.length >= 2) {
      chunks.push({
        start: bucket[0].start,
        end: bucket[bucket.length - 1].end,
        words: bucket
      });
      bucket = [];
    }
  }

  if (bucket.length > 0) {
    chunks.push({
      start: bucket[0].start,
      end: bucket[bucket.length - 1].end,
      words: bucket
    });
  }

  return chunks;
}

export const LiveVideoPreview: FC<LiveVideoPreviewProps> = ({
  videoUrl,
  musicUrl,
  aspectRatio,
  reframeMode,
  dynamicZoom,
  audioEnhance,
  backgroundMusic,
  reactiveGraphics,
  activePreset,
  transcript,
  speechSegments,
  previewJumpCuts,
  onToggleJumpCuts,
  seekRequest,
  onCurrentTimeChange
}) => {
  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);
  const musicAudioRef = useRef<HTMLAudioElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeSegmentIndex, setActiveSegmentIndex] = useState(0);

  const isVertical = aspectRatio === '9:16';
  const layout = activePreset.layoutByAspect[aspectRatio];

  const captionChunks = useMemo(
    () => buildCaptionChunks(transcript?.words ?? [], activePreset.wordsPerChunk),
    [transcript, activePreset.wordsPerChunk]
  );

  const isVoiceActiveNow = useMemo(() => {
    if (!isPlaying) {
      return false;
    }
    if (transcript && transcript.words.length > 0) {
      return transcript.words.some(
        (w) => currentTime >= w.start - 0.15 && currentTime <= w.end + 0.15
      );
    }
    if (speechSegments.length > 0) {
      return speechSegments.some(
        (seg) => currentTime >= seg.start && currentTime <= seg.end
      );
    }
    return isPlaying;
  }, [isPlaying, transcript, speechSegments, currentTime]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setActiveSegmentIndex(0);
  }, [videoUrl]);

  // Honor external seek requests (e.g., clicking a reactive graphic cue)
  useEffect(() => {
    if (!seekRequest || !mainVideoRef.current) {
      return;
    }
    const target = Math.max(0, seekRequest.time);
    mainVideoRef.current.currentTime = target;
    if (bgVideoRef.current) {
      bgVideoRef.current.currentTime = target;
    }
    if (musicAudioRef.current) {
      const musicOffset = backgroundMusic.startOffsetSeconds + target;
      if (Number.isFinite(musicOffset)) {
        musicAudioRef.current.currentTime = musicOffset;
      }
    }
    setCurrentTime(target);
  }, [seekRequest, backgroundMusic.startOffsetSeconds]);

  // Update live music volume + ducking
  useEffect(() => {
    const audioEl = musicAudioRef.current;
    if (!audioEl) {
      return;
    }
    audioEl.muted = isMuted;
    const baseGain = Math.max(0, Math.min(1, backgroundMusic.volumePct / 100));
    const duckFactor =
      backgroundMusic.autoDucking && isVoiceActiveNow ? 0.45 : 1.0;
    audioEl.volume = Number((baseGain * duckFactor).toFixed(3));
  }, [
    isMuted,
    backgroundMusic.volumePct,
    backgroundMusic.autoDucking,
    isVoiceActiveNow
  ]);

  useEffect(() => {
    const mainEl = mainVideoRef.current;
    const bgEl = bgVideoRef.current;
    const musicEl = musicAudioRef.current;
    if (!mainEl) {
      return;
    }

    const syncBgTime = () => {
      if (bgEl && Math.abs(bgEl.currentTime - mainEl.currentTime) > 0.12) {
        bgEl.currentTime = mainEl.currentTime;
      }
    };

    const handleTimeUpdate = () => {
      const t = mainEl.currentTime;
      setCurrentTime(t);
      onCurrentTimeChange?.(t);

      if (speechSegments.length > 0) {
        const idx = speechSegments.findIndex(
          (seg) => t >= seg.start - 0.04 && t <= seg.end + 0.04
        );
        if (idx >= 0) {
          setActiveSegmentIndex(idx);
        } else if (previewJumpCuts && !mainEl.paused) {
          const nextSegIdx = speechSegments.findIndex((seg) => seg.start > t);
          if (nextSegIdx >= 0) {
            mainEl.currentTime = speechSegments[nextSegIdx].start;
            setActiveSegmentIndex(nextSegIdx);
          } else {
            mainEl.pause();
            mainEl.currentTime = speechSegments[0].start;
          }
        }
      }

      syncBgTime();
    };

    const handleLoadedMetadata = () => {
      setDuration(mainEl.duration || 0);
    };
    const handlePlay = () => {
      setIsPlaying(true);
      if (bgEl) {
        bgEl.currentTime = mainEl.currentTime;
        void bgEl.play().catch(() => {});
      }
      if (musicEl && musicUrl) {
        const desiredMusicTime =
          backgroundMusic.startOffsetSeconds + mainEl.currentTime;
        if (
          Number.isFinite(musicEl.duration) &&
          musicEl.duration > 0
        ) {
          musicEl.currentTime = desiredMusicTime % musicEl.duration;
        } else {
          musicEl.currentTime = desiredMusicTime;
        }
        void musicEl.play().catch(() => {});
      }
    };
    const handlePause = () => {
      setIsPlaying(false);
      bgEl?.pause();
      musicEl?.pause();
    };
    const handleEnded = () => {
      setIsPlaying(false);
      bgEl?.pause();
      musicEl?.pause();
    };

    mainEl.addEventListener('timeupdate', handleTimeUpdate);
    mainEl.addEventListener('loadedmetadata', handleLoadedMetadata);
    mainEl.addEventListener('play', handlePlay);
    mainEl.addEventListener('pause', handlePause);
    mainEl.addEventListener('ended', handleEnded);

    return () => {
      mainEl.removeEventListener('timeupdate', handleTimeUpdate);
      mainEl.removeEventListener('loadedmetadata', handleLoadedMetadata);
      mainEl.removeEventListener('play', handlePlay);
      mainEl.removeEventListener('pause', handlePause);
      mainEl.removeEventListener('ended', handleEnded);
    };
  }, [
    previewJumpCuts,
    speechSegments,
    reframeMode,
    videoUrl,
    musicUrl,
    backgroundMusic.startOffsetSeconds,
    onCurrentTimeChange
  ]);

  const togglePlay = () => {
    const el = mainVideoRef.current;
    if (!el || !videoUrl) {
      return;
    }
    if (el.paused) {
      if (
        previewJumpCuts &&
        speechSegments.length > 0 &&
        el.currentTime < speechSegments[0].start
      ) {
        el.currentTime = speechSegments[0].start;
      }
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const toggleMute = () => {
    const el = mainVideoRef.current;
    if (!el) {
      return;
    }
    el.muted = !el.muted;
    setIsMuted(el.muted);
  };

  const handleSeek = (nextTime: number) => {
    const el = mainVideoRef.current;
    if (!el) {
      return;
    }
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
    onCurrentTimeChange?.(nextTime);
    if (bgVideoRef.current) {
      bgVideoRef.current.currentTime = nextTime;
    }
    if (musicAudioRef.current) {
      const musicOffset = backgroundMusic.startOffsetSeconds + nextTime;
      if (
        Number.isFinite(musicAudioRef.current.duration) &&
        musicAudioRef.current.duration > 0
      ) {
        musicAudioRef.current.currentTime =
          musicOffset % musicAudioRef.current.duration;
      } else {
        musicAudioRef.current.currentTime = musicOffset;
      }
    }
  };

  const activeChunk = useMemo(() => {
    if (captionChunks.length === 0) {
      return null;
    }
    return (
      captionChunks.find(
        (chunk) => currentTime >= chunk.start - 0.05 && currentTime <= chunk.end + 0.12
      ) ?? null
    );
  }, [captionChunks, currentTime]);

  const activeWordIndex = useMemo(() => {
    if (!activeChunk) {
      return -1;
    }
    const exactIdx = activeChunk.words.findIndex(
      (w) => currentTime >= w.start - 0.04 && currentTime <= w.end + 0.06
    );
    if (exactIdx >= 0) {
      return exactIdx;
    }
    const passed = activeChunk.words.filter((w) => currentTime >= w.start).length;
    return Math.max(0, Math.min(activeChunk.words.length - 1, passed - 1));
  }, [activeChunk, currentTime]);

  const shouldZoomIn = dynamicZoom && activeSegmentIndex % 2 === 1;

  return (
    <section
      aria-label="Vista previa en vivo"
      className="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">Vista Previa en Vivo</h2>
          <p className="text-xs text-text-secondary">
            {isVertical ? '1080 × 1920 · Vertical' : '1920 × 1080 · Horizontal'} ·{' '}
            {reframeMode === 'fill' ? 'Rellenar pantalla' : 'Fondo difuminado'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {audioEnhance !== 'off' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-canvas px-2.5 py-1 text-[10px] font-semibold text-brand-lavender">
              {audioEnhance === 'studio-podcast' ? 'Voz Estudio' : 'Voz Limpia'}
            </span>
          )}
          {musicUrl && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-canvas px-2.5 py-1 text-[10px] font-semibold text-brand-lavender">
              <Music className="h-3 w-3" aria-hidden="true" />
              Música
            </span>
          )}
          {reactiveGraphics.enabled && reactiveGraphics.cues.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-brand-lavender/40 bg-brand-violet/20 px-2.5 py-1 text-[10px] font-semibold text-brand-lavender">
              {reactiveGraphics.cues.length} gráficos
            </span>
          )}

          {speechSegments.length > 1 && (
            <button
              type="button"
              onClick={() => onToggleJumpCuts(!previewJumpCuts)}
              aria-pressed={previewJumpCuts}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                previewJumpCuts
                  ? 'border-brand-lavender/50 bg-brand-violet/25 text-brand-lavender'
                  : 'border-border-subtle bg-canvas text-text-secondary hover:text-text-primary'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
              Saltar silencios: {previewJumpCuts ? 'Sí' : 'No'}
            </button>
          )}
        </div>
      </div>

      {musicUrl && (
        <audio
          ref={musicAudioRef}
          src={musicUrl}
          loop
          preload="metadata"
          className="hidden"
        />
      )}

      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-border-subtle/80 bg-canvas p-4">
        <div
          className={`luma-aspect-transition relative flex flex-col items-center justify-end overflow-hidden rounded-2xl border border-brand-lavender/35 bg-surface shadow-2xl shadow-brand-violet/20 transition-all duration-300 ${
            isVertical ? 'aspect-[9/16] h-[390px]' : 'aspect-video w-full max-w-[540px]'
          }`}
        >
          {videoUrl ? (
            <>
              {reframeMode === 'blur-bg' && (
                <video
                  ref={bgVideoRef}
                  src={videoUrl}
                  muted
                  playsInline
                  preload="metadata"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full scale-115 object-cover blur-2xl brightness-65"
                />
              )}

              <video
                ref={mainVideoRef}
                src={videoUrl}
                playsInline
                preload="metadata"
                onClick={togglePlay}
                onError={() => setIsPlaying(false)}
                className={`absolute inset-0 z-10 h-full w-full cursor-pointer transition-transform duration-300 ${
                  reframeMode === 'fill'
                    ? 'object-cover object-[50%_38%]'
                    : 'object-contain'
                }`}
                style={{
                  transform: shouldZoomIn ? 'scale(1.07)' : 'scale(1)'
                }}
              />
            </>
          ) : (
            <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-lavender/30 bg-surface-elevated px-3 py-1 text-[11px] font-medium text-brand-lavender">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {activePreset.name}
              </span>
              <p className="max-w-[26ch] text-xs text-text-secondary">
                Arrastra tu toma cruda a la izquierda para ver los cortes y subtítulos en
                tiempo real.
              </p>
            </div>
          )}

          {/* Speech-reactive graphics overlay (top safe area) */}
          <ReactiveGraphicsOverlay
            aspectRatio={aspectRatio}
            reactiveGraphics={reactiveGraphics}
            currentTime={currentTime}
            isVoiceActive={isVoiceActiveNow}
          />

          {/* Live word-by-word captions overlay (bottom safe area) */}
          <div
            className="pointer-events-none relative z-20 flex w-full justify-center text-center"
            style={{
              paddingBottom: `${layout.safeMarginBottomPct}%`,
              paddingInline: `${layout.safeMarginXPercent}%`
            }}
          >
            <LiveCaptionRender
              preset={activePreset}
              isVertical={isVertical}
              words={
                activeChunk
                  ? activeChunk.words.map((w) => w.word)
                  : videoUrl && transcript
                    ? []
                    : activePreset.sampleWords
              }
              activeIndex={
                activeChunk ? activeWordIndex : activePreset.activeSampleIndex
              }
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-canvas/70 px-3.5 py-2.5">
        <button
          type="button"
          disabled={!videoUrl}
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pausar vista previa' : 'Reproducir vista previa'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-violet text-text-primary transition-colors hover:bg-brand-indigo disabled:opacity-40"
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        <input
          type="range"
          min={0}
          max={Math.max(duration, 0.1)}
          step={0.05}
          value={Math.min(currentTime, Math.max(duration, 0.1))}
          disabled={!videoUrl}
          onChange={(e) => handleSeek(Number.parseFloat(e.target.value))}
          aria-label="Posición del video"
          className="h-1.5 flex-1 cursor-pointer accent-brand-lavender disabled:opacity-40"
        />

        <span className="min-w-[76px] text-right text-[11px] tabular-nums text-text-secondary">
          {formatClock(currentTime)} / {formatClock(duration)}
        </span>

        <button
          type="button"
          disabled={!videoUrl}
          onClick={toggleMute}
          aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface text-text-secondary transition-colors hover:text-text-primary disabled:opacity-40"
        >
          {isMuted ? (
            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </section>
  );
};

interface LiveCaptionRenderProps {
  preset: SubtitlePreset;
  isVertical: boolean;
  words: string[];
  activeIndex: number;
}

const LiveCaptionRender: FC<LiveCaptionRenderProps> = ({
  preset,
  isVertical,
  words,
  activeIndex
}) => {
  if (words.length === 0) {
    return null;
  }

  const sizeClass = isVertical ? 'text-base sm:text-lg' : 'text-lg sm:text-xl';

  if (preset.id === 'editorial-capsule') {
    return (
      <span
        className={`luma-editorial-capsule inline-flex flex-wrap justify-center gap-1.5 rounded-full px-4 py-1.5 ${sizeClass} font-semibold`}
      >
        {words.map((word, index) => (
          <span
            key={`${word}-${index}`}
            style={{
              color:
                index === activeIndex ? preset.activeWordColor : preset.textColor
            }}
          >
            {word}
          </span>
        ))}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex flex-wrap justify-center gap-1.5 leading-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${sizeClass} ${
        preset.uppercase ? 'uppercase tracking-wide' : 'tracking-tight'
      } ${preset.id === 'neon-karaoke' ? 'luma-neon-glow' : ''}`}
      style={{ fontWeight: preset.fontWeight }}
    >
      {words.map((word, index) => {
        const isActive = index === activeIndex;
        const isPassed = preset.id === 'neon-karaoke' && index < activeIndex;
        return (
          <span
            key={`${word}-${index}`}
            className={isActive && preset.animation === 'pop' ? 'luma-word-pop' : undefined}
            style={{
              color: isActive
                ? preset.activeWordColor
                : isPassed
                  ? '#A78BFA'
                  : preset.textColor,
              opacity: preset.id === 'apple-minimal' && !isActive ? 0.85 : 1
            }}
          >
            {word}
          </span>
        );
      })}
    </span>
  );
};
