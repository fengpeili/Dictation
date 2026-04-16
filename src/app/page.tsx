'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SentenceSegment } from '@/lib/dictation';

type ApiResponse = {
  videoId: string;
  count: number;
  segments: SentenceSegment[];
  error?: string;
};

type FillExercise = {
  words: string[];
  blankIndexes: number[];
};

type BlankState = 'idle' | 'typing' | 'correct' | 'wrong' | 'revealed';

type YouTubePlayer = {
  destroy: () => void;
  loadVideoById: (opts: { videoId: string; startSeconds?: number; endSeconds?: number }) => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  setPlaybackRate: (rate: number) => void;
};

declare global {
  interface Window {
    YT?: {
      Player: new (elementId: string, config: Record<string, unknown>) => YouTubePlayer;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const BLANK_RATES = [90, 70, 50, 30] as const;
const PLAYBACK_RATES = [1, 0.75, 0.5] as const;
const LOOP_COUNTS = [1, 2, 3, 5] as const;

function splitWords(text: string): string[] {
  return text
    .replace(/[^a-zA-Z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']/g, '');
}

function buildExercise(text: string, blankRate: number): FillExercise {
  const words = splitWords(text);
  const blankCount = Math.max(1, Math.round((words.length * blankRate) / 100));
  const indexes = words.map((_, idx) => idx);

  for (let i = indexes.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexes[i], indexes[j]] = [indexes[j], indexes[i]];
  }

  return {
    words,
    blankIndexes: indexes.slice(0, blankCount).sort((a, b) => a - b),
  };
}

function inputWidth(word: string): string {
  const chars = Math.min(Math.max(word.length, 3), 12);
  return `${chars + 1}ch`;
}

export default function Page() {
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [videoId, setVideoId] = useState('');
  const [segments, setSegments] = useState<SentenceSegment[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [blankRate, setBlankRate] = useState<(typeof BLANK_RATES)[number]>(70);
  const [playbackRate, setPlaybackRate] = useState<(typeof PLAYBACK_RATES)[number]>(1);
  const [loopCount, setLoopCount] = useState<(typeof LOOP_COUNTS)[number]>(2);
  const [exercise, setExercise] = useState<FillExercise | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [playerReady, setPlayerReady] = useState(false);

  const current = segments[index];
  const playerRef = useRef<YouTubePlayer | null>(null);
  const blankInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resultText = useMemo(() => {
    if (!current || accuracy === null || !exercise) return '';
    return `填空准确率 ${accuracy}%`;
  }, [accuracy, current, exercise]);

  function isSentenceAllCorrect(): boolean {
    if (!exercise) return false;
    for (const blankIndex of exercise.blankIndexes) {
      const expected = normalizeWord(exercise.words[blankIndex]);
      const actual = normalizeWord(answers[blankIndex] ?? '');
      if (!expected || expected !== actual) return false;
    }
    return exercise.blankIndexes.length > 0;
  }

  useEffect(() => {
    if (!current) return;
    setExercise(buildExercise(current.text, blankRate));
    setAnswers({});
    setRevealed(new Set());
    setAccuracy(null);
  }, [current, blankRate]);

  useEffect(() => {
    if (!exercise || !exercise.blankIndexes.length) return;
    const first = exercise.blankIndexes[0];
    const timer = setTimeout(() => blankInputRefs.current[first]?.focus(), 0);
    return () => clearTimeout(timer);
  }, [exercise]);

  useEffect(() => {
    const existing = document.querySelector('script[data-youtube-api="true"]');

    const createPlayer = () => {
      if (!window.YT || playerRef.current) return;
      playerRef.current = new window.YT.Player('youtube-player', {
        videoId,
        playerVars: { rel: 0, modestbranding: 1 },
        events: {
          onReady: () => {
            setPlayerReady(true);
          },
        },
      });
    };

    if (window.YT) {
      createPlayer();
      return;
    }

    window.onYouTubeIframeAPIReady = createPlayer;

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.dataset.youtubeApi = 'true';
      document.body.appendChild(script);
    }

    return () => {
      window.onYouTubeIframeAPIReady = undefined;
    };
  }, [videoId]);

  useEffect(() => {
    return () => {
      if (loopTimerRef.current) clearTimeout(loopTimerRef.current);
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (playerReady && playerRef.current) {
      playerRef.current.setPlaybackRate(playbackRate);
    }
  }, [playbackRate, playerReady]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // macOS style shortcuts:
      // Option+P: play current sentence
      // Option+N: next sentence
      // Option+V: reveal current focused blank (or first blank)
      if (!event.altKey || event.metaKey || event.ctrlKey) return;

      const key = event.key.toLowerCase();
      if (key === 'p') {
        event.preventDefault();
        playCurrent();
      }
      if (key === 'n') {
        event.preventDefault();
        gotoSentence(index + 1);
      }
      if (key === 'v') {
        event.preventDefault();
        revealFocusedBlank();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, exercise, videoId, playerReady, playbackRate, loopCount, segments, current, answers, revealed]);

  async function loadTranscript() {
    setLoading(true);
    setError('');
    setAccuracy(null);

    try {
      const response = await fetch('/api/transcript', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl }),
      });

      const data = (await response.json()) as ApiResponse;
      if (!response.ok) throw new Error(data.error ?? '加载失败');

      setVideoId(data.videoId);
      setSegments(data.segments);
      setIndex(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }

  function stopLoopPlayback() {
    if (loopTimerRef.current) {
      clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    playerRef.current?.pauseVideo();
  }

  function playSentence(segment: SentenceSegment) {
    if (!playerRef.current || !videoId) return;

    stopLoopPlayback();
    playerRef.current.loadVideoById({
      videoId,
      startSeconds: segment.start,
      endSeconds: segment.end,
    });
    playerRef.current.setPlaybackRate(playbackRate);

    let played = 0;
    const durationMs = Math.max(300, ((segment.end - segment.start) / playbackRate) * 1000);

    const runLoop = () => {
      if (!playerRef.current) return;
      played += 1;
      playerRef.current.seekTo(segment.start, true);
      playerRef.current.playVideo();

      loopTimerRef.current = setTimeout(() => {
        if (!playerRef.current) return;
        playerRef.current.pauseVideo();
        if (played < loopCount) {
          runLoop();
        }
      }, durationMs + 120);
    };

    runLoop();
  }

  function playCurrent() {
    if (!current) return;
    playSentence(current);
  }

  function gotoSentence(next: number) {
    if (next < 0 || next >= segments.length) return;
    setIndex(next);
    setTimeout(() => playSentence(segments[next]), 0);
  }

  function focusNextBlank(currentWordIndex: number) {
    if (!exercise) return;
    const currentBlankPos = exercise.blankIndexes.indexOf(currentWordIndex);
    if (currentBlankPos === -1) return;
    const nextWordIndex = exercise.blankIndexes[currentBlankPos + 1];
    if (nextWordIndex !== undefined) {
      blankInputRefs.current[nextWordIndex]?.focus();
    }
  }

  function onAnswerChange(wordIndex: number, value: string) {
    const expected = normalizeWord(exercise?.words[wordIndex] ?? '');
    const actual = normalizeWord(value);

    setAnswers((prev) => ({ ...prev, [wordIndex]: value }));

    if (expected && actual === expected) {
      focusNextBlank(wordIndex);
    }
  }

  function onBlankKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    if (!isSentenceAllCorrect()) return;
    event.preventDefault();
    gotoSentence(index + 1);
  }

  function revealWord(wordIndex: number) {
    setRevealed((prev) => new Set(prev).add(wordIndex));
  }

  function revealFocusedBlank() {
    if (!exercise) return;

    const active = document.activeElement;
    if (active instanceof HTMLInputElement) {
      const idx = Number(active.dataset.wordIndex ?? '');
      if (Number.isFinite(idx) && exercise.blankIndexes.includes(idx)) {
        revealWord(idx);
        return;
      }
    }

    const firstBlank = exercise.blankIndexes[0];
    if (firstBlank !== undefined) {
      blankInputRefs.current[firstBlank]?.focus();
      revealWord(firstBlank);
    }
  }

  function getBlankState(wordIndex: number): BlankState {
    if (!exercise) return 'idle';
    if (revealed.has(wordIndex)) return 'revealed';

    const expected = normalizeWord(exercise.words[wordIndex]);
    const actual = normalizeWord(answers[wordIndex] ?? '');

    if (!actual) return 'idle';
    if (actual === expected) return 'correct';
    if (actual.length >= expected.length) return 'wrong';
    return 'typing';
  }

  function checkFillAnswers() {
    if (!exercise) return;
    let correct = 0;

    for (const blankIndex of exercise.blankIndexes) {
      const expected = normalizeWord(exercise.words[blankIndex]);
      const actual = normalizeWord(answers[blankIndex] ?? '');
      if (expected && expected === actual) correct += 1;
    }

    setAccuracy(exercise.blankIndexes.length ? Math.round((correct / exercise.blankIndexes.length) * 100) : 0);
  }

  return (
    <main className='page'>
      <section className='hero'>
        <p className='eyebrow'>Sentence-by-sentence dictation</p>
        <h1>YouTube Dictation</h1>
        <p className='subtle'>把 YouTube 视频变成极简听写练习。</p>
      </section>

      <section className='composer'>
        <input
          className='underlineField'
          value={youtubeUrl}
          onChange={(event) => setYoutubeUrl(event.target.value)}
          placeholder='贴入 YouTube 链接'
        />
        <button className='primaryButton' disabled={loading || !youtubeUrl.trim()} onClick={loadTranscript}>
          {loading ? '加载中...' : '加载字幕'}
        </button>
      </section>

      {error ? <p className='errorText'>{error}</p> : null}

      <section className='playerSection'>
        <div id='youtube-player' className='playerSurface' />

        <div className='toolbarOneLine'>
          <div className='toolbarLeft'>
            <button className='ghostButton' onClick={() => gotoSentence(index - 1)}>
              上一句
            </button>
            <button className='primaryButton' onClick={playCurrent} disabled={!current || !playerReady}>
              播放当前句 (⌥P)
            </button>
            <button className='ghostButton' onClick={() => gotoSentence(index + 1)}>
              下一句 (⌥N)
            </button>
            <button className='ghostButton' onClick={revealFocusedBlank} disabled={!exercise}>
              看一眼 (⌥V)
            </button>
          </div>

          <div className='toolbarRight'>
            <div className='controlsInline'>
              <span className='label'>倍速</span>
              {PLAYBACK_RATES.map((rate) => (
                <button
                  key={rate}
                  className={playbackRate === rate ? 'chipButton chipButton-active' : 'chipButton'}
                  onClick={() => setPlaybackRate(rate)}
                >
                  {rate}x
                </button>
              ))}
            </div>

            <div className='controlsInline'>
              <span className='label'>循环</span>
              <select
                className='selectControl'
                value={loopCount}
                onChange={(e) => setLoopCount(Number(e.target.value) as (typeof LOOP_COUNTS)[number])}
              >
                {LOOP_COUNTS.map((count) => (
                  <option key={count} value={count}>
                    {count} 次
                  </option>
                ))}
              </select>
            </div>

            <div className='controlsInline'>
              <span className='label'>挖空</span>
              <select
                className='selectControl'
                value={blankRate}
                onChange={(e) => setBlankRate(Number(e.target.value) as (typeof BLANK_RATES)[number])}
              >
                {BLANK_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}%
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {current && exercise ? (
        <section className='exerciseSection'>
          <div className='wordStream'>
            {exercise.words.map((word, wordIndex) => {
              const isBlank = exercise.blankIndexes.includes(wordIndex);

              if (!isBlank) {
                return (
                  <span key={`${word}-${wordIndex}`} className='plainWord'>
                    {word}
                  </span>
                );
              }

              const blankState = getBlankState(wordIndex);
              const showReveal = blankState === 'wrong' && !revealed.has(wordIndex);

              return (
                <span key={`blank-${wordIndex}`} className='blankCluster'>
                  <input
                    ref={(node) => {
                      blankInputRefs.current[wordIndex] = node;
                    }}
                    data-word-index={wordIndex}
                    className={`underlineBlank underlineBlank-${blankState}`}
                    style={{ width: inputWidth(word) }}
                    value={answers[wordIndex] ?? ''}
                    onChange={(event) => onAnswerChange(wordIndex, event.target.value)}
                    onKeyDown={onBlankKeyDown}
                    placeholder=''
                    autoComplete='off'
                  />
                  {blankState === 'correct' ? <span className='feedback feedback-correct'>✓</span> : null}
                  {blankState === 'wrong' ? <span className='feedback feedback-wrong'>✗</span> : null}
                  {showReveal ? (
                    <button className='tinyButton' onClick={() => revealWord(wordIndex)}>
                      看一眼
                    </button>
                  ) : null}
                  {blankState === 'revealed' ? <span className='revealedText'>{word}</span> : null}
                </span>
              );
            })}
          </div>

          <div className='footerRow'>
            <button className='ghostButton' onClick={checkFillAnswers}>检查本句</button>
            {resultText ? <span className='resultText'>{resultText}</span> : null}
          </div>
          <div className='sentenceMeta sentenceMetaBottom'>
            <span>第 {index + 1} / {segments.length} 句</span>
            <span>{current.start}s - {current.end}s</span>
          </div>
        </section>
      ) : null}
    </main>
  );
}
