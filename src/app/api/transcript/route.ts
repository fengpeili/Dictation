import { NextRequest, NextResponse } from 'next/server';
import { YoutubeTranscript } from 'youtube-transcript';
import { ProxyAgent, setGlobalDispatcher } from 'undici';
import { parseYoutubeId, segmentTranscript } from '@/lib/dictation';

const proxyUrl = process.env.YOUTUBE_PROXY_URL ?? process.env.HTTPS_PROXY ?? process.env.HTTP_PROXY;
if (proxyUrl) {
  setGlobalDispatcher(new ProxyAgent(proxyUrl));
}

export async function POST(request: NextRequest) {
  try {
    const { url } = await request.json();
    const videoId = parseYoutubeId(url ?? '');

    if (!videoId) {
      return NextResponse.json({ error: '无效的 YouTube 链接' }, { status: 400 });
    }

    const transcript = await YoutubeTranscript.fetchTranscript(videoId, {
      lang: 'en',
    });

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
    const message = /fetch failed|ECONNRESET|ENOTFOUND|ETIMEDOUT/i.test(rawMessage)
      ? '无法连接 YouTube。请确认代理已开启，并在启动命令里设置 YOUTUBE_PROXY_URL（例如 http://127.0.0.1:7890）。'
      : rawMessage;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
