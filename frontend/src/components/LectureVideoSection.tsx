import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import Hls from 'hls.js';
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Loader2,
  Maximize,
  Maximize2,
  Minimize,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import {
  fetchCourseLectureRecordings,
  openLectureWindow,
  resolveRecordingStream,
  type LectureItem,
  type ResolvedRecordingStream,
} from '../services/bridge';

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;

interface ResumeState {
  time: number;
  playing: boolean;
  volume: number;
  muted: boolean;
}

function formatDurationMs(ms?: number | null): string | null {
  if (!ms || ms <= 0) return null;
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return `${totalSeconds}s`;
}

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function parseFallbackDurationMs(value?: number | string | null): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function handleGlassPointerMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--spot-opacity', '1');
}

function handleGlassPointerLeave(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.style.setProperty('--spot-opacity', '0');
}

interface EmbeddedVideoPlayerProps {
  stream: ResolvedRecordingStream;
  title: string;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  expanded: boolean;
  onToggleExpand: () => void;
  resumeStateRef: React.MutableRefObject<ResumeState>;
  autoPlay?: boolean;
  videoElementRef?: React.MutableRefObject<HTMLVideoElement | null>;
}

function EmbeddedVideoPlayer({
  stream,
  title,
  playbackRate,
  onPlaybackRateChange,
  expanded,
  onToggleExpand,
  resumeStateRef,
  autoPlay = false,
  videoElementRef,
}: EmbeddedVideoPlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSeekingRef = useRef(false);

  const [buffering, setBuffering] = useState(true);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(
    stream.durationMs ? stream.durationMs / 1000 : 0
  );
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(resumeStateRef.current.volume);
  const [muted, setMuted] = useState(resumeStateRef.current.muted);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [forceHlsJs, setForceHlsJs] = useState(false);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState(0);
  const [feedback, setFeedback] = useState<{
    id: number;
    kind: 'play' | 'pause' | 'back' | 'forward';
  } | null>(null);
  const feedbackIdRef = useRef(0);

  const durationLabel = formatDurationMs(stream.durationMs);
  const canPip =
    typeof document !== 'undefined' &&
    'pictureInPictureEnabled' in document &&
    Boolean(document.pictureInPictureEnabled);

  const showFeedback = useCallback((kind: 'play' | 'pause' | 'back' | 'forward') => {
    feedbackIdRef.current += 1;
    setFeedback({ id: feedbackIdRef.current, kind });
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFeedback(null), 520);
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !isSeekingRef.current) {
        setControlsVisible(false);
      }
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Auto-focus theater player so Space / arrow shortcuts work immediately
  useEffect(() => {
    if (expanded && stream.type !== 'youtube') {
      shellRef.current?.focus({ preventScroll: true });
    }
  }, [expanded, stream.type]);

  // Track fullscreen changes
  useEffect(() => {
    function handleFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Sync playback rate
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Sync volume & mute
  useEffect(() => {
    resumeStateRef.current.volume = volume;
    resumeStateRef.current.muted = muted;
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = muted;
    }
  }, [volume, muted, resumeStateRef]);

  // Attach HLS or native media source
  useEffect(() => {
    if (stream.type === 'youtube') return;

    const video = videoRef.current;
    if (!video) return;

    let disposed = false;
    setReady(false);
    setBuffering(true);
    setPlaying(false);
    setPlayerError(null);
    setCurrentTime(resumeStateRef.current.time || 0);
    setBufferedEnd(0);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const restorePlayback = () => {
      if (disposed) return;
      video.playbackRate = playbackRate;
      video.volume = resumeStateRef.current.volume;
      video.muted = resumeStateRef.current.muted;
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration);
      }
      const { time, playing: wasPlaying } = resumeStateRef.current;
      if (time > 0.25 && Number.isFinite(time)) {
        try {
          video.currentTime = time;
          setCurrentTime(time);
        } catch {
          // Ignore seek errors before metadata finishes
        }
      }
      if (wasPlaying || autoPlay) {
        video.play().catch(() => {
          // Autoplay may be blocked by user gesture policy
        });
      }
    };

    const canNativeHls = Boolean(video.canPlayType('application/vnd.apple.mpegurl'));
    const useHlsJs = stream.type === 'hls' && (forceHlsJs || !canNativeHls);

    if (stream.type === 'hls' && useHlsJs) {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 60,
        });
        hlsRef.current = hls;

        hls.loadSource(stream.url);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (disposed) return;
          setReady(true);
          setBuffering(false);
          restorePlayback();
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (disposed || !data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            setPlayerError('Could not load the recording. Check your connection and retry.');
            setBuffering(false);
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            setPlayerError('Video playback failed.');
            setBuffering(false);
            hls.destroy();
            hlsRef.current = null;
          }
        });

        return () => {
          disposed = true;
          resumeStateRef.current.time = video.currentTime || resumeStateRef.current.time;
          resumeStateRef.current.playing = !video.paused && !video.ended;
          hls.destroy();
          hlsRef.current = null;
        };
      }

      setPlayerError('HLS playback is not supported in this window.');
      setBuffering(false);
      return;
    }

    const handleLoadedMetadata = () => {
      if (disposed) return;
      setReady(true);
      setBuffering(false);
      restorePlayback();
    };

    const handleNativeError = () => {
      if (disposed) return;
      if (stream.type === 'hls' && !forceHlsJs && Hls.isSupported()) {
        setForceHlsJs(true);
        return;
      }
      setPlayerError('Could not play this recording.');
      setBuffering(false);
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('error', handleNativeError);
    video.src = stream.url;
    video.load();

    return () => {
      disposed = true;
      resumeStateRef.current.time = video.currentTime || resumeStateRef.current.time;
      resumeStateRef.current.playing = !video.paused && !video.ended;
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('error', handleNativeError);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [stream, retryKey, forceHlsJs]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || playerError) return;
    if (video.paused || video.ended) {
      video.play().catch(() => {});
      showFeedback('play');
      revealControls();
    } else {
      video.pause();
      showFeedback('pause');
      setControlsVisible(true);
    }
  }, [playerError, showFeedback, revealControls]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const next = Math.max(0, Math.min(video.duration, video.currentTime + deltaSec));
      video.currentTime = next;
      setCurrentTime(next);
      resumeStateRef.current.time = next;
      showFeedback(deltaSec < 0 ? 'back' : 'forward');
      revealControls();
    },
    [resumeStateRef, showFeedback, revealControls]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (!next && volume === 0) setVolume(0.7);
      return next;
    });
    revealControls();
  }, [volume, revealControls]);

  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (stage.requestFullscreen) {
      stage.requestFullscreen().catch(() => {});
    }
    revealControls();
  }, [revealControls]);

  const togglePip = useCallback(() => {
    const video = videoRef.current as
      | (HTMLVideoElement & {
          requestPictureInPicture?: () => Promise<unknown>;
        })
      | null;
    if (!video || !canPip) return;
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    } else if (video.requestPictureInPicture) {
      video.requestPictureInPicture().catch(() => {});
    }
    revealControls();
  }, [canPip, revealControls]);

  // Scrubber pointer math
  const seekToClientX = useCallback(
    (clientX: number) => {
      const track = scrubRef.current;
      const video = videoRef.current;
      if (!track || !video || !duration) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const target = ratio * duration;
      video.currentTime = target;
      setCurrentTime(target);
      resumeStateRef.current.time = target;
    },
    [duration, resumeStateRef]
  );

  const updateScrubHover = useCallback(
    (clientX: number) => {
      const track = scrubRef.current;
      if (!track || !duration) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setHoverPct(ratio * 100);
      setHoverTime(ratio * duration);
    },
    [duration]
  );

  // Keyboard shortcuts when theater mode is open or player shell has focus
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (stream.type === 'youtube') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === '[') {
        const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
        if (idx > 0) onPlaybackRateChange(SPEED_OPTIONS[idx - 1]);
      } else if (e.key === ']') {
        const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
        if (idx >= 0 && idx < SPEED_OPTIONS.length - 1) {
          onPlaybackRateChange(SPEED_OPTIONS[idx + 1]);
        }
      }
    },
    [stream.type, togglePlay, seekBy, toggleMute, toggleFullscreen, playbackRate, onPlaybackRateChange]
  );

  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.max(0, Math.min(100, (bufferedEnd / duration) * 100)) : 0;
  const speedLayoutId = expanded ? 'lecture-speed-theater' : 'lecture-speed-inline';
  const showChrome = controlsVisible || !playing || Boolean(playerError);

  return (
    <div
      ref={shellRef}
      className={`lecture-player-shell${expanded ? ' is-expanded' : ''}`}
      tabIndex={stream.type === 'youtube' ? undefined : 0}
      onKeyDown={handleKeyDown}
      onMouseMove={handleGlassPointerMove}
      onMouseLeave={handleGlassPointerLeave}
    >
      <div className="lecture-player-bar">
        <div className="lecture-player-meta">
          <span className={`lecture-player-status-dot${playing ? ' is-playing' : ''}`} aria-hidden="true" />
          <span className="lecture-player-kicker">RECORDING</span>
          {durationLabel && <span className="lecture-player-duration">{durationLabel}</span>}
        </div>

        <div className="lecture-player-actions">
          {stream.type !== 'youtube' && (
            <div className="lecture-speed-group" role="group" aria-label="Playback speed">
              {SPEED_OPTIONS.map((rate) => {
                const isActive = playbackRate === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    aria-pressed={isActive}
                    className={`lecture-speed-btn${isActive ? ' is-active' : ''}`}
                    onClick={() => onPlaybackRateChange(rate)}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={speedLayoutId}
                        className="lecture-speed-indicator"
                        transition={TACTILE_SPRING}
                      />
                    )}
                    <span className="lecture-speed-label">{rate}×</span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            className="lecture-expand-btn pressable"
            aria-label={expanded ? 'Dock video player' : 'Expand video player'}
            title={expanded ? 'Dock player (Esc)' : 'Theater mode'}
            onClick={() => {
              if (videoRef.current) {
                resumeStateRef.current.time = videoRef.current.currentTime || 0;
                resumeStateRef.current.playing =
                  !videoRef.current.paused && !videoRef.current.ended;
              }
              onToggleExpand();
            }}
          >
            {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`lecture-player-stage${!showChrome ? ' is-idle' : ''}`}
        onMouseMove={revealControls}
        onMouseEnter={revealControls}
        onMouseLeave={() => {
          setHoverTime(null);
          if (playing && !isSeekingRef.current) {
            setControlsVisible(false);
          }
        }}
      >
        {stream.type === 'youtube' ? (
          <iframe
            src={`https://www.youtube.com/embed/${stream.videoId}?rel=0&modestbranding=1`}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            className="lecture-player-iframe"
          />
        ) : (
          <>
            <video
              ref={(el) => {
                videoRef.current = el;
                if (videoElementRef) {
                  videoElementRef.current = el;
                }
              }}
              playsInline
              preload="metadata"
              poster={stream.thumbnail || undefined}
              className="lecture-player-video"
              onClick={togglePlay}
              onDoubleClick={toggleFullscreen}
              onCanPlay={() => {
                setReady(true);
                setBuffering(false);
              }}
              onLoadedData={() => {
                if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
                  setDuration(videoRef.current.duration);
                }
              }}
              onDurationChange={() => {
                if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
                  setDuration(videoRef.current.duration);
                }
              }}
              onWaiting={() => setBuffering(true)}
              onPlaying={() => {
                setBuffering(false);
                setPlaying(true);
                revealControls();
              }}
              onPause={() => {
                setPlaying(false);
                setControlsVisible(true);
                if (videoRef.current) {
                  resumeStateRef.current.playing = false;
                }
              }}
              onEnded={() => {
                setPlaying(false);
                setControlsVisible(true);
                resumeStateRef.current.playing = false;
              }}
              onProgress={() => {
                const v = videoRef.current;
                if (!v || !v.buffered.length) return;
                setBufferedEnd(v.buffered.end(v.buffered.length - 1));
              }}
              onTimeUpdate={() => {
                const v = videoRef.current;
                if (!v) return;
                setCurrentTime(v.currentTime);
                resumeStateRef.current.time = v.currentTime;
                resumeStateRef.current.playing = !v.paused && !v.ended;
              }}
            />

            {/* Centered paused Play button */}
            <AnimatePresence>
              {ready && !playing && !buffering && !playerError && (
                <motion.button
                  key="center-play"
                  type="button"
                  className="lecture-center-play pressable"
                  aria-label="Play recording"
                  initial={{ opacity: 0, scale: 0.88 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  transition={TACTILE_SPRING}
                  onClick={togglePlay}
                >
                  <Play size={expanded ? 24 : 20} className="lecture-center-play-icon" />
                </motion.button>
              )}
            </AnimatePresence>

            {/* Fleeting seek / play-pause feedback glyph */}
            <AnimatePresence mode="wait">
              {feedback && (
                <motion.div
                  key={feedback.id}
                  className={`lecture-feedback-badge${
                    feedback.kind === 'back'
                      ? ' is-left'
                      : feedback.kind === 'forward'
                        ? ' is-right'
                        : ''
                  }`}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 1.08 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  aria-hidden="true"
                >
                  {feedback.kind === 'play' && <Play size={18} />}
                  {feedback.kind === 'pause' && <Pause size={18} />}
                  {feedback.kind === 'back' && (
                    <>
                      <RotateCcw size={15} />
                      <span>10s</span>
                    </>
                  )}
                  {feedback.kind === 'forward' && (
                    <>
                      <span>10s</span>
                      <RotateCw size={15} />
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Buffering spinner */}
            {buffering && !playerError && (
              <div className="lecture-player-overlay" aria-live="polite">
                <Loader2 size={22} className="lecture-asset-dl is-spinning" />
                <span>{ready ? 'Buffering…' : 'Loading recording…'}</span>
              </div>
            )}

            {/* Error state */}
            {playerError && (
              <div className="lecture-player-overlay is-error" role="alert">
                <AlertTriangle size={18} />
                <span>{playerError}</span>
                <button
                  type="button"
                  className="lecture-player-retry pressable"
                  onClick={() => {
                    setForceHlsJs(false);
                    setRetryKey((k) => k + 1);
                  }}
                >
                  <RefreshCw size={12} />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Floating custom glass control bar */}
            {!playerError && (
              <div
                className={`lecture-controls${showChrome ? ' is-visible' : ''}`}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  ref={scrubRef}
                  role="slider"
                  tabIndex={0}
                  aria-label="Seek timeline"
                  aria-valuemin={0}
                  aria-valuemax={Math.floor(duration)}
                  aria-valuenow={Math.floor(currentTime)}
                  className="lecture-scrub"
                  onPointerDown={(e) => {
                    isSeekingRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    seekToClientX(e.clientX);
                    updateScrubHover(e.clientX);
                    revealControls();
                  }}
                  onPointerMove={(e) => {
                    updateScrubHover(e.clientX);
                    if (isSeekingRef.current) {
                      seekToClientX(e.clientX);
                    }
                  }}
                  onPointerUp={(e) => {
                    isSeekingRef.current = false;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    revealControls();
                  }}
                  onPointerLeave={() => {
                    if (!isSeekingRef.current) setHoverTime(null);
                  }}
                >
                  {hoverTime !== null && duration > 0 && (
                    <span
                      className="lecture-scrub-tooltip"
                      style={{ left: `${hoverPct}%` }}
                    >
                      {formatTimeSec(hoverTime)}
                    </span>
                  )}

                  <div className="lecture-scrub-track">
                    <div
                      className="lecture-scrub-buffered"
                      style={{ width: `${bufferedPct}%` }}
                    />
                    {hoverTime !== null && (
                      <div
                        className="lecture-scrub-hover"
                        style={{ width: `${hoverPct}%` }}
                      />
                    )}
                    <div
                      className="lecture-scrub-fill"
                      style={{ width: `${progressPct}%` }}
                    />
                    <span
                      className="lecture-scrub-thumb"
                      style={{ left: `${progressPct}%` }}
                    />
                  </div>
                </div>

                <div className="lecture-controls-row">
                  <div className="lecture-controls-left">
                    <button
                      type="button"
                      className="lecture-ctrl-btn pressable"
                      aria-label={playing ? 'Pause' : 'Play'}
                      onClick={togglePlay}
                    >
                      {playing ? <Pause size={14} /> : <Play size={14} />}
                    </button>

                    <button
                      type="button"
                      className="lecture-ctrl-btn pressable"
                      aria-label="Back 10 seconds"
                      title="Back 10s (←)"
                      onClick={() => seekBy(-10)}
                    >
                      <RotateCcw size={13} />
                    </button>

                    <button
                      type="button"
                      className="lecture-ctrl-btn pressable"
                      aria-label="Forward 10 seconds"
                      title="Forward 10s (→)"
                      onClick={() => seekBy(10)}
                    >
                      <RotateCw size={13} />
                    </button>

                    <div className="lecture-volume-group">
                      <button
                        type="button"
                        className="lecture-ctrl-btn pressable"
                        aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                        title="Mute (M)"
                        onClick={toggleMute}
                      >
                        {muted || volume === 0 ? (
                          <VolumeX size={14} />
                        ) : (
                          <Volume2 size={14} />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        aria-label="Volume"
                        className="lecture-volume-slider"
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setVolume(v);
                          setMuted(v === 0);
                        }}
                      />
                    </div>

                    <span className="lecture-time-readout">
                      <span>{formatTimeSec(currentTime)}</span>
                      <span className="lecture-time-sep">/</span>
                      <span className="lecture-time-total">{formatTimeSec(duration)}</span>
                    </span>
                  </div>

                  <div className="lecture-controls-right">
                    {canPip && (
                      <button
                        type="button"
                        className="lecture-ctrl-btn pressable"
                        aria-label="Picture in picture"
                        title="Picture in picture"
                        onClick={togglePip}
                      >
                        <PictureInPicture2 size={13} />
                      </button>
                    )}

                    <button
                      type="button"
                      className="lecture-ctrl-btn pressable"
                      aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                      title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                      onClick={toggleFullscreen}
                    >
                      {isFullscreen ? <Minimize size={13} /> : <Maximize size={13} />}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

interface LectureVideoSectionProps {
  lecture: LectureItem;
  accessToken: string;
  hasRecording: boolean;
  onSessionExpired: () => void;
}

export function LectureVideoSection({
  lecture,
  accessToken,
  hasRecording,
  onSessionExpired,
}: LectureVideoSectionProps) {
  const [loading, setLoading] = useState(hasRecording);
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<ResolvedRecordingStream | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const resumeStateRef = useRef<ResumeState>({
    time: 0,
    playing: false,
    volume: 1,
    muted: false,
  });
  const theaterVideoRef = useRef<HTMLVideoElement | null>(null);

  const closeTheater = useCallback(() => {
    const el = theaterVideoRef.current;
    if (el) {
      resumeStateRef.current.time = el.currentTime || resumeStateRef.current.time;
      resumeStateRef.current.playing = !el.paused && !el.ended;
      el.pause();
    }
    setExpanded(false);
  }, []);

  useEffect(() => {
    resumeStateRef.current = {
      time: 0,
      playing: false,
      volume: resumeStateRef.current.volume,
      muted: resumeStateRef.current.muted,
    };
    setExpanded(false);
    setStream(null);
    setError(null);

    if (!hasRecording) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    fetchCourseLectureRecordings(accessToken, lecture.course.hash, retryKey > 0)
      .then((byLecture) => {
        if (cancelled) return;
        const recs = byLecture[lecture.hash];
        const resolved = resolveRecordingStream(recs, lecture.total_recording_duration);
        setStream(resolved);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setError(formatDisplayError(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    lecture.hash,
    lecture.course.hash,
    lecture.total_recording_duration,
    hasRecording,
    accessToken,
    retryKey,
    onSessionExpired,
  ]);

  useEffect(() => {
    if (!expanded) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        closeTheater();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [expanded, closeTheater]);

  if (!hasRecording) {
    return (
      <button
        type="button"
        className="lecture-page-btn pressable"
        onClick={() =>
          openLectureWindow(lecture.course.hash, lecture.hash, lecture.title).catch(() => {})
        }
      >
        <ExternalLink size={14} />
        <span>Open Lecture Page</span>
      </button>
    );
  }

  if (loading) {
    const durationLabel = formatDurationMs(parseFallbackDurationMs(lecture.total_recording_duration));
    return (
      <div className="lecture-player-shell">
        <div className="lecture-player-bar">
          <div className="lecture-player-meta">
            <span className="lecture-player-status-dot" aria-hidden="true" />
            <span className="lecture-player-kicker">RECORDING</span>
            {durationLabel && <span className="lecture-player-duration">{durationLabel}</span>}
          </div>
        </div>
        <div className="lecture-player-stage">
          <div className="lecture-player-overlay" aria-live="polite">
            <Loader2 size={20} className="lecture-asset-dl is-spinning" />
            <span>Loading recording…</span>
          </div>
        </div>
      </div>
    );
  }

  if (error || !stream) {
    return (
      <div className="lecture-player-shell">
        <div className="lecture-player-fallback">
          <AlertTriangle size={16} className="lecture-player-fallback-icon" />
          <p className="lecture-player-fallback-text">
            {error || 'Recording stream is unavailable right now.'}
          </p>
          <div className="lecture-player-fallback-actions">
            {error && (
              <button
                type="button"
                className="lecture-player-retry pressable"
                onClick={() => setRetryKey((k) => k + 1)}
              >
                <RefreshCw size={12} />
                <span>Retry</span>
              </button>
            )}
            <button
              type="button"
              className="lecture-player-fallback-link pressable"
              onClick={() =>
                openLectureWindow(lecture.course.hash, lecture.hash, lecture.title).catch(() => {})
              }
            >
              <ExternalLink size={12} />
              <span>Open Portal</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {expanded ? (
        <div className="lecture-player-shell lecture-player-docked">
          <div className="lecture-player-fallback">
            <span className="lecture-player-status-dot is-playing" aria-hidden="true" />
            <p className="lecture-player-fallback-text">Playing in theater mode</p>
            <button
              type="button"
              className="lecture-player-retry pressable"
              onClick={closeTheater}
            >
              <Minimize2 size={12} />
              <span>Dock Player</span>
            </button>
          </div>
        </div>
      ) : (
        <EmbeddedVideoPlayer
          stream={stream}
          title={lecture.title}
          playbackRate={playbackRate}
          onPlaybackRateChange={setPlaybackRate}
          expanded={false}
          onToggleExpand={() => setExpanded(true)}
          resumeStateRef={resumeStateRef}
        />
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {expanded && (
              <motion.div
                className="lecture-theater-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) closeTheater();
                }}
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-label={lecture.title}
                  className="lecture-theater-modal"
                  onMouseMove={handleGlassPointerMove}
                  onMouseLeave={handleGlassPointerLeave}
                  initial={{ opacity: 0, scale: 0.96, y: 14 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: 10 }}
                  transition={FLUID_SPRING}
                >
                  <div className="lecture-theater-head">
                    <div className="lecture-theater-copy">
                      <span className="lecture-theater-kicker">
                        {lecture.course.short_display_name || lecture.course.title}
                      </span>
                      <h2 className="lecture-theater-title">{lecture.title}</h2>
                    </div>

                    <div className="lecture-theater-head-actions">
                      <span className="lecture-theater-hint" aria-hidden="true">
                        Space · ←/→ · F
                      </span>
                      <button
                        type="button"
                        className="lecture-theater-portal-btn pressable"
                        onClick={closeTheater}
                      >
                        <ArrowLeft size={12} />
                        <span>Back</span>
                      </button>
                      <button
                        type="button"
                        className="lecture-theater-portal-btn pressable"
                        onClick={() =>
                          openLectureWindow(
                            lecture.course.hash,
                            lecture.hash,
                            lecture.title
                          ).catch(() => {})
                        }
                      >
                        <ExternalLink size={12} />
                        <span>Portal</span>
                      </button>
                      <button
                        type="button"
                        className="lecture-theater-close-btn pressable"
                        aria-label="Close theater mode"
                        onClick={closeTheater}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>

                  <EmbeddedVideoPlayer
                    stream={stream}
                    title={lecture.title}
                    playbackRate={playbackRate}
                    onPlaybackRateChange={setPlaybackRate}
                    expanded
                    onToggleExpand={closeTheater}
                    resumeStateRef={resumeStateRef}
                    autoPlay={resumeStateRef.current.playing}
                    videoElementRef={theaterVideoRef}
                  />
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
