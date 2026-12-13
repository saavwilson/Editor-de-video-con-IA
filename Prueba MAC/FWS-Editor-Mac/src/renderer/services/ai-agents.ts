import { getGenerativeModel } from 'firebase/ai';
import { generateLocalGraphicCues } from '@engine/graphics/cue-generator';
import type {
  AspectRatio,
  CutPacing,
  GraphicCueKind,
  GraphicIntensity,
  GraphicPosition,
  ReactiveGraphicCue,
  ReframeMode,
  SfxIntensity,
  SilenceAnalysisResult,
  SubtitlePresetId,
  TranscriptDocument,
  VideoMetadata
} from '@engine/types';
import type {
  AiEditorialReview,
  AiReviewProgressEvent,
  AiSkillDefinition,
  FinalQaAgentOutput,
  RetentionAgentOutput,
  StylistAgentOutput
} from '@shared/types';
import { ai, auth } from './firebase';

export interface RunAgentsInput {
  projectTitle: string;
  aspectRatio: AspectRatio;
  currentPresetId: SubtitlePresetId;
  currentPacing: CutPacing;
  currentReframeMode: ReframeMode;
  currentDynamicZoom: boolean;
  currentSfxIntensity: SfxIntensity;
  videoMetadata: VideoMetadata | null;
  silenceAnalysis: SilenceAnalysisResult | null;
  transcript: TranscriptDocument | null;
}

const DEFAULT_AI_MODEL =
  import.meta.env.VITE_FIREBASE_AI_MODEL?.trim() || 'gemini-3.8-flash';
const FALLBACK_AI_MODEL = 'gemini-3.5-flash-lite';

function parseJsonBlock<T>(rawText: string): T {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

async function generateAgentJson<T>(
  skill: AiSkillDefinition,
  prompt: string
): Promise<{ data: T; modelUsed: string }> {
  if (!ai) {
    throw new Error('FIREBASE_AI_NOT_INITIALIZED');
  }

  const candidateModels =
    DEFAULT_AI_MODEL === FALLBACK_AI_MODEL
      ? [DEFAULT_AI_MODEL]
      : [DEFAULT_AI_MODEL, FALLBACK_AI_MODEL];

  let lastError: unknown;
  for (const modelName of candidateModels) {
    try {
      const model = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction: `${skill.instructions}\nResponde únicamente con un objeto JSON válido sin markdown.`,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.35,
          maxOutputTokens: 1400
        }
      });
      const result = await model.generateContent(prompt);
      const text = result.response.text();
      return { data: parseJsonBlock<T>(text), modelUsed: modelName };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function buildLocalFallbackReview(
  input: RunAgentsInput,
  reasonMessage: string
): AiEditorialReview {
  const words = input.transcript?.words ?? [];
  const fullText = words.map((w) => w.word).join(' ');
  const firstTenWords = words
    .slice(0, 10)
    .map((w) => w.word)
    .join(' ');
  const isVertical = input.aspectRatio === '9:16';
  const duration =
    input.silenceAnalysis?.resultingDurationSeconds ??
    input.videoMetadata?.durationSeconds ??
    30;

  const recommendedPacing: CutPacing =
    isVertical && duration < 55 ? 'fast' : isVertical ? 'viral' : 'smooth';

  const orientationMismatch =
    Boolean(input.videoMetadata) &&
    ((isVertical && input.videoMetadata!.orientation === 'horizontal') ||
      (!isVertical && input.videoMetadata!.orientation === 'vertical'));

  const recommendedPresetId: SubtitlePresetId = isVertical
    ? 'hormozi'
    : 'apple-minimal';

  const recommendedReframeMode: ReframeMode =
    orientationMismatch && input.videoMetadata?.orientation === 'horizontal'
      ? 'blur-bg'
      : 'fill';

  const recommendedSfxIntensity: SfxIntensity = isVertical ? 'medium' : 'low';

  const retention: RetentionAgentOutput = {
    hookScore: words.length > 0 ? 74 : 62,
    hookDiagnosis: firstTenWords
      ? `Tu arranque dice: "${firstTenWords}…". Asegúrate de entregar la promesa principal en los primeros 3 segundos.`
      : 'Aún no hay transcripción de voz; analiza el audio primero para evaluar tu gancho inicial.',
    suggestedHookLine:
      firstTenWords || 'Esto es lo que cambia por completo tus videos:',
    recommendedPacing,
    recommendedDynamicZoom: isVertical,
    pacingReason: isVertical
      ? `Ritmo ${recommendedPacing} recomendado para mantener retención en formato vertical (${duration.toFixed(
          1
        )}s).`
      : 'Ritmo suave recomendado para formato horizontal 16:9 sin cortes bruscos.'
  };

  const stylist: StylistAgentOutput = {
    recommendedPresetId,
    recommendedReframeMode,
    styleReason: isVertical
      ? 'Impacto Viral resalta la palabra clave en ámbar dorado (#FACC15) sobre bloques dinámicos.'
      : 'Minimalista Limpio ofrece lectura descansada para formato panorámico 16:9.',
    wordCorrections: []
  };

  const finalQa: FinalQaAgentOutput = {
    readinessScore: words.length > 0 ? 86 : 70,
    recommendedSfxIntensity,
    qaChecklist: [
      `Formato ${input.aspectRatio} con reencuadre ${
        recommendedReframeMode === 'fill' ? 'Rellenar pantalla' : 'Fondo difuminado'
      }.`,
      input.silenceAnalysis
        ? `Se eliminaron ${input.silenceAnalysis.removedSilenceSeconds}s de pausas.`
        : 'Ejecuta Auto-cortes para eliminar pausas > 0.4s antes de exportar.',
      fullText
        ? `${words.length} palabras listas para subtítulos.`
        : 'Sin subtítulos transcritos todavía.'
    ],
    suggestedTitle: input.projectTitle || 'Nuevo video viral',
    suggestedDescription:
      fullText.slice(0, 140) ||
      'Video editado en minutos con FWS Editor y subtítulos dinámicos.',
    suggestedHashtags: isVertical
      ? ['#Reels', '#TikTok', '#Shorts', '#FWSEditor']
      : ['#YouTube', '#Creadores', '#EdicionDeVideo', '#FWSEditor']
  };

  return {
    source: 'local-skill-fallback',
    modelUsed: 'skills-locales',
    generatedAt: new Date().toISOString(),
    notice: reasonMessage,
    retention,
    stylist,
    finalQa
  };
}

function isValidPacing(val: unknown): val is CutPacing {
  return val === 'smooth' || val === 'viral' || val === 'fast';
}

function isValidPreset(val: unknown): val is SubtitlePresetId {
  return (
    val === 'hormozi' ||
    val === 'apple-minimal' ||
    val === 'neon-karaoke' ||
    val === 'editorial-capsule'
  );
}

function isValidReframe(val: unknown): val is ReframeMode {
  return val === 'fill' || val === 'blur-bg';
}

function isValidSfx(val: unknown): val is SfxIntensity {
  return val === 'low' || val === 'medium' || val === 'high';
}

export async function runThreeAgentsEditorialReview(
  input: RunAgentsInput,
  onProgress: (event: AiReviewProgressEvent) => void
): Promise<AiEditorialReview> {
  if (!auth?.currentUser) {
    throw new Error('GOOGLE_AUTH_REQUIRED');
  }

  const bridge = window.lumacut;
  if (!bridge) {
    throw new Error('ELECTRON_BRIDGE_REQUIRED');
  }

  const bundle = await bridge.loadAiSkills();
  if (!bundle.installed || bundle.skills.length < 3) {
    throw new Error('AI_SKILLS_NOT_INSTALLED');
  }

  const skillRetention = bundle.skills.find((s) => s.id === 'retention-director')!;
  const skillStylist = bundle.skills.find((s) => s.id === 'subtitle-stylist')!;
  const skillFinalQa = bundle.skills.find((s) => s.id === 'final-qa')!;

  const indexedWords = (input.transcript?.words ?? [])
    .slice(0, 220)
    .map((w, idx) => `${idx}:${w.word}`);

  const baseContext = {
    projectTitle: input.projectTitle,
    targetAspectRatio: input.aspectRatio,
    currentSettings: {
      presetId: input.currentPresetId,
      pacing: input.currentPacing,
      reframeMode: input.currentReframeMode,
      dynamicZoom: input.currentDynamicZoom,
      sfxIntensity: input.currentSfxIntensity
    },
    videoMetadata: input.videoMetadata,
    silenceSummary: input.silenceAnalysis
      ? {
          originalDuration: input.silenceAnalysis.durationSeconds,
          removedSilenceSeconds: input.silenceAnalysis.removedSilenceSeconds,
          resultingDurationSeconds: input.silenceAnalysis.resultingDurationSeconds,
          segmentCount: input.silenceAnalysis.segments.length
        }
      : null,
    transcriptText: (input.transcript?.words ?? []).map((w) => w.word).join(' ')
  };

  try {
    onProgress({
      agentId: 'retention-director',
      step: 1,
      totalSteps: 3,
      pct: 20,
      message: 'Agente 1 · Director de Ritmo analizando gancho y cortes…'
    });

    const retentionPrompt = `Contexto del proyecto:\n${JSON.stringify(
      baseContext
    )}\n\nDevuelve un JSON con exactamente estas claves:
{
  "hookScore": number (0 a 100),
  "hookDiagnosis": string,
  "suggestedHookLine": string,
  "recommendedPacing": "smooth" | "viral" | "fast",
  "recommendedDynamicZoom": boolean,
  "pacingReason": string
}`;

    const retentionRes = await generateAgentJson<RetentionAgentOutput>(
      skillRetention,
      retentionPrompt
    );

    onProgress({
      agentId: 'subtitle-stylist',
      step: 2,
      totalSteps: 3,
      pct: 55,
      message: 'Agente 2 · Diseñador eligiendo estilo y puliendo subtítulos…'
    });

    const stylistPrompt = `Contexto del proyecto:\n${JSON.stringify(
      baseContext
    )}\nPalabras indexadas (indice:palabra):\n${indexedWords.join(
      ' '
    )}\n\nRecomendación del Director de Ritmo:\n${JSON.stringify(
      retentionRes.data
    )}\n\nDevuelve un JSON con exactamente estas claves:
{
  "recommendedPresetId": "hormozi" | "apple-minimal" | "neon-karaoke" | "editorial-capsule",
  "recommendedReframeMode": "fill" | "blur-bg",
  "styleReason": string,
  "wordCorrections": [{ "index": number, "correctedWord": string }]
}`;

    const stylistRes = await generateAgentJson<StylistAgentOutput>(
      skillStylist,
      stylistPrompt
    );

    onProgress({
      agentId: 'final-qa',
      step: 3,
      totalSteps: 3,
      pct: 85,
      message: 'Agente 3 · Supervisor QA revisando sonido y metadatos…'
    });

    const qaPrompt = `Contexto del proyecto:\n${JSON.stringify(
      baseContext
    )}\nDirector:\n${JSON.stringify(retentionRes.data)}\nDiseñador:\n${JSON.stringify(
      stylistRes.data
    )}\n\nDevuelve un JSON con exactamente estas claves:
{
  "readinessScore": number (0 a 100),
  "recommendedSfxIntensity": "low" | "medium" | "high",
  "qaChecklist": string[],
  "suggestedTitle": string,
  "suggestedDescription": string,
  "suggestedHashtags": string[]
}`;

    const qaRes = await generateAgentJson<FinalQaAgentOutput>(
      skillFinalQa,
      qaPrompt
    );

    onProgress({
      agentId: 'final-qa',
      step: 3,
      totalSteps: 3,
      pct: 100,
      message: 'Los 3 agentes finalizaron su guía profesional.'
    });

    const safeRetention: RetentionAgentOutput = {
      hookScore: Number(retentionRes.data.hookScore) || 75,
      hookDiagnosis: String(retentionRes.data.hookDiagnosis ?? ''),
      suggestedHookLine: String(retentionRes.data.suggestedHookLine ?? ''),
      recommendedPacing: isValidPacing(retentionRes.data.recommendedPacing)
        ? retentionRes.data.recommendedPacing
        : input.currentPacing,
      recommendedDynamicZoom: Boolean(retentionRes.data.recommendedDynamicZoom),
      pacingReason: String(retentionRes.data.pacingReason ?? '')
    };

    const safeStylist: StylistAgentOutput = {
      recommendedPresetId: isValidPreset(stylistRes.data.recommendedPresetId)
        ? stylistRes.data.recommendedPresetId
        : input.currentPresetId,
      recommendedReframeMode: isValidReframe(stylistRes.data.recommendedReframeMode)
        ? stylistRes.data.recommendedReframeMode
        : input.currentReframeMode,
      styleReason: String(stylistRes.data.styleReason ?? ''),
      wordCorrections: Array.isArray(stylistRes.data.wordCorrections)
        ? stylistRes.data.wordCorrections.filter(
            (c) =>
              typeof c?.index === 'number' &&
              typeof c?.correctedWord === 'string' &&
              c.correctedWord.trim().length > 0 &&
              !c.correctedWord.includes(' ')
          )
        : []
    };

    const safeQa: FinalQaAgentOutput = {
      readinessScore: Number(qaRes.data.readinessScore) || 85,
      recommendedSfxIntensity: isValidSfx(qaRes.data.recommendedSfxIntensity)
        ? qaRes.data.recommendedSfxIntensity
        : input.currentSfxIntensity,
      qaChecklist: Array.isArray(qaRes.data.qaChecklist)
        ? qaRes.data.qaChecklist.map(String).slice(0, 5)
        : [],
      suggestedTitle: String(qaRes.data.suggestedTitle || input.projectTitle),
      suggestedDescription: String(qaRes.data.suggestedDescription ?? ''),
      suggestedHashtags: Array.isArray(qaRes.data.suggestedHashtags)
        ? qaRes.data.suggestedHashtags.map(String).slice(0, 8)
        : []
    };

    return {
      source: 'firebase-ai-logic',
      modelUsed: qaRes.modelUsed,
      generatedAt: new Date().toISOString(),
      notice: null,
      retention: safeRetention,
      stylist: safeStylist,
      finalQa: safeQa
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    onProgress({
      agentId: 'final-qa',
      step: 3,
      totalSteps: 3,
      pct: 100,
      message: 'Guía generada con reglas locales de las 3 skills.'
    });
    return buildLocalFallbackReview(
      input,
      `Usando respaldo local de las 3 skills porque Firebase AI Logic aún no respondió (${raw.slice(
        0,
        140
      )}). Activa Gemini Developer API en Firebase Console → AI Logic para respuestas generativas en vivo.`
    );
  }
}

const VALID_GRAPHIC_KINDS = new Set<GraphicCueKind>([
  'stat-counter',
  'keyword-callout',
  'checklist-card',
  'quote-highlight',
  'callout-alert'
]);

const GRAPHIC_LIMITS: Record<
  GraphicIntensity,
  { maxCues: number; minGapSeconds: number }
> = {
  subtle: { maxCues: 4, minGapSeconds: 7.0 },
  dynamic: { maxCues: 8, minGapSeconds: 3.8 },
  viral: { maxCues: 14, minGapSeconds: 2.4 }
};

export interface GenerateAiGraphicsResult {
  cues: ReactiveGraphicCue[];
  source: 'firebase-ai-logic' | 'local-fallback';
  modelUsed: string;
}

export async function generateAiGraphicCues(
  transcript: TranscriptDocument,
  projectTitle: string,
  aspectRatio: AspectRatio,
  intensity: GraphicIntensity
): Promise<GenerateAiGraphicsResult> {
  if (!transcript || transcript.words.length === 0) {
    return { cues: [], source: 'local-fallback', modelUsed: 'local' };
  }

  const totalDuration = Math.max(
    transcript.durationSeconds,
    transcript.words[transcript.words.length - 1].end + 0.5
  );
  const { maxCues, minGapSeconds } = GRAPHIC_LIMITS[intensity];

  if (!ai) {
    return {
      cues: generateLocalGraphicCues(transcript, intensity),
      source: 'local-fallback',
      modelUsed: 'reglas-locales'
    };
  }

  const timelineTokens = transcript.words
    .slice(0, 350)
    .map((w) => `[${w.start.toFixed(2)}s]${w.word}`)
    .join(' ');

  const prompt = `Eres director de motion graphics para videos virales (Reels, TikTok, Shorts y YouTube).
Proyecto: "${projectTitle}"
Formato: ${aspectRatio}
Duración total: ${totalDuration.toFixed(1)} segundos
Máximo de tarjetas gráficas: ${maxCues}

Transcripción con tiempos exactos:
${timelineTokens}

Elige hasta ${maxCues} momentos clave donde un gráfico animado en pantalla refuerce visualmente lo que dice el hablante en ese segundo exacto (cifras, pasos, alertas, conceptos clave o citas).
Devuelve ÚNICAMENTE un JSON válido con esta estructura:
{
  "cues": [
    {
      "kind": "stat-counter" | "keyword-callout" | "checklist-card" | "quote-highlight" | "callout-alert",
      "start": number,
      "duration": number (entre 2.2 y 3.4),
      "badge": string (máximo 14 caracteres en mayúsculas, ej. "DATO REAL", "PASO 1", "¡OJO!"),
      "headline": string (2 a 5 palabras claras en español, máximo 32 caracteres),
      "subtext": string (opcional, máximo 28 caracteres),
      "metricValue": number (opcional, 10 a 100 solo si es stat-counter),
      "accentColor": "amber" | "lavender" | "violet",
      "position": "top" | "upper-center",
      "triggerWord": string
    }
  ]
}`;

  const candidateModels =
    DEFAULT_AI_MODEL === FALLBACK_AI_MODEL
      ? [DEFAULT_AI_MODEL]
      : [DEFAULT_AI_MODEL, FALLBACK_AI_MODEL];

  for (const modelName of candidateModels) {
    try {
      const model = getGenerativeModel(ai, {
        model: modelName,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.4,
          maxOutputTokens: 1600
        }
      });
      const result = await model.generateContent(prompt);
      const parsed = parseJsonBlock<{ cues?: Array<Record<string, unknown>> }>(
        result.response.text()
      );
      const rawCues = Array.isArray(parsed.cues) ? parsed.cues : [];

      const validated: ReactiveGraphicCue[] = [];
      for (let i = 0; i < rawCues.length && validated.length < maxCues; i++) {
        const item = rawCues[i];
        const rawStart = Number(item.start);
        const rawDur = Number(item.duration ?? 2.7);
        if (!Number.isFinite(rawStart) || rawStart < 0 || rawStart >= totalDuration - 0.5) {
          continue;
        }
        const dur = Number.isFinite(rawDur)
          ? Math.max(1.8, Math.min(3.5, rawDur))
          : 2.7;
        const start = Number(rawStart.toFixed(2));
        const end = Number(Math.min(totalDuration, start + dur).toFixed(2));
        if (end - start < 0.8) {
          continue;
        }

        const overlaps = validated.some(
          (existing) =>
            start < existing.end + minGapSeconds &&
            end + minGapSeconds > existing.start
        );
        if (overlaps) {
          continue;
        }

        const kind: GraphicCueKind = VALID_GRAPHIC_KINDS.has(
          item.kind as GraphicCueKind
        )
          ? (item.kind as GraphicCueKind)
          : 'keyword-callout';
        const badge = String(item.badge ?? 'CLAVE')
          .trim()
          .toUpperCase()
          .slice(0, 14);
        const headline = String(item.headline ?? '')
          .trim()
          .slice(0, 34);
        if (!headline) {
          continue;
        }

        const accentRaw = String(item.accentColor ?? 'lavender');
        const accentColor: ReactiveGraphicCue['accentColor'] =
          accentRaw === 'amber' || accentRaw === 'violet'
            ? accentRaw
            : 'lavender';
        const position: GraphicPosition =
          item.position === 'upper-center' ? 'upper-center' : 'top';
        const rawMetric = Number(item.metricValue);

        validated.push({
          id: `ai-gfx-${i}-${Math.round(start * 100)}`,
          kind,
          start,
          end,
          badge: badge || 'CLAVE',
          headline,
          subtext: item.subtext
            ? String(item.subtext).trim().slice(0, 32)
            : undefined,
          metricValue:
            kind === 'stat-counter' && Number.isFinite(rawMetric)
              ? Math.max(10, Math.min(100, Math.round(rawMetric)))
              : undefined,
          accentColor,
          position,
          triggerWord: String(item.triggerWord ?? headline.split(' ')[0] ?? '').slice(
            0,
            24
          )
        });
      }

      if (validated.length > 0) {
        return {
          cues: validated.sort((a, b) => a.start - b.start),
          source: 'firebase-ai-logic',
          modelUsed: modelName
        };
      }
    } catch {
      // try fallback model
    }
  }

  return {
    cues: generateLocalGraphicCues(transcript, intensity),
    source: 'local-fallback',
    modelUsed: 'reglas-locales'
  };
}
