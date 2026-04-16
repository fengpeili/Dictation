export type TranscriptItem = {
  text: string;
  offset: number;
  duration: number;
};

export type SentenceSegment = {
  id: number;
  text: string;
  start: number;
  end: number;
};

const ENDING_PUNCTUATION = /[.!?][\]\"')]*$/;

function toSeconds(value: number): number {
  // youtube-transcript may return timestamps in milliseconds.
  return value > 1000 ? value / 1000 : value;
}

export function parseYoutubeId(input: string): string | null {
  try {
    const url = new URL(input.trim());

    if (url.hostname.includes('youtu.be')) {
      return url.pathname.replace('/', '') || null;
    }

    if (url.hostname.includes('youtube.com')) {
      return url.searchParams.get('v');
    }

    return null;
  } catch {
    return null;
  }
}

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function segmentTranscript(items: TranscriptItem[]): SentenceSegment[] {
  const segments: SentenceSegment[] = [];
  let bufferText = '';
  let bufferStart = 0;
  let bufferEnd = 0;

  for (const item of items) {
    const cleaned = normalizeSpaces(item.text.replace(/&amp;#39;/g, "'"));
    if (!cleaned) continue;

    const itemStart = toSeconds(item.offset);
    const itemEnd = itemStart + toSeconds(item.duration);

    if (!bufferText) {
      bufferStart = itemStart;
    }

    bufferText = normalizeSpaces(`${bufferText} ${cleaned}`);
    bufferEnd = itemEnd;

    const isLong = bufferEnd - bufferStart >= 9;
    const hasEndingPunctuation = ENDING_PUNCTUATION.test(cleaned);

    if (hasEndingPunctuation || isLong) {
      segments.push({
        id: segments.length + 1,
        text: bufferText,
        start: Number(bufferStart.toFixed(2)),
        end: Number(bufferEnd.toFixed(2)),
      });
      bufferText = '';
      bufferStart = 0;
      bufferEnd = 0;
    }
  }

  if (bufferText) {
    segments.push({
      id: segments.length + 1,
      text: bufferText,
      start: Number(bufferStart.toFixed(2)),
      end: Number(bufferEnd.toFixed(2)),
    });
  }

  return segments;
}

export function normalizeForCompare(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function scoreDictation(expected: string, actual: string): {
  accuracy: number;
  expectedWords: string[];
  actualWords: string[];
} {
  const expectedWords = normalizeForCompare(expected).split(' ').filter(Boolean);
  const actualWords = normalizeForCompare(actual).split(' ').filter(Boolean);

  if (expectedWords.length === 0) {
    return { accuracy: 0, expectedWords, actualWords };
  }

  let matchCount = 0;
  const maxLen = Math.max(expectedWords.length, actualWords.length);

  for (let i = 0; i < maxLen; i += 1) {
    if (expectedWords[i] === actualWords[i]) {
      matchCount += 1;
    }
  }

  const accuracy = Math.round((matchCount / expectedWords.length) * 100);
  return { accuracy, expectedWords, actualWords };
}
