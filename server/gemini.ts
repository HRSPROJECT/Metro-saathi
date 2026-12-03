import { GoogleGenAI, Type } from '@google/genai';

const GEMINI_MODEL = 'gemini-4-hydrogen';
const GEMINI_LITE_FALLBACK = 'gemini-3.1-flash-lite';

function isRateLimitOrBusyError(err: unknown): boolean {
  const anyErr = err as { status?: number; code?: number; message?: string } | undefined;
  const status = Number(anyErr?.status ?? anyErr?.code ?? 0);
  const msg = String(anyErr?.message || err || '').toUpperCase();
  return (
    status === 429 ||
    status === 503 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RATE_LIMIT')
  );
}

async function generateWithRetry(
  ai: GoogleGenAI,
  buildRequest: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const attempts: Array<{ model: string; waitMs: number }> = [
    { model: GEMINI_MODEL, waitMs: 550 },
    { model: GEMINI_MODEL, waitMs: 1200 },
    { model: GEMINI_LITE_FALLBACK, waitMs: 0 },
  ];

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, waitMs } = attempts[i];
    try {
      return await ai.models.generateContent(buildRequest(model));
    } catch (err) {
      lastErr = err;
      if (!isRateLimitOrBusyError(err) || i === attempts.length - 1) {
        throw err;
      }
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
  }
  throw lastErr;
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function safeParseModelJson<T>(rawText: string): T | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]) as T;
    } catch {
      return null;
    }
  }
}

export interface ParsedCommandIntent {
  action_type: 'TRIP_PLAN' | 'LOST_SEARCH' | 'UNKNOWN';
  transcript: string;
  language_detected: 'en' | 'hi' | 'mr';
  origin_station: string | null;
  destination_landmark: string | null;
  passenger_count: number;
  lost_item_query: string | null;
}

export async function parseOneShotCommand(input: {
  audioBase64?: string;
  mimeType?: string;
  text?: string;
}): Promise<ParsedCommandIntent> {
  const ai = getClient();

  const systemInstruction = `You are a deterministic stateless intent & entity parser for Metro Saathi (Pune Metro transit & Lost-and-Found).
The user speaks or types ONE short command in English, Hindi, or Marathi (including Romanized Marathi/Hindi like "Mala Shaniwar Peth la jaycha ahe", "2 tickets to FC Road", "Majhi blue bag haravli", "Lost black wallet").
Classify strictly into:
- "TRIP_PLAN": User wants to travel, go somewhere, check fare/route, or book metro tickets in Pune.
- "LOST_SEARCH": User lost an item, forgot belongings on the metro, or is searching lost-and-found.
- "UNKNOWN": Unclear or unrelated input.

Rules:
- Extract "destination_landmark" as the clean destination name spoken/typed by the user (correct obvious typos only gently if unambiguous, or preserve generic names like "Phoenix Mall", "Symbiosis", "MIT College" WITHOUT picking one branch over another). Examples: "Ramwadi", "Phoenix Mall", "Shaniwar Peth", "FC Road", "Dagdusheth", "Koregaon Park", "Hinjewadi Phase 2".
- Extract "origin_station" ONLY if the user explicitly specifies a starting location, landmark, or station (e.g., "from Shaniwar Wada" -> "Shaniwar Wada", "from Vanaz" -> "Vanaz", "from my current location" -> "CURRENT_LOCATION"). If the user only says "I want to go to Ramwadi" or "take me to Phoenix Mall", set "origin_station" to null so their live GPS location is used automatically.
- Extract "passenger_count" as integer 1..6 (default 1).
- For LOST_SEARCH, summarize item keywords into "lost_item_query" (e.g., "blue Wildcraft backpack", "black leather wallet").
- Transcribe audio accurately into "transcript".
- Never generate conversational replies.`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (input.audioBase64 && input.mimeType) {
    parts.push({
      inlineData: {
        mimeType: input.mimeType,
        data: input.audioBase64,
      },
    });
    parts.push({
      text: 'Transcribe this audio command and extract the structured JSON intent.',
    });
  } else if (input.text) {
    parts.push({
      text: `Parse this commuter command into structured JSON: "${input.text}"`,
    });
  } else {
    throw new Error('Either audio or text command must be provided.');
  }

  const response = await generateWithRetry(ai, (model) => ({
    model,
    contents: { parts },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          action_type: {
            type: Type.STRING,
            enum: ['TRIP_PLAN', 'LOST_SEARCH', 'UNKNOWN'],
          },
          transcript: {
            type: Type.STRING,
            description: 'Verbatim or cleaned transcript of the user command.',
          },
          language_detected: {
            type: Type.STRING,
            enum: ['en', 'hi', 'mr'],
          },
          origin_station: {
            type: Type.STRING,
            nullable: true,
          },
          destination_landmark: {
            type: Type.STRING,
            nullable: true,
          },
          passenger_count: {
            type: Type.INTEGER,
          },
          lost_item_query: {
            type: Type.STRING,
            nullable: true,
          },
        },
        required: ['action_type', 'transcript', 'language_detected', 'passenger_count'],
      },
    },
  }));

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Empty JSON response from Gemini intent parser.');
  }

  const parsed = safeParseModelJson<ParsedCommandIntent>(rawText);
  if (!parsed) {
    return {
      action_type: 'UNKNOWN',
      transcript: input.text || '',
      language_detected: 'en',
      origin_station: null,
      destination_landmark: null,
      passenger_count: 1,
      lost_item_query: null,
    };
  }
  return {
    action_type: parsed.action_type || 'UNKNOWN',
    transcript: parsed.transcript || input.text || '',
    language_detected: parsed.language_detected || 'en',
    origin_station: parsed.origin_station || null,
    destination_landmark: parsed.destination_landmark || null,
    passenger_count: Math.min(6, Math.max(1, Number(parsed.passenger_count) || 1)),
    lost_item_query: parsed.lost_item_query || null,
  };
}

export interface WebPlaceCandidateHint {
  name: string;
  area: string;
  searchQuery: string;
}

export interface WebSearchGroundingResult {
  candidates: WebPlaceCandidateHint[];
  webSources: Array<{ title: string; uri: string }>;
}

export async function searchPunePlacesWithWebGrounding(
  query: string
): Promise<WebSearchGroundingResult> {
  const ai = getClient();
  const prompt = `Search the web for real locations in Pune / Pimpri-Chinchwad, Maharashtra matching the user's query: "${query}".
If multiple major branches or distinct places exist in Pune (for example: "Phoenix Mall" -> "Phoenix Marketcity Pune" in Viman Nagar AND "Phoenix Mall of the Millennium" in Wakad), list up to 4 distinct matches in Pune. If only one place exists, list just that one.
Return ONLY valid JSON matching this exact structure (no extra prose):
{
  "candidates": [
    {
      "name": "Official Place Name",
      "area": "Neighborhood / Suburb in Pune",
      "searchQuery": "Official Place Name, Neighborhood, Pune, Maharashtra"
    }
  ]
}`;

  const response = await generateWithRetry(ai, (model) => ({
    model,
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
    },
  }));

  const text = (response.text ?? '').trim();
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  let candidates: WebPlaceCandidateHint[] = [];
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as {
        candidates?: Array<{ name?: string; area?: string; searchQuery?: string }>;
      };
      if (Array.isArray(parsed.candidates)) {
        candidates = parsed.candidates
          .filter((c) => c?.name)
          .slice(0, 4)
          .map((c) => ({
            name: String(c.name).trim(),
            area: String(c.area || 'Pune').trim(),
            searchQuery: String(c.searchQuery || `${c.name}, ${c.area || ''}, Pune`).trim(),
          }));
      }
    } catch {
      candidates = [];
    }
  }

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const webSources: Array<{ title: string; uri: string }> = [];
  const seenUris = new Set<string>();
  for (const chunk of chunks as Array<{ web?: { uri?: string; title?: string } }>) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (uri && !seenUris.has(uri)) {
      seenUris.add(uri);
      webSources.push({ title: title || 'Web Source', uri });
    }
  }

  return { candidates, webSources: webSources.slice(0, 4) };
}

export interface StaffExtractedItem {
  category: string;
  primary_color: string;
  public_summary: string;
  secret_verification_detail: string;
  verification_question: string;
  search_tags: string[];
}

export async function extractFoundItemFromPhoto(input: {
  imageBase64: string;
  mimeType: string;
  stationName: string;
}): Promise<StaffExtractedItem> {
  const ai = getClient();

  const systemInstruction = `You are a vision cataloger for Pune Metro Lost-and-Found.
Analyze the uploaded photo of a recovered item at ${input.stationName} station and return strict JSON:
- category: Short noun (e.g., "Backpack", "Wallet", "Electronics", "Water Bottle", "Umbrella", "Keys", "Watch").
- primary_color: Dominant visible color(s).
- public_summary: One factual sentence describing the item publicly WITHOUT revealing the secret verification detail (no stickers, hidden notes, or specific keychain details!).
- secret_verification_detail: One specific, verifiable visual detail visible in the photo (e.g., a keychain, sticker, inner note, brand mark, or sleeve color) that only the real owner would know.
- verification_question: One clear, concise question asking the claimant about that secret_verification_detail without giving the answer away.
- search_tags: 5 to 8 lowercase keywords (item type, color, brand if visible, common synonyms).`;

  const response = await generateWithRetry(ai, (model) => ({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: input.mimeType,
            data: input.imageBase64,
          },
        },
        {
          text: 'Extract the structured lost-and-found catalog record from this photograph.',
        },
      ],
    },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          primary_color: { type: Type.STRING },
          public_summary: { type: Type.STRING },
          secret_verification_detail: { type: Type.STRING },
          verification_question: { type: Type.STRING },
          search_tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'category',
          'primary_color',
          'public_summary',
          'secret_verification_detail',
          'verification_question',
          'search_tags',
        ],
      },
    },
  }));

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Empty JSON response from Gemini vision extractor.');
  }
  const extracted = safeParseModelJson<StaffExtractedItem>(rawText);
  if (!extracted) {
    throw new Error('Could not parse item details from image.');
  }
  return extracted;
}

export async function verifyOwnershipAnswerWithAI(input: {
  question: string;
  secretDetail: string;
  userAnswer: string;
}): Promise<{ verified: boolean; confidenceNote: string }> {
  const normalizedSecret = input.secretDetail.toLowerCase();
  const normalizedAnswer = input.userAnswer.trim().toLowerCase();

  if (!normalizedAnswer) {
    return { verified: false, confidenceNote: 'Please enter a short answer.' };
  }

  // Fast deterministic token overlap check first
  const answerTokens = normalizedAnswer.split(/\s+/).filter((t) => t.length >= 3);
  const exactOverlap = answerTokens.some((tok) => normalizedSecret.includes(tok));
  if (exactOverlap && answerTokens.length >= 1) {
    return { verified: true, confidenceNote: 'Detail matched.' };
  }

  // Semantic check via Gemini 2.5 Flash for multilingual / paraphrased answers
  try {
    const ai = getClient();
    const response = await generateWithRetry(ai, (model) => ({
      model,
      contents: `Verification question asked to commuter: "${input.question}"
Ground truth secret detail on item: "${input.secretDetail}"
Commuter's answer (may be in English, Hindi, or Marathi): "${input.userAnswer}"
Does the commuter's answer reasonably identify the ground truth detail?`,
      config: {
        systemInstruction:
          'You are an anti-theft ownership verifier. Accept multilingual synonyms (e.g. "lal" = "red", "cycle" = "bicycle", "narangi" = "orange", "pila" = "yellow"). Reject vague guesses or wrong colors/objects.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verified: { type: Type.BOOLEAN },
            confidenceNote: { type: Type.STRING },
          },
          required: ['verified', 'confidenceNote'],
        },
      },
    }));
    const parsed = safeParseModelJson<{
      verified: boolean;
      confidenceNote: string;
    }>(response.text ?? '{}');
    return {
      verified: Boolean(parsed?.verified),
      confidenceNote:
        parsed?.confidenceNote || (parsed?.verified ? 'Verified' : 'Detail did not match.'),
    };
  } catch {
    return {
      verified: false,
      confidenceNote: 'Could not verify match against station record.',
    };
  }
}
