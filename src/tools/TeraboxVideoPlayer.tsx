import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Play, Pause, Volume2, VolumeX, Maximize, Minimize, Settings,
  SkipBack, SkipForward, AlertTriangle, Check, Copy, RotateCcw,
  Clipboard, Film, CheckCircle2, ShieldCheck, Zap, HelpCircle, Loader2
} from 'lucide-react';
import Hls from 'hls.js';
import './tools.css';
import './VideoPlayer.css';

interface GatewayResolveData {
  name?: string;
  size?: number | string;
  thumb?: string;
  dlink?: string;
  fid?: string;
  uk?: string;
  shareid?: string;
  surl?: string;
  hasHls?: boolean;
  availableQualities?: string[];
  defaultQuality?: QualityOption;
  hasDirectStream?: boolean;
}

type QualityOption = '1080' | '720' | '480' | '360' | 'original';

const QUALITY_OPTIONS: Array<{ id: QualityOption; label: string; shortLabel: string }> = [
  { id: 'original', label: 'Original HD (MP4)', shortLabel: 'Original HD' },
  { id: '1080', label: '1080p Full HD', shortLabel: '1080p' },
  { id: '720', label: '720p HD', shortLabel: '720p' },
  { id: '480', label: '480p Fast', shortLabel: '480p' },
  { id: '360', label: '360p Lite', shortLabel: '360p' },
];

export default function TeraboxVideoPlayer() {
  const [inputUrl, setInputUrl] = useState<string>('');
  const [gatewayUrl, setGatewayUrl] = useState<string>(() => {
    const envUrl = import.meta.env.VITE_GATEWAY_URL;
    if (!envUrl || envUrl.includes('workers.dev') || envUrl.includes('railway.app')) {
      return '';
    }
    return envUrl;
  });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [metadata, setMetadata] = useState<GatewayResolveData | null>(null);
  const [currentSurl, setCurrentSurl] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [pastedFeedback, setPastedFeedback] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  // Playback States
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [volume] = useState<number>(0.9);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [selectedQuality, setSelectedQuality] = useState<QualityOption>('720');
  const [availableQualities, setAvailableQualities] = useState<string[]>([]);
  const [hasHlsSupport, setHasHlsSupport] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastTimeUpdateRef = useRef<number>(0);
  const playAttemptIdRef = useRef<number>(0);
  const nativeTimeoutRef = useRef<number | null>(null);

  // Load saved gateway URL on mount
  useEffect(() => {
    const saved = localStorage.getItem('protoolbox_gateway_url') || localStorage.getItem('toolsathi_gateway_url');
    if (saved && (saved.includes('workers.dev') || saved.includes('railway.app') || saved.includes('propdigital360.in'))) {
      localStorage.removeItem('protoolbox_gateway_url');
      localStorage.removeItem('toolsathi_gateway_url');
      setGatewayUrl('');
    } else if (saved) {
      setGatewayUrl(saved);
    }
  }, []);

  // Helper: Extract surl from any TeraBox URL variant
  const extractSurl = (rawUrl: string): string => {
    const clean = rawUrl.trim();
    // 1. Matches /s/1ABC or /s/ABC
    const sMatch = clean.match(/\/s\/([a-zA-Z0-9_-]+)/);
    if (sMatch && sMatch[1]) return sMatch[1];
    // 2. Matches ?surl=1ABC or &surl=ABC
    const surlMatch = clean.match(/[?&]surl=([a-zA-Z0-9_-]+)/);
    if (surlMatch && surlMatch[1]) return surlMatch[1];
    // 3. Fallback: if user pasted only the ID code (e.g. 1KRZZkjHRVvQ1wk)
    const bare = clean.replace(/https?:\/\/[^\/]+/i, '').replace(/[^a-zA-Z0-9_-]/g, '');
    return bare || clean;
  };

  const formatBytes = (bytes?: number | string): string => {
    if (!bytes) return '';
    const num = typeof bytes === 'string' ? parseInt(bytes, 10) : bytes;
    if (isNaN(num) || num <= 0) return '';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(num) / Math.log(k));
    return parseFloat((num / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const formatSeconds = (sec: number): string => {
    if (isNaN(sec) || sec <= 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Clipboard Paste Handler — just paste, user taps Play manually
  const handlePasteFromClipboard = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          const trimmed = text.trim();
          setInputUrl(trimmed);
          setPastedFeedback(true);
          setTimeout(() => setPastedFeedback(false), 2000);
        }
      }
    } catch (err) {
      console.warn('Clipboard read permission denied or unavailable:', err);
    }
  };

  const getApiBase = useCallback(() => {
    const cleanGateway = gatewayUrl.replace(/\/$/, '');
    return cleanGateway ? `${cleanGateway}/api/terabox.php` : '/api/terabox.php';
  }, [gatewayUrl]);

  const attachAndPlayStream = useCallback((
    streamUrl: string,
    options?: {
      forceHls?: boolean;
      fallbackMp4Url?: string;
      fallbackHlsUrl?: string;
      startTimeoutMs?: number;
      resumeAt?: number;
    }
  ) => {
    const video = videoRef.current;
    if (!video) return;

    const attemptId = ++playAttemptIdRef.current;
    const forceHls = options?.forceHls ?? false;
    const fallbackMp4Url = options?.fallbackMp4Url;
    const fallbackHlsUrl = options?.fallbackHlsUrl;
    const startTimeoutMs = options?.startTimeoutMs ?? 0;
    const resumeAt = options?.resumeAt ?? 0;

    if (nativeTimeoutRef.current !== null) {
      window.clearTimeout(nativeTimeoutRef.current);
      nativeTimeoutRef.current = null;
    }

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setErrorMessage(null);
    setIsLoading(true);

    const isExplicitHls = forceHls || streamUrl.includes('.m3u8') || streamUrl.includes('mode=m3u8');

    const playNative = (nativeUrl: string, retriesLeft = 1, timeoutMs = 0) => {
      if (attemptId !== playAttemptIdRef.current) return;

      if (nativeTimeoutRef.current !== null) {
        window.clearTimeout(nativeTimeoutRef.current);
        nativeTimeoutRef.current = null;
      }

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      video.pause();
      video.onerror = null;
      video.src = nativeUrl;
      video.preload = 'auto';
      video.volume = volume;
      video.playbackRate = playbackSpeed;
      video.load();

      let started = false;
      const clearNativeTimeout = () => {
        if (nativeTimeoutRef.current !== null) {
          window.clearTimeout(nativeTimeoutRef.current);
          nativeTimeoutRef.current = null;
        }
      };

      const startPlaybackNow = () => {
        if (started || attemptId !== playAttemptIdRef.current) return;
        started = true;
        clearNativeTimeout();
        if (resumeAt > 0 && isFinite(video.duration) && resumeAt < video.duration) {
          video.currentTime = resumeAt;
        }
        setIsLoading(false);
        setIsBuffering(false);
        video.playbackRate = playbackSpeed;
        video.play().then(() => setIsPlaying(true)).catch(() => {
          setIsPlaying(false);
        });
      };

      const onCanPlay = () => {
        video.removeEventListener('canplay', onCanPlay);
        video.removeEventListener('loadeddata', onCanPlay);
        startPlaybackNow();
      };

      video.addEventListener('loadeddata', onCanPlay);
      video.addEventListener('canplay', onCanPlay);

      if (timeoutMs > 0 && fallbackHlsUrl) {
        nativeTimeoutRef.current = window.setTimeout(() => {
          if (started || attemptId !== playAttemptIdRef.current) return;
          video.removeEventListener('canplay', onCanPlay);
          video.removeEventListener('loadeddata', onCanPlay);
          video.onerror = null;
          video.pause();
          video.removeAttribute('src');
          video.load();
          setSelectedQuality('360');
          setStatusText('Direct HD slow, switching to 360p fast stream...');
          attachAndPlayStream(fallbackHlsUrl, {
            forceHls: true,
            fallbackMp4Url: nativeUrl,
            resumeAt,
          });
        }, timeoutMs);
      }

      video.onerror = () => {
        if (attemptId !== playAttemptIdRef.current) return;
        clearNativeTimeout();
        const err = video.error;
        if (err && err.code === 1) return;

        if (retriesLeft > 0) {
          const sep = nativeUrl.includes('?') ? '&' : '?';
          setStatusText('Reconnecting stream...');
          playNative(`${nativeUrl}${sep}r=${Date.now()}`, retriesLeft - 1, 0);
          return;
        }

        if (fallbackHlsUrl) {
          setSelectedQuality('360');
          setStatusText('Switching to fast stream...');
          attachAndPlayStream(fallbackHlsUrl, {
            forceHls: true,
            resumeAt,
          });
          return;
        }

        setIsLoading(false);
        setIsBuffering(false);
        setErrorMessage('Failed to load video stream. The link may have expired or the server connection timed out. Tap Try Again below.');
      };
    };

    if (isExplicitHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startPosition: resumeAt > 0 ? resumeAt : -1,
        backBufferLength: 15,
        maxBufferLength: 12,
        maxMaxBufferLength: 25,
        maxBufferSize: 20 * 1000 * 1000,
        startLevel: -1,
        capLevelToPlayerSize: false,
        abrEwmaDefaultEstimate: 5000000,
        fragLoadingTimeOut: 12000,
        fragLoadingMaxRetry: 3,
        manifestLoadingTimeOut: 10000,
        manifestLoadingMaxRetry: 2,
      });

      hls.loadSource(streamUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (attemptId !== playAttemptIdRef.current) return;
        setIsLoading(false);
        setIsBuffering(false);
        video.volume = volume;
        video.playbackRate = playbackSpeed;
        video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      });

      let fatalRetries = 0;
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (attemptId !== playAttemptIdRef.current || !data.fatal) return;

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && fatalRetries < 1) {
          fatalRetries += 1;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && fatalRetries < 1) {
          fatalRetries += 1;
          hls.recoverMediaError();
          return;
        }

        // Seamless fallback to Range-chunked direct MP4 stream
        hls.destroy();
        hlsRef.current = null;
        if (fallbackMp4Url) {
          setStatusText('Switching to direct stream...');
          setSelectedQuality('original');
          playNative(fallbackMp4Url);
        } else {
          setIsLoading(false);
          setIsBuffering(false);
          setErrorMessage('Failed to load video stream. Tap Try Again below.');
        }
      });

      hlsRef.current = hls;
    } else if (isExplicitHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = streamUrl;
      video.onloadeddata = () => {
        if (attemptId !== playAttemptIdRef.current) return;
        if (resumeAt > 0 && isFinite(video.duration) && resumeAt < video.duration) {
          video.currentTime = resumeAt;
        }
        setIsLoading(false);
        setIsBuffering(false);
        video.playbackRate = playbackSpeed;
        video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      };
      video.onerror = () => {
        if (attemptId !== playAttemptIdRef.current) return;
        if (fallbackMp4Url) {
          setSelectedQuality('original');
          playNative(fallbackMp4Url);
        } else {
          setIsLoading(false);
          setErrorMessage('Failed to load video stream. Tap Try Again below.');
        }
      };
    } else {
      playNative(fallbackMp4Url || streamUrl, fallbackHlsUrl ? 0 : 1, startTimeoutMs);
    }
  }, [volume, playbackSpeed]);

  // Skip forward or backward by seconds
  const skipTime = (seconds: number) => {
    if (!videoRef.current) return;
    const newTime = Math.min(Math.max(videoRef.current.currentTime + seconds, 0), duration || 99999);
    videoRef.current.currentTime = newTime;
    setCurrentTime(newTime);
    resetControlsTimeout();
  };

  // Core play logic: resolve first, use fast HLS streaming for large/instant playback with Range MP4 fallback
  const startPlayback = useCallback(async (rawUrl: string) => {
    const raw = rawUrl.trim();
    if (!raw) return;

    setErrorMessage(null);
    setIsLoading(true);
    setStatusText('Resolving TeraBox link...');

    // Direct files (.mp4 or direct .m3u8)
    if (raw.endsWith('.mp4') || raw.endsWith('.webm') || raw.includes('.m3u8')) {
      setCurrentSurl('');
      setHasHlsSupport(raw.includes('.m3u8'));
      setMetadata({ name: raw.split('/').pop() || 'Direct Video' });
      setPlayerVisible(true);
      attachAndPlayStream(raw);
      return;
    }

    const surl = extractSurl(raw);
    const apiBase = getApiBase();
    const resolveParam = surl && !raw.includes('?') && raw.includes('/s/')
      ? `surl=${encodeURIComponent(surl)}`
      : `url=${encodeURIComponent(raw)}`;
    const resolveUrl = `${apiBase}?mode=resolve&${resolveParam}&t=${Date.now()}`;

    try {
      setStatusText('Fetching video info...');
      const resolveRes = await fetch(resolveUrl, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(20000)
      });

      let resolveJson: any = null;
      try { resolveJson = await resolveRes.json(); } catch {}

      if (!resolveRes.ok || (resolveJson && resolveJson.error)) {
        const errMsg = resolveJson?.error || `Gateway error (HTTP ${resolveRes.status})`;
        setIsLoading(false);
        setStatusText('');
        setErrorMessage(errMsg);
        setPlayerVisible(true);
        return;
      }

      const fileData = resolveJson?.data || resolveJson?.list?.[0] || resolveJson || {};
      const resolvedSurl = fileData.surl || surl;
      setCurrentSurl(resolvedSurl);

      const hlsAvailable = Boolean(fileData.hasHls);
      const qualities: string[] = Array.isArray(fileData.availableQualities) ? fileData.availableQualities : [];
      const hasDirect = Boolean(fileData.hasDirectStream || fileData.dlink);
      const bestDefault: QualityOption = fileData.defaultQuality && ['1080', '720', '480', '360', 'original'].includes(fileData.defaultQuality)
        ? fileData.defaultQuality
        : (hlsAvailable ? (qualities[0] as QualityOption || '480') : 'original');

      setHasHlsSupport(hlsAvailable);
      setAvailableQualities(qualities);

      setMetadata({
        name: fileData.name || fileData.file_name || fileData.server_filename || fileData.title || 'TeraBox Video',
        size: fileData.size || fileData.sizeBytes,
        thumb: fileData.thumb || fileData.thumbs?.url3 || fileData.thumbnail,
        dlink: fileData.dlink,
        surl: resolvedSurl,
        hasHls: hlsAvailable,
        availableQualities: qualities,
        defaultQuality: bestDefault,
        hasDirectStream: hasDirect,
      });

      const directStreamUrl = `${apiBase}?mode=stream&surl=${encodeURIComponent(resolvedSurl)}`;
      setPlayerVisible(true);

      // Always start immediately in highest available HLS quality for 1-3s startup (no MP4 stall)
      if (hlsAvailable && bestDefault !== 'original') {
        setSelectedQuality(bestDefault);
        setStatusText(`Starting ${bestDefault}p stream...`);
        const hlsEndpoint = `${apiBase}?mode=m3u8&surl=${encodeURIComponent(resolvedSurl)}&q=${bestDefault}`;
        attachAndPlayStream(hlsEndpoint, { forceHls: true, fallbackMp4Url: directStreamUrl });
      } else {
        setSelectedQuality('original');
        setStatusText('Starting Original HD stream...');
        attachAndPlayStream(directStreamUrl, { forceHls: false });
      }

    } catch (err: any) {
      setIsLoading(false);
      setStatusText('');
      if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
        setErrorMessage('Request timed out. The server may be busy, please try again.');
      } else {
        setErrorMessage('Network error connecting to gateway. Check your connection and try again.');
      }
      setPlayerVisible(true);
    }
  }, [getApiBase, attachAndPlayStream]);

  const handleQualityChange = (q: QualityOption) => {
    setSelectedQuality(q);
    setShowSettingsMenu(false);
    setControlsVisible(true);
    if (!currentSurl) return;
    const resumeAt = videoRef.current?.currentTime || 0;
    const apiBase = getApiBase();
    const directStreamUrl = `${apiBase}?mode=stream&surl=${encodeURIComponent(currentSurl)}`;

    if (q !== 'original' && hasHlsSupport) {
      setStatusText(`Switching to ${q}p...`);
      const hlsEndpoint = `${apiBase}?mode=m3u8&surl=${encodeURIComponent(currentSurl)}&q=${q}`;
      attachAndPlayStream(hlsEndpoint, { forceHls: true, fallbackMp4Url: directStreamUrl, resumeAt });
    } else {
      const fallbackHls = hasHlsSupport
        ? `${apiBase}?mode=m3u8&surl=${encodeURIComponent(currentSurl)}&q=${availableQualities[0] || '360'}`
        : undefined;
      setStatusText('Loading Original HD MP4...');
      attachAndPlayStream(directStreamUrl, {
        forceHls: false,
        fallbackHlsUrl: fallbackHls,
        startTimeoutMs: fallbackHls ? 9000 : 0,
        resumeAt,
      });
    }
  };

  // Main Handler: Fetch from terabox-gateway and play stream
  const handlePlaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    startPlayback(inputUrl);
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      videoRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
    }
  };

  const handleSpeedChange = (speed: number) => {
    setPlaybackSpeed(speed);
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  };

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [playerVisible, setPlayerVisible] = useState<boolean>(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState<boolean>(false);
  const hideControlsTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Auto-hides quickly after inactivity (2.2s), keeps visible when loading or popup open
  const resetControlsTimeout = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
    }
    if (isPlaying && !isLoading && !showSettingsMenu) {
      hideControlsTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 2200);
    }
  }, [isPlaying, isLoading, showSettingsMenu]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFull = !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
      setIsFullscreen(isFull);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPseudoFullscreen(false);
      }
    };
    const vid = videoRef.current;
    const onWebkitBegin = () => setIsFullscreen(true);
    const onWebkitEnd = () => setIsFullscreen(false);

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('keydown', handleEsc);
    if (vid) {
      vid.addEventListener('webkitbeginfullscreen', onWebkitBegin);
      vid.addEventListener('webkitendfullscreen', onWebkitEnd);
    }
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('keydown', handleEsc);
      if (vid) {
        vid.removeEventListener('webkitbeginfullscreen', onWebkitBegin);
        vid.removeEventListener('webkitendfullscreen', onWebkitEnd);
      }
      document.body.style.overflow = '';
      if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
      if (nativeTimeoutRef.current !== null) window.clearTimeout(nativeTimeoutRef.current);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = isPseudoFullscreen ? 'hidden' : '';
  }, [isPseudoFullscreen]);

  const displayedQualityOptions = QUALITY_OPTIONS.filter(q => {
    if (q.id === 'original') {
      return Boolean(metadata?.hasDirectStream || metadata?.dlink || currentSurl);
    }
    if (!hasHlsSupport) return false;
    return availableQualities.length === 0 || availableQualities.includes(q.id);
  });

  useEffect(() => {
    resetControlsTimeout();
  }, [isPlaying, isLoading, showSettingsMenu, resetControlsTimeout]);

  const toggleFullscreen = (e?: React.MouseEvent | React.TouchEvent) => {
    e?.stopPropagation();
    const container = playerContainerRef.current;
    const video = videoRef.current;
    if (!container) return;

    const nativeFull = !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
    if (nativeFull) {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => setIsPseudoFullscreen(false));
      } else if ((document as any).webkitExitFullscreen) {
        (document as any).webkitExitFullscreen();
      }
      setIsPseudoFullscreen(false);
      return;
    }

    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }

    const req = container.requestFullscreen ||
      (container as any).webkitRequestFullscreen ||
      (container as any).mozRequestFullScreen ||
      (container as any).msRequestFullscreen;

    if (req && document.fullscreenEnabled !== false) {
      try {
        const res = req.call(container);
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            setIsPseudoFullscreen(true);
          });
        }
      } catch {
        setIsPseudoFullscreen(true);
      }
    } else if (video && typeof (video as any).webkitEnterFullscreen === 'function') {
      try {
        (video as any).webkitEnterFullscreen();
      } catch {
        setIsPseudoFullscreen(true);
      }
    } else {
      setIsPseudoFullscreen(true);
    }
  };

  const fullActive = isFullscreen || isPseudoFullscreen;

  return (
    <div className="tool-container" style={{ maxWidth: '860px', margin: '0 auto' }}>
      {/* Video Player Display — only shown after link is submitted */}
      <div
        className={`player-wrapper player-reveal ${playerVisible ? 'player-reveal--visible' : ''} ${isPseudoFullscreen ? 'is-pseudo-fullscreen' : ''}`}
        style={{ display: playerVisible ? undefined : 'none' }}
      >
        <div
          ref={playerContainerRef}
          className={`video-player-frame aspect-16-9 ${fullActive ? 'is-fullscreen' : ''} ${isPseudoFullscreen ? 'is-pseudo-fullscreen' : ''} ${!controlsVisible && isPlaying && !isLoading && !showSettingsMenu ? 'controls-hidden' : ''}`}
          onMouseMove={resetControlsTimeout}
          onMouseEnter={resetControlsTimeout}
          onTouchStart={resetControlsTimeout}
          onDoubleClick={toggleFullscreen}
          onMouseLeave={() => { if (isPlaying && !isLoading && !showSettingsMenu) setControlsVisible(false); }}
          style={{ position: 'relative', background: '#07070a', overflow: 'hidden' }}
        >
          <video
            ref={videoRef}
            preload="auto"
            onTimeUpdate={() => {
              if (!videoRef.current) return;
              const now = performance.now();
              if (now - lastTimeUpdateRef.current >= 250) {
                lastTimeUpdateRef.current = now;
                setCurrentTime(videoRef.current.currentTime);
              }
            }}
            onLoadedMetadata={() => videoRef.current && setDuration(videoRef.current.duration)}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => setIsBuffering(false)}
            onCanPlay={() => setIsBuffering(false)}
            onClick={() => {
              if (isPlaying) {
                if (!controlsVisible) {
                  setControlsVisible(true);
                  resetControlsTimeout();
                } else {
                  togglePlay();
                }
              } else {
                togglePlay();
              }
            }}
            playsInline
            style={{ width: '100%', height: '100%', display: 'block' }}
          />

          {/* Subtle Live Buffering Pill Badge */}
          {isBuffering && isPlaying && !isLoading && (
            <div style={{
              position: 'absolute', top: '16px', right: '16px',
              background: 'rgba(15, 23, 42, 0.92)',
              padding: '6px 14px', borderRadius: '20px', border: '1px solid rgba(255,255,255,0.12)',
              display: 'flex', alignItems: 'center', gap: '8px', zIndex: 9,
              color: '#38bdf8', fontSize: '0.8rem', fontWeight: 600, pointerEvents: 'none'
            }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#38bdf8', animation: 'cuteBounceDots 0.8s infinite' }} />
              <span>Buffering stream...</span>
            </div>
          )}

          {/* Cute Character Loading Animation Overlay (controls stay accessible above) */}
          {isLoading && (
            <div style={{
              position: 'absolute', inset: 0, background: 'rgba(10, 11, 18, 0.88)',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              zIndex: 10, pointerEvents: 'none', paddingBottom: '48px'
            }}>
              <style>{`
                @keyframes cuteFloat {
                  0%, 100% { transform: translateY(0px) rotate(0deg); }
                  50% { transform: translateY(-10px) rotate(2deg); }
                }
                @keyframes cuteBlink {
                  0%, 90%, 100% { transform: scaleY(1); }
                  95% { transform: scaleY(0.1); }
                }
                @keyframes cuteBounceDots {
                  0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
                  40% { transform: scale(1.1); opacity: 1; }
                }
              `}</style>
              
              {/* Cute Mascot SVG */}
              <div style={{ animation: 'cuteFloat 2.4s ease-in-out infinite', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <svg width="90" height="90" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
                  {/* Glowing Aura */}
                  <circle cx="50" cy="50" r="42" fill="url(#cuteGlow)" opacity="0.3" />
                  
                  {/* Body - Cute Popcorn / TV Mascot */}
                  <rect x="22" y="24" width="56" height="52" rx="18" fill="url(#mascotGrad)" stroke="#818cf8" strokeWidth="2.5" />
                  
                  {/* Antenna with sparkling star */}
                  <path d="M50 24V14" stroke="#818cf8" strokeWidth="2.5" strokeLinecap="round" />
                  <circle cx="50" cy="11" r="4.5" fill="#38bdf8" />
                  
                  {/* Cute Big Sparkling Eyes */}
                  <g style={{ transformOrigin: '50% 46%', animation: 'cuteBlink 3.6s infinite' }}>
                    {/* Left Eye */}
                    <circle cx="38" cy="46" r="6.5" fill="#0f172a" />
                    <circle cx="36" cy="44" r="2.2" fill="#ffffff" />
                    <circle cx="40" cy="48" r="1.1" fill="#ffffff" />
                    {/* Right Eye */}
                    <circle cx="62" cy="46" r="6.5" fill="#0f172a" />
                    <circle cx="60" cy="44" r="2.2" fill="#ffffff" />
                    <circle cx="64" cy="48" r="1.1" fill="#ffffff" />
                  </g>
                  
                  {/* Rosy Cheeks */}
                  <circle cx="31" cy="54" r="3.5" fill="#f472b6" opacity="0.6" />
                  <circle cx="69" cy="54" r="3.5" fill="#f472b6" opacity="0.6" />
                  
                  {/* Happy Smile */}
                  <path d="M44 55C46 58 54 58 56 55" stroke="#0f172a" strokeWidth="2.4" strokeLinecap="round" />
                  
                  {/* Cute Headphones */}
                  <rect x="15" y="40" width="7" height="18" rx="3.5" fill="#6366f1" />
                  <rect x="78" y="40" width="7" height="18" rx="3.5" fill="#6366f1" />
                  <path d="M18 40C18 25 82 25 82 40" stroke="#6366f1" strokeWidth="3" fill="none" strokeLinecap="round" />

                  <defs>
                    <linearGradient id="mascotGrad" x1="22" y1="24" x2="78" y2="76" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#ffffff" />
                      <stop offset="1" stopColor="#e0e7ff" />
                    </linearGradient>
                    <radialGradient id="cuteGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(50 50) rotate(90) scale(42)">
                      <stop stopColor="#818cf8" />
                      <stop offset="1" stopColor="#818cf8" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                </svg>

                {/* Animated Pulsing Dots */}
                <div style={{ display: 'flex', gap: '6px', marginTop: '12px', alignItems: 'center' }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#38bdf8', animation: 'cuteBounceDots 1.2s infinite ease-in-out', animationDelay: '0s' }} />
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#818cf8', animation: 'cuteBounceDots 1.2s infinite ease-in-out', animationDelay: '0.2s' }} />
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#c084fc', animation: 'cuteBounceDots 1.2s infinite ease-in-out', animationDelay: '0.4s' }} />
                </div>

                <p style={{ color: '#f8fafc', fontSize: '0.98rem', fontWeight: 600, marginTop: '8px', letterSpacing: '0.3px' }}>
                  {statusText || 'Loading video...'}
                </p>
              </div>
            </div>
          )}

          {/* Error Message Overlay */}
          {errorMessage && !isLoading && (
            <div style={{
              position: 'absolute', inset: 0, background: 'rgba(10, 11, 18, 0.95)',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              padding: '2rem', textAlign: 'center', zIndex: 12, gap: '0.5rem'
            }}>
              <AlertTriangle size={36} style={{ color: '#ef4444', marginBottom: '0.5rem' }} />
              <h4 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#f8fafc', margin: '0 0 0.3rem' }}>
                Playback Error
              </h4>
              <p style={{ color: '#94a3b8', maxWidth: '420px', fontSize: '0.85rem', marginBottom: '1.1rem', lineHeight: 1.6 }}>
                {errorMessage}
              </p>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    if (inputUrl.trim()) startPlayback(inputUrl);
                  }}
                  className="btn btn-primary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '0.55rem 1.25rem', fontSize: '0.85rem' }}
                >
                  <RotateCcw size={14} /> Try Again
                </button>
                {currentSurl && (
                  <a
                    href={`https://www.terabox.com/sharing/link?surl=${currentSurl}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-sm"
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      padding: '0.55rem 1.1rem', fontSize: '0.85rem',
                      border: '1px solid rgba(255,255,255,0.2)', color: '#94a3b8',
                      textDecoration: 'none', borderRadius: '999px'
                    }}
                  >
                    Open on TeraBox ↗
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Big Center Play Button Overlay (Reference Image Match) */}
          {!isLoading && !isPlaying && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
              className="center-play-btn"
              title="Play Video"
              aria-label="Play Video"
            >
              <Play size={32} fill="#ffffff" color="#ffffff" style={{ marginLeft: '4px' }} />
            </div>
          )}

          {/* Minimalist White Bottom Controls Bar (Reference Image Match) */}
          <div className="minimal-white-controls">
            {/* Mobile-only Timeline Track (spans top of bar on mobile) */}
            <div className="white-timeline-wrap mobile-only-timeline">
              <input
                type="range"
                min="0"
                max={duration || 100}
                value={currentTime}
                onChange={handleSeek}
                className="white-timeline-range"
                aria-label="Seekbar"
                style={{
                  '--progress': `${duration > 0 ? (currentTime / duration) * 100 : 0}%`
                } as React.CSSProperties}
              />
            </div>

            {/* Controls Row */}
            <div className="white-controls-row">
              <div className="white-ctrl-group-left">
                {/* Play / Pause Button */}
                <button
                  type="button"
                  onClick={togglePlay}
                  className="white-ctrl-btn"
                  title={isPlaying ? 'Pause' : 'Play'}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={17} /> : <Play size={17} />}
                </button>

                {/* Skip Back 10s (|◀) */}
                <button
                  type="button"
                  onClick={() => skipTime(-10)}
                  className="white-ctrl-btn"
                  title="Rewind 10s"
                  aria-label="Rewind 10s"
                >
                  <SkipBack size={16} />
                </button>

                {/* Skip Forward 10s (▶|) */}
                <button
                  type="button"
                  onClick={() => skipTime(10)}
                  className="white-ctrl-btn"
                  title="Forward 10s"
                  aria-label="Forward 10s"
                >
                  <SkipForward size={16} />
                </button>

                {/* Time Display */}
                <span className="white-time-display">
                  {formatSeconds(currentTime)} / {formatSeconds(duration)}
                </span>
              </div>

              {/* Desktop-only Centered Seekbar */}
              <div className="white-timeline-wrap desktop-only-timeline">
                <input
                  type="range"
                  min="0"
                  max={duration || 100}
                  value={currentTime}
                  onChange={handleSeek}
                  className="white-timeline-range"
                  aria-label="Seekbar"
                  style={{
                    '--progress': `${duration > 0 ? (currentTime / duration) * 100 : 0}%`
                  } as React.CSSProperties}
                />
              </div>

              <div className="white-ctrl-group-right">
                {/* Volume Mute/Unmute */}
                <button
                  type="button"
                  onClick={() => {
                    const nextMute = !isMuted;
                    setIsMuted(nextMute);
                    if (videoRef.current) videoRef.current.muted = nextMute;
                  }}
                  className="white-ctrl-btn"
                  title={isMuted ? 'Unmute' : 'Mute'}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}
                </button>

                {/* Quick Quality Pill & Settings Menu */}
                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  {currentSurl && displayedQualityOptions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowSettingsMenu(prev => !prev)}
                      className="white-quality-badge-btn"
                      title="Change Video Quality"
                      aria-label="Change Video Quality"
                    >
                      {selectedQuality === 'original' ? 'HD' : `${selectedQuality}p`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSettingsMenu(prev => !prev)}
                    className="white-ctrl-btn"
                    title="Quality & Speed"
                    aria-label="Quality & Speed"
                  >
                    <Settings size={15} />
                  </button>

                  {showSettingsMenu && (
                    <div className="speed-popup-menu">
                      {currentSurl && displayedQualityOptions.length > 0 && (
                        <>
                          <div className="speed-popup-title">Quality</div>
                          {displayedQualityOptions.map(q => (
                            <button
                              key={q.id}
                              type="button"
                              onClick={() => handleQualityChange(q.id)}
                              className={`speed-popup-item ${selectedQuality === q.id ? 'active' : ''}`}
                            >
                              {q.label} {selectedQuality === q.id && '✓'}
                            </button>
                          ))}
                        </>
                      )}
                      <div className="speed-popup-title" style={currentSurl && displayedQualityOptions.length > 0 ? { marginTop: '6px', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '6px' } : undefined}>Speed</div>
                      {[0.5, 1, 1.25, 1.5, 2].map(s => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => {
                            handleSpeedChange(s);
                            setShowSettingsMenu(false);
                          }}
                          className={`speed-popup-item ${playbackSpeed === s ? 'active' : ''}`}
                        >
                          {s}x {playbackSpeed === s && '✓'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Fullscreen Button */}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="white-ctrl-btn"
                  title={fullActive ? 'Exit Fullscreen' : 'Fullscreen'}
                  aria-label={fullActive ? 'Exit Fullscreen' : 'Fullscreen'}
                >
                  {fullActive ? <Minimize size={15} /> : <Maximize size={15} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Input & Action Controls Panel */}
      <div className="vp-input-panel">
        <form onSubmit={handlePlaySubmit} className="vp-form">
          {/* Link Input */}
          <div className="vp-input-wrap">
            <input
              type="text"
              className="tool-input"
              placeholder="Paste your link here..."
              value={inputUrl}
              onChange={e => setInputUrl(e.target.value)}
              style={{ width: '100%' }}
              required
            />
          </div>

          {/* Action Buttons */}
          <div className="vp-action-row">
            {/* Paste Button */}
            <button
              type="button"
              onClick={handlePasteFromClipboard}
              className="btn btn-ghost"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: '1px solid var(--color-border)' }}
              title="Paste link from clipboard"
            >
              {pastedFeedback ? <Check size={16} color="#10b981" /> : <Clipboard size={16} />}
              <span>{pastedFeedback ? 'Pasted!' : 'Paste'}</span>
            </button>

            {/* Reload Button */}
            <button
              type="button"
              onClick={() => {
                if (inputUrl.trim()) {
                  startPlayback(inputUrl);
                } else if (currentSurl) {
                  const apiBase = getApiBase();
                  const directStreamUrl = `${apiBase}?mode=stream&surl=${encodeURIComponent(currentSurl)}&t=${Date.now()}`;
                  if (hasHlsSupport && selectedQuality !== 'original') {
                    attachAndPlayStream(`${apiBase}?mode=m3u8&surl=${encodeURIComponent(currentSurl)}&q=${selectedQuality}&t=${Date.now()}`, {
                      forceHls: true,
                      fallbackMp4Url: directStreamUrl,
                    });
                  } else {
                    attachAndPlayStream(directStreamUrl);
                  }
                }
              }}
              disabled={isLoading || (!inputUrl.trim() && !currentSurl)}
              className="btn btn-ghost"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: '1px solid var(--color-border)' }}
              title="Reload video stream"
            >
              <RotateCcw size={16} />
              <span>Reload</span>
            </button>

            {/* Play Button */}
            <button
              type="submit"
              disabled={isLoading || !inputUrl.trim()}
              className="btn btn-primary vp-play-btn"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', justifyContent: 'center' }}
            >
              {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
              <span>{isLoading ? 'Loading...' : 'Play'}</span>
            </button>
          </div>
        </form>

        {/* Error Notification when player box is not opened */}
        {errorMessage && !playerVisible && (
          <div style={{
            marginTop: '1rem',
            padding: '0.85rem 1rem',
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#fca5a5',
            fontSize: '0.85rem',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <AlertTriangle size={18} color="#ef4444" style={{ flexShrink: 0 }} />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Metadata Card */}
        {metadata && metadata.name && (
          <div className="vp-meta-card">
            {metadata.thumb ? (
              <img
                src={metadata.thumb}
                alt={metadata.name}
                style={{ width: '96px', height: '58px', objectFit: 'cover', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.08)', flexShrink: 0 }}
              />
            ) : (
              <div className="vp-meta-thumb">
                <Film size={22} color="#6366f1" />
              </div>
            )}

            <div style={{ flex: 1, minWidth: 0 }}>
              <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--color-text)', margin: '0 0 0.2rem', wordBreak: 'break-all', lineHeight: 1.4 }}>
                {metadata.name}
              </h4>
              {metadata.size && (
                <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                  Size: <strong>{formatBytes(metadata.size)}</strong>
                </span>
              )}
              {currentSurl && displayedQualityOptions.length > 0 && (
                <div className="vp-quality-bar" aria-label="Video Quality Selector">
                  <span className="vp-quality-label">Quality:</span>
                  {displayedQualityOptions.map(q => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => handleQualityChange(q.id)}
                      className={`vp-quality-chip ${selectedQuality === q.id ? 'active' : ''}`}
                    >
                      {q.shortLabel}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(inputUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="btn btn-ghost btn-sm"
              style={{ fontSize: '0.78rem', border: '1px solid var(--color-border)', flexShrink: 0 }}
            >
              {copied ? <Check size={14} color="#10b981" /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        )}
      </div>

      {/* Step-by-Step User Guide */}
      <div className="vp-guide">
        <div className="vp-guide-header">
          <div className="vp-guide-icon">
            <HelpCircle size={20} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-text)', lineHeight: 1.3 }}>
              How to Play TeraBox Videos
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
              Watch any TeraBox video directly — no app, no ads.
            </p>
          </div>
        </div>

        {/* Step Cards */}
        <div className="vp-guide-steps">
          <div className="vp-step-card">
            <div className="vp-step-badge" style={{ background: '#38bdf8' }}>1</div>
            <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>Copy TeraBox Link</h4>
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', margin: 0, lineHeight: 1.5 }}>
              Open TeraBox and tap <strong>Share → Copy Link</strong>.
            </p>
          </div>

          <div className="vp-step-card">
            <div className="vp-step-badge" style={{ background: '#818cf8' }}>2</div>
            <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>Paste Your Link</h4>
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', margin: 0, lineHeight: 1.5 }}>
              Tap the <strong>Paste</strong> button to insert the link instantly.
            </p>
          </div>

          <div className="vp-step-card">
            <div className="vp-step-badge" style={{ background: '#34d399' }}>3</div>
            <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>Watch in Full HD</h4>
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', margin: 0, lineHeight: 1.5 }}>
              Hit <strong>Play</strong> — stream with seek, audio &amp; speed controls.
            </p>
          </div>
        </div>

        {/* Feature Highlights */}
        <div className="vp-feature-row">
          <div className="vp-feature-item">
            <Zap size={15} color="#38bdf8" />
            <span><strong>Instant Streaming</strong> — No waiting</span>
          </div>
          <div className="vp-feature-item">
            <ShieldCheck size={15} color="#34d399" />
            <span><strong>Ad-Free</strong> — Clean playback</span>
          </div>
          <div className="vp-feature-item">
            <CheckCircle2 size={15} color="#818cf8" />
            <span><strong>All Domains</strong> — terabox, 1024tera &amp; more</span>
          </div>
        </div>
      </div>
    </div>
  );
}
