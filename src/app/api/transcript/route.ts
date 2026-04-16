import { NextRequest, NextResponse } from 'next/server';
import { YoutubeTranscript } from 'youtube-transcript';
import { ProxyAgent, setGlobalDispatcher } from 'undici';
import { parseYoutubeId, segmentTranscript } from '@/lib/dictation';

const proxyUrl = process.env.YOUTUBE_PROXY_URL;
const useProxy = process.env.YOUTUBE_USE_PROXY === '1' && Boolean(proxyUrl);

if (useProxy && proxyUrl) {
  setGlobalDispatcher(new ProxyAgent(proxyUrl));
}

async function fetchTranscriptWithFallback(videoId: string) {
  const attempts: Array<{ lang?: string }> = [{ lang: 'en' }, {}];
  let lastError: unknown = null;

  for (const option of attempts) {
    try {
      const transcript = await YoutubeTranscript.fetchTranscript(videoId, option);
      if (transcript.length > 0) {
        return transcript;
      }
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError ?? new Error('未找到可用字幕');
}

function mapTranscriptError(rawMessage: string): string {
  if (/fetch failed|ECONNRESET|ENOTFOUND|ETIMEDOUT/i.test(rawMessage)) {
    return '无法连接 YouTube。请确认代理可用，并在环境变量中设置 YOUTUBE_PROXY_URL。';
  }

  if (/Transcript is disabled on this video/i.test(rawMessage)) {
    return useProxy
      ? '该视频字幕当前不可访问，可能被 YouTube 风控限制。请稍后重试，或更换可公开访问字幕的视频。'
      : '该视频字幕在当前服务器网络下不可访问。这与您本机能否打开 YouTube 无直接关系；本接口运行在 Vercel 服务器。可选择配置公网代理（YOUTUBE_USE_PROXY=1 + YOUTUBE_PROXY_URL）或更换可公开访问字幕的视频。';
  }

  return rawMessage;
}

export async function POST(request: NextRequest) {
  try {
    const { url } = await request.json();
    const videoId = parseYoutubeId(url ?? '');

    if (!videoId) {
      return NextResponse.json({ error: '无效的 YouTube 链接' }, { status: 400 });
    }

    const transcript = await fetchTranscriptWithFallback(videoId);

    if (!transcript.length) {
      return NextResponse.json({ error: '未找到可用字幕' }, { status: 404 });
    }

    const segments = segmentTranscript(transcript);

    return NextResponse.json({
      videoId,
      count: segments.length,
      segments,
    });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : '字幕获取失败';
    const message = mapTranscriptError(rawMessage);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
