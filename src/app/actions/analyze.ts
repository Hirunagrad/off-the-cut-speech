'use server';

import { GoogleGenerativeAI, type Part } from "@google/generative-ai";

export interface ScoreMetric {
  score: number;
  feedback: string;
}

export interface FlaggedWord {
  word: string;
  type: "filler" | "hedge" | "strong";
}

export interface AnalysisResult {
  transcript?: string;
  scores: {
    clarity: ScoreMetric;
    fillerRate: ScoreMetric;
    confidence: ScoreMetric;
  };
  biggestImprovement: string;
  flaggedWords: FlaggedWord[];
}

// Either a real analysis, or a plain error message the page can show.
export type AnalysisResponse =
  | { ok: true; data: AnalysisResult }
  | { ok: false; error: string };

// Models are tried in order; if one has been retired or isn't available for
// this key, the next is used. Set GEMINI_MODEL to put your own choice first.
const MODELS = Array.from(
  new Set(
    [process.env.GEMINI_MODEL, "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash"].filter(
      Boolean
    ) as string[]
  )
);

// ~60 s of audio is well under 2 MB; anything much bigger is not a speech take.
const MAX_AUDIO_BASE64_CHARS = 4 * 1024 * 1024;

const SCHEMA = `{
  "transcript": "The complete, verbatim text of the speech including filler words...",
  "scores": {
    "clarity": { "score": 82, "feedback": "Strong opening..." },
    "fillerRate": { "score": 74, "feedback": "'um' and 'like' cluster around transitions." },
    "confidence": { "score": 68, "feedback": "Hedges soften the closer." }
  },
  "biggestImprovement": "Try opening with your main point instead of burying it.",
  "flaggedWords": [
    { "word": "um", "type": "filler" },
    { "word": "sort of", "type": "hedge" },
    { "word": "critical", "type": "strong" }
  ]
}`;

const buildPrompt = (topic?: string) => `You are a world-class executive speech coach. Listen to the attached audio recording of a spontaneous speech response. ${
  topic
    ? `The user was responding to the following topic/prompt: "${topic}". Evaluate how well and coherently they addressed this specific topic.`
    : ""
}

Your tasks are:
1. Transcribe the audio exactly as spoken. Transcribe every single word, including all spoken filler words (such as "um", "ah", "like", "you know") so filler rates can be assessed accurately.
2. Score the speech from 0 to 100 on three dimensions, where higher is always better:
   - **Clarity**: How structured, coherent, and on-topic was the speech?
   - **Filler Rate**: How free was the speech of filler words? (100 = no fillers at all.)
   - **Confidence**: Did the user speak with conviction, or did they use hedge words (I think, maybe, sort of, kind of) that weaken their stance?
3. Extract "flaggedWords" from your transcript. Categorize them as:
   - "filler": um, ah, like, etc.
   - "hedge": maybe, sort of, kind of, I think, etc.
   - "strong": exceptionally clear or powerful vocabulary.

If the recording contains no intelligible speech, return an empty transcript and scores of 0.

Return ONLY a JSON object with exactly this schema, without markdown or code fences:
${SCHEMA}
`;

// Gemini's audio decoder rejects audio/mp4 from iOS Safari, but reads the same
// file when it is labelled video/mp4.
function geminiMimeType(mimeType: string) {
  if (!mimeType || mimeType.includes("octet-stream")) return "audio/webm";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "video/mp4";
  if (mimeType.includes("aac")) return "audio/aac";
  return mimeType.split(";")[0]; // drop codec suffixes like ";codecs=opus"
}

const isModelUnavailable = (err: unknown) => {
  const msg = String((err as Error)?.message || err);
  return /\b404\b|not found|is not supported|no longer available|deprecated/i.test(msg);
};

function parseResult(text: string): AnalysisResult {
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first === -1 || last === -1) throw new Error("The model did not return JSON.");
  const data = JSON.parse(text.slice(first, last + 1));
  const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  const metric = (m: any): ScoreMetric => ({ score: clamp(m?.score), feedback: String(m?.feedback ?? "") });
  return {
    transcript: typeof data.transcript === "string" ? data.transcript : "",
    scores: {
      clarity: metric(data.scores?.clarity),
      fillerRate: metric(data.scores?.fillerRate),
      confidence: metric(data.scores?.confidence),
    },
    biggestImprovement: String(data.biggestImprovement ?? ""),
    flaggedWords: Array.isArray(data.flaggedWords)
      ? data.flaggedWords
          .filter((w: any) => w && typeof w.word === "string" && ["filler", "hedge", "strong"].includes(w.type))
          .map((w: any) => ({ word: w.word, type: w.type }))
      : [],
  };
}

export async function analyzeSpeechAudio(
  base64Audio: string,
  mimeType: string,
  topic?: string
): Promise<AnalysisResponse> {
  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set.");
    return { ok: false, error: "Speech analysis isn't set up on this site yet. Please try again later." };
  }
  if (!base64Audio) {
    return { ok: false, error: "No recording was received. Record your speech again, then select Get analysis." };
  }
  if (base64Audio.length > MAX_AUDIO_BASE64_CHARS) {
    return { ok: false, error: "That recording is too long. Keep your speech to 60 seconds and try again." };
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const parts: (string | Part)[] = [
    buildPrompt(topic?.slice(0, 300)),
    { inlineData: { data: base64Audio, mimeType: geminiMimeType(mimeType) } },
  ];

  let lastError: unknown = null;
  for (const modelName of MODELS) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { responseMimeType: "application/json" },
      });
      const result = await model.generateContent(parts);
      const data = parseResult(result.response.text());

      if (!data.transcript?.trim()) {
        return {
          ok: false,
          error: "We couldn't hear any speech in that recording. Check your microphone and record again.",
        };
      }
      return { ok: true, data };
    } catch (err) {
      lastError = err;
      if (isModelUnavailable(err)) {
        console.warn(`Gemini model ${modelName} unavailable, trying the next one.`);
        continue;
      }
      break;
    }
  }

  console.error("Speech analysis failed:", lastError);
  const msg = String((lastError as Error)?.message || "");
  if (/429|quota|rate/i.test(msg)) {
    return { ok: false, error: "The coach is busy right now. Wait a minute, then select Get analysis again." };
  }
  return { ok: false, error: "We couldn't analyse that recording. Select Get analysis to try again, or record a new take." };
}
