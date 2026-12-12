/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Play, 
  Pause, 
  RotateCcw, 
  Maximize2, 
  Minimize2, 
  Settings as SettingsIcon, 
  X,
  Clock,
  AlertCircle,
  Share2,
  Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

type TimerState = 'IDLE' | 'RUNNING' | 'PAUSED' | 'OVERAGE';
type RemoteTimerState = {
  timeLeft: number;
  status: TimerState;
  initialDuration: number;
  updatedAt: number;
};

export default function App() {
  const serviceTitle = window.location.hostname.includes('fullgrace')
    ? 'Full Grace Service Timer'
    : 'RGC Pipeline Service Timer';

  useEffect(() => {
    document.title = serviceTitle;
  }, [serviceTitle]);

  // Viewer Mode Check
  const isViewer =
    new URLSearchParams(window.location.search).get('view') === 'true' ||
    window.location.hostname.startsWith('timer.');

  // Timer State
  const [timeLeft, setTimeLeft] = useState(0); // in seconds
  const [initialDuration, setInitialDuration] = useState(0);
  const [status, setStatus] = useState<TimerState>('IDLE');
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [copied, setCopied] = useState(false);

  // Input States
  const [minutes, setMinutes] = useState('10');
  const [seconds, setSeconds] = useState('00');

  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastActionAt = useRef(0);
  const lastUpdatedAt = useRef(0);
  const pendingAction = useRef<Promise<void>>(Promise.resolve());

  const applyRemoteState = useCallback((state: RemoteTimerState) => {
    if (
      !state || !Number.isFinite(state.updatedAt) ||
      !Number.isFinite(state.timeLeft) || !Number.isFinite(state.initialDuration) ||
      !['IDLE', 'RUNNING', 'PAUSED'].includes(state.status) ||
      state.updatedAt < Math.max(lastActionAt.current, lastUpdatedAt.current)
    ) return;
    lastUpdatedAt.current = state.updatedAt;
    setTimeLeft(state.timeLeft);
    setStatus(state.status);
    setInitialDuration(state.initialDuration);
  }, []);

  // SSE gives immediate updates; polling also works when a host buffers SSE.
  useEffect(() => {
    const poll = async () => {
      try {
        const response = await fetch('/api/timer', { cache: 'no-store' });
        if (response.ok) applyRemoteState(await response.json());
      } catch (error) {
        console.error('Failed to fetch timer state', error);
      }
    };
    const events = new EventSource('/api/timer/events');
    events.onmessage = (event) => {
      try {
        applyRemoteState(JSON.parse(event.data));
      } catch (error) {
        console.error('Invalid timer event', error);
      }
    };
    void poll();
    const polling = window.setInterval(poll, 3000);
    return () => {
      events.close();
      window.clearInterval(polling);
    };
  }, [applyRemoteState]);

  const syncState = useCallback((newState: { timeLeft: number; status: TimerState; initialDuration: number }) => {
    if (isViewer) return;
    const updatedAt = Math.max(Date.now(), lastUpdatedAt.current + 1, lastActionAt.current + 1);
    lastActionAt.current = updatedAt;
    pendingAction.current = pendingAction.current.then(async () => {
      const response = await fetch('/api/timer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...newState, updatedAt }),
      });
      if (!response.ok) throw new Error(`Timer update failed: ${response.status}`);
      applyRemoteState(await response.json());
    }).catch((error) => console.error('Failed to update timer state', error));
  }, [isViewer, applyRemoteState]);

  // Format time as MM:SS
  const formatTime = (totalSeconds: number) => {
    const isNegative = totalSeconds < 0;
    const absSeconds = Math.abs(totalSeconds);
    const totalMinutes = Math.floor(absSeconds / 60);
    const s = absSeconds % 60;

    return {
      isNegative,
      m: totalMinutes.toString().padStart(2, '0'),
      s: s.toString().padStart(2, '0')
    };
  };

  const startTimer = useCallback(() => {
    if (isViewer) return;
    let currentTotal = timeLeft;
    let currentInitial = initialDuration;

    if (status === 'IDLE') {
      const total = parseInt(minutes) * 60 + parseInt(seconds);
      if (total <= 0) return;
      currentTotal = total;
      currentInitial = total;
      setTimeLeft(total);
      setInitialDuration(total);
    }
    setStatus('RUNNING');
    setShowSettings(false);
    syncState({ timeLeft: currentTotal, status: 'RUNNING', initialDuration: currentInitial });
  }, [minutes, seconds, status, isViewer, timeLeft, initialDuration, syncState]);

  const restartTimer = useCallback(() => {
    if (isViewer) return;
    const total = parseInt(minutes) * 60 + parseInt(seconds);
    if (total <= 0) return;
    
    setTimeLeft(total);
    setInitialDuration(total);
    setStatus('RUNNING');
    setShowSettings(false);
    syncState({ timeLeft: total, status: 'RUNNING', initialDuration: total });
  }, [minutes, seconds, isViewer, syncState]);

  const pauseTimer = () => {
    if (isViewer) return;
    setStatus('PAUSED');
    syncState({ status: 'PAUSED', timeLeft, initialDuration });
  };

  const resetTimer = () => {
    if (isViewer) return;
    setStatus('IDLE');
    setTimeLeft(initialDuration);
    syncState({ status: 'IDLE', timeLeft: initialDuration, initialDuration });
    if (timerRef.current) clearInterval(timerRef.current);
  };

  const stopTimer = () => {
    if (isViewer) return;
    setStatus('IDLE');
    setTimeLeft(0);
    setShowSettings(true);
    syncState({ status: 'IDLE', timeLeft: 0, initialDuration });
    if (timerRef.current) clearInterval(timerRef.current);
  };

  useEffect(() => {
    if (status === 'RUNNING') {
      timerRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          const next = prev - 1;
          return next;
        });
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [status]);

  // Handle Fullscreen
  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().catch(err => {
        console.error(`Error attempting to enable full-screen mode: ${err.message}`);
      });
      setIsFullScreen(true);
    } else {
      document.exitFullscreen();
      setIsFullScreen(false);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullScreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const { isNegative, m, s } = formatTime(timeLeft);
  const isOverage = timeLeft < 0;

  return (
    <div 
      ref={containerRef}
      className={`min-h-screen w-full flex flex-col items-center justify-center transition-colors duration-500 ${
        isOverage ? 'bg-red-900' : 'bg-zinc-950'
      }`}
    >
      {/* Header / Top Bar */}
      <div className="absolute top-0 left-0 w-full p-6 flex justify-between items-center z-20">
        <div className="flex items-center gap-2">
          <Clock className="w-6 h-6 text-zinc-400" />
          <span className="font-mono text-sm tracking-widest text-zinc-500 uppercase">{serviceTitle.toUpperCase()}</span>
        </div>
        <div className="flex items-center gap-4">
          {!isViewer && (
            <button 
              onClick={() => {
                const url = new URL(window.location.href);
                url.searchParams.set('view', 'true');
                navigator.clipboard.writeText(url.toString());
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 transition-colors text-zinc-400 hover:text-white text-xs font-bold uppercase tracking-widest"
              title="Copy Viewer Link"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
              {copied ? 'Copied' : 'Viewer Link'}
            </button>
          )}
          {!isViewer && (
            <button 
              onClick={() => setShowSettings(!showSettings)}
              className="p-2 rounded-full hover:bg-white/10 transition-colors text-zinc-400 hover:text-white"
              title="Settings"
            >
              <SettingsIcon className="w-6 h-6" />
            </button>
          )}
          <button 
            onClick={toggleFullScreen}
            className="p-2 rounded-full hover:bg-white/10 transition-colors text-zinc-400 hover:text-white"
            title="Toggle Fullscreen"
          >
            {isFullScreen ? <Minimize2 className="w-6 h-6" /> : <Maximize2 className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Main Timer Display */}
      <main className="flex-1 flex flex-col items-center justify-center w-full px-4 select-none overflow-hidden">
        <motion.div 
          layout
          className="flex flex-col items-center justify-center w-full max-w-full"
        >
          {isOverage && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              className="mb-2 md:mb-6 flex flex-col items-center gap-1 md:gap-3"
            >
              <h2 className="text-[min(12vw,15vh)] font-black uppercase tracking-tighter text-white animate-pulse leading-none text-center">
                kindly allow next session to proceed
              </h2>
              <div className="flex items-center gap-2 px-3 py-1 md:px-5 md:py-2 bg-white/20 rounded-full backdrop-blur-md">
                <AlertCircle className="w-3 h-3 md:w-4 md:h-4 text-white" />
                <span className="text-[7px] md:text-xs font-bold uppercase tracking-[0.3em] text-white">Extra Time Spent</span>
              </div>
            </motion.div>
          )}

          <div className={`font-mono font-bold tracking-tighter flex items-baseline justify-center transition-all duration-300 leading-none ${
            isFullScreen 
              ? 'text-[min(32vw,55vh)]' 
              : 'text-[min(28vw,45vh)]'
          } ${isOverage ? 'text-white' : 'text-zinc-100'}`}>
            {isNegative && <span className="mr-[-0.05em] select-none">-</span>}
            <span className="tabular-nums">{m}</span>
            <span className="opacity-30 mx-[0.05em]">:</span>
            <span className="tabular-nums">{s}</span>
          </div>
        </motion.div>

        {/* Controls */}
        {!isViewer && (
          <div className={`mt-4 md:mt-12 flex items-center gap-4 md:gap-8 transition-opacity duration-300 ${isFullScreen && status === 'RUNNING' ? 'opacity-0 hover:opacity-100' : 'opacity-100'}`}>
            <button 
              onClick={resetTimer}
              className="group flex flex-col items-center gap-1 md:gap-2"
            >
              <div className="w-10 h-10 md:w-14 md:h-14 rounded-full border border-zinc-800 flex items-center justify-center group-hover:bg-zinc-800 transition-all">
                <RotateCcw className="w-4 h-4 md:w-6 md:h-6 text-zinc-400 group-hover:text-white" />
              </div>
              <span className="text-[8px] md:text-[10px] uppercase tracking-widest text-zinc-500 font-bold">Reset</span>
            </button>

            {status === 'RUNNING' ? (
              <button 
                onClick={pauseTimer}
                className="group flex flex-col items-center gap-1 md:gap-2"
              >
                <div className="w-16 h-16 md:w-24 md:h-24 rounded-full bg-white flex items-center justify-center group-hover:scale-105 transition-all shadow-xl shadow-white/5">
                  <Pause className="w-6 h-6 md:w-10 md:h-10 text-zinc-950 fill-zinc-950" />
                </div>
                <span className="text-[8px] md:text-[10px] uppercase tracking-widest text-zinc-500 font-bold">Pause</span>
              </button>
            ) : (
              <button 
                onClick={startTimer}
                className="group flex flex-col items-center gap-1 md:gap-2"
              >
                <div className="w-16 h-16 md:w-24 md:h-24 rounded-full bg-emerald-500 flex items-center justify-center group-hover:scale-105 transition-all shadow-xl shadow-emerald-500/20">
                  <Play className="w-6 h-6 md:w-10 md:h-10 text-zinc-950 fill-zinc-950 ml-1" />
                </div>
                <span className="text-[8px] md:text-[10px] uppercase tracking-widest text-zinc-500 font-bold">Start</span>
              </button>
            )}

            <button 
              onClick={stopTimer}
              className="group flex flex-col items-center gap-1 md:gap-2"
            >
              <div className="w-10 h-10 md:w-14 md:h-14 rounded-full border border-zinc-800 flex items-center justify-center group-hover:bg-red-500/10 group-hover:border-red-500/50 transition-all">
                <X className="w-4 h-4 md:w-6 md:h-6 text-zinc-400 group-hover:text-red-500" />
              </div>
              <span className="text-[8px] md:text-[10px] uppercase tracking-widest text-zinc-500 font-bold">Stop</span>
            </button>
          </div>
        )}
      </main>

      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/80 backdrop-blur-md"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="bg-zinc-900 border border-zinc-800 rounded-3xl p-8 w-full max-w-md shadow-2xl"
            >
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-xl font-bold tracking-tight">Timer Settings</h2>
                <button 
                  onClick={() => setShowSettings(false)}
                  className="p-2 rounded-full hover:bg-white/5 text-zinc-500 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold mb-3 block">Duration</label>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="flex flex-col gap-2">
                      <input 
                        type="text" 
                        value={minutes}
                        onChange={(e) => setMinutes(e.target.value.replace(/\D/g, '').slice(0, 3))}
                        className="bg-zinc-800 border border-zinc-700 rounded-xl p-4 text-center font-mono text-2xl focus:outline-none focus:border-emerald-500 transition-colors"
                        placeholder="10"
                      />
                      <span className="text-[10px] text-center uppercase tracking-widest text-zinc-600 font-bold">Minutes</span>
                    </div>
                    <div className="flex flex-col gap-2">
                      <input 
                        type="text" 
                        value={seconds}
                        onChange={(e) => setSeconds(e.target.value.replace(/\D/g, '').slice(0, 2))}
                        className="bg-zinc-800 border border-zinc-700 rounded-xl p-4 text-center font-mono text-2xl focus:outline-none focus:border-emerald-500 transition-colors"
                        placeholder="00"
                      />
                      <span className="text-[10px] text-center uppercase tracking-widest text-zinc-600 font-bold">Seconds</span>
                    </div>
                  </div>
                </div>

                <div className="pt-4 flex flex-col gap-3">
                  <button 
                    onClick={restartTimer}
                    className="w-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold py-4 rounded-xl transition-all flex items-center justify-center gap-2 group"
                  >
                    <RotateCcw className="w-5 h-5" />
                    Reset & Start New Timer
                  </button>
                  
                  {status !== 'IDLE' && (
                    <button 
                      onClick={stopTimer}
                      className="w-full bg-red-500/10 hover:bg-red-500/20 text-red-500 font-bold py-4 rounded-xl border border-red-500/20 transition-all flex items-center justify-center gap-2 group"
                    >
                      <X className="w-5 h-5" />
                      Stop Current Timer
                    </button>
                  )}
                  
                  {status === 'PAUSED' && (
                    <button 
                      onClick={startTimer}
                      className="w-full bg-zinc-800 hover:bg-zinc-700 text-white font-bold py-4 rounded-xl transition-all flex items-center justify-center gap-2 group"
                    >
                      <Play className="w-5 h-5 fill-white" />
                      Resume Current
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-8 pt-6 border-t border-zinc-800">
                <div className="flex items-start gap-3 text-zinc-500">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <p className="text-xs leading-relaxed">
                    The timer will continue to count up in red after reaching zero to track overage time.
                  </p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer Info */}
      <div className={`absolute bottom-6 left-0 w-full px-8 flex justify-between items-center transition-opacity duration-300 ${isFullScreen && status === 'RUNNING' ? 'opacity-0' : 'opacity-100'}`}>
        <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-600 font-bold">
          {status === 'IDLE' ? 'Ready' : status === 'RUNNING' ? 'Active' : 'Paused'}
        </div>
        <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-600 font-bold">
          {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    </div>
  );
}
