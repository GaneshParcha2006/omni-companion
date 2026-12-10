import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Heart,
  Shield,
  SquarePen,
  PanelLeft,
  Trash2,
  MessageSquare,
  ArrowUp,
  Brain,
  Sparkles,
  Activity,
  Plus,
  Paperclip,
  Play,
  FileText,
  X,
  Mic,
  MicOff,
  Volume2,
  Bell,
  Globe,
  Layers,
  LogOut,
  User,
  Lock,
  ArrowRight,
  Copy,
  Check,
} from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';
const AUTH_STORAGE_KEY = 'omnicompanion_user';

const PERSONA_THEMES = {
  girlfriend: {
    name: 'Maya',
    roleLabel: 'Girlfriend',
    tagline: 'Affectionate • Witty • Attentive',
    promptHeading: 'Where should we begin, babe?',
    accentText: 'text-rose-400',
    accentBg: 'bg-rose-500',
    accentHover: 'hover:bg-rose-600',
    accentGlow: 'shadow-rose-500/25',
    selectedCard: 'border-rose-500 bg-rose-500/15 ring-2 ring-rose-500/30',
    bubbleUser: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white',
    pillBg: 'bg-rose-500/15 border-rose-500/30 text-rose-300',
    ambientOrb: 'bg-rose-600/15',
    barGradient: 'from-rose-500 via-pink-500 to-amber-400',
    voiceOrbGradient: 'from-rose-400 via-pink-200 to-white',
    voiceOrbGlow: 'shadow-[0_0_90px_rgba(244,63,94,0.38)]',
    icon: Heart,
    suggestions: [
      'How was your day?',
      'I have a coding interview in 1 hour',
      'Ask me something about myself',
    ],
  },
  boyfriend: {
    name: 'Liam',
    roleLabel: 'Boyfriend',
    tagline: 'Grounded • Protective • Playful',
    promptHeading: 'Where should we begin?',
    accentText: 'text-cyan-400',
    accentBg: 'bg-cyan-500',
    accentHover: 'hover:bg-cyan-600',
    accentGlow: 'shadow-cyan-500/25',
    selectedCard: 'border-cyan-500 bg-cyan-500/15 ring-2 ring-cyan-500/30',
    bubbleUser: 'bg-gradient-to-br from-cyan-500 to-blue-600 text-white',
    pillBg: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300',
    ambientOrb: 'bg-cyan-600/15',
    barGradient: 'from-cyan-500 via-blue-500 to-indigo-400',
    voiceOrbGradient: 'from-indigo-400 via-sky-200 to-white',
    voiceOrbGlow: 'shadow-[0_0_90px_rgba(99,102,241,0.4)]',
    icon: Shield,
    suggestions: [
      'Give me a pep talk',
      'Remind me to take a break in 30 mins',
      'Quiz me on what I told you',
    ],
  },
};

function extractYouTubeId(url) {
  if (!url) return null;
  const match = url.match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

function cleanTextForSpeech(text) {
  if (!text) return '';
  return text
    .replace(/```[\s\S]*?```/g, ' I shared the code snippet for you in the chat. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
    .replace(/[#*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBrowserVoice(personaId) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const enVoices = voices.filter((v) => v.lang?.toLowerCase().startsWith('en'));
  const pool = enVoices.length ? enVoices : voices;

  if (personaId === 'girlfriend') {
    return (
      pool.find((v) =>
        /ava|aria|jenny|samantha|zira|victoria|female|google us english/i.test(v.name)
      ) || pool[0]
    );
  }
  return (
    pool.find((v) =>
      /andrew|guy|david|daniel|alex|mark|male|google uk english male/i.test(v.name)
    ) || pool[0]
  );
}

function CodeBlockWithCopy({ className, children }) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const language = match ? match[1] : 'code';
  const codeText = String(children).replace(/\n$/, '');

  const handleCopy = () => {
    navigator.clipboard.writeText(codeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-2.5 rounded-2xl overflow-hidden border border-white/10 bg-zinc-950 text-zinc-100 shadow-inner">
      <div className="flex items-center justify-between px-3.5 py-2 bg-zinc-900/90 border-b border-white/10 text-xs text-zinc-400">
        <span className="font-mono uppercase tracking-wider text-[11px]">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-xs sm:text-[13px] leading-relaxed font-mono text-zinc-200">
        <code>{codeText}</code>
      </pre>
    </div>
  );
}

function FormattedMessage({ content }) {
  return (
    <div className="prose prose-invert prose-sm max-w-none break-words leading-relaxed space-y-2">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ inline, className, children, ...props }) {
            const isBlock = !inline && (className || String(children).includes('\n'));
            if (isBlock) {
              return <CodeBlockWithCopy className={className}>{children}</CodeBlockWithCopy>;
            }
            return (
              <code
                className="px-1.5 py-0.5 rounded-md bg-black/40 border border-white/10 font-mono text-xs text-amber-200"
                {...props}
              >
                {children}
              </code>
            );
          },
          p({ children }) {
            return <p className="mb-2 last:mb-0 whitespace-pre-wrap">{children}</p>;
          },
          ul({ children }) {
            return <ul className="list-disc pl-5 space-y-1 my-1.5">{children}</ul>;
          },
          ol({ children }) {
            return <ol className="list-decimal pl-5 space-y-1 my-1.5">{children}</ol>;
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="underline text-sky-300 hover:text-sky-200"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (!parsed?.token) {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  });

  const [authMode, setAuthMode] = useState('login');
  const [authUsername, setAuthUsername] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [signupPersona, setSignupPersona] = useState('girlfriend');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const persona = currentUser?.persona_id || 'girlfriend';

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);

  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [mood, setMood] = useState('warm');
  const [affinity, setAffinity] = useState(50);

  const [memoryScope, setMemoryScope] = useState('thread');
  const [memories, setMemories] = useState([]);
  const [recalledNow, setRecalledNow] = useState([]);
  const [followUpTopic, setFollowUpTopic] = useState(null);
  const [followUpAt, setFollowUpAt] = useState(null);

  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);

  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [playingAudioIdx, setPlayingAudioIdx] = useState(null);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceStatus, setVoiceStatus] = useState('idle');

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [activeModalInput, setActiveModalInput] = useState(null);
  const [tempAttachmentValue, setTempAttachmentValue] = useState('');
  const [attachedImage, setAttachedImage] = useState(null);
  const [attachedYoutube, setAttachedYoutube] = useState('');
  const [attachedReference, setAttachedReference] = useState('');

  const fileInputRef = useRef(null);
  const chatEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const voiceSendRef = useRef(null);

  const activeThemeKey = currentUser
    ? persona
    : authMode === 'signup'
    ? signupPersona
    : 'girlfriend';
  const theme = PERSONA_THEMES[activeThemeKey] || PERSONA_THEMES.girlfriend;
  const PersonaIcon = theme.icon;

  // Preload browser speech voices immediately on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }, []);

  const stopAudio = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingAudioIdx(null);
    setVoiceStatus('idle');
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const exitVoiceMode = () => {
    stopListening();
    stopAudio();
    setVoiceTranscript('');
    setVoiceStatus('idle');
    setVoiceModeOpen(false);
  };

  const handleLogout = () => {
    exitVoiceMode();
    localStorage.removeItem(AUTH_STORAGE_KEY);
    setCurrentUser(null);
    setSessions([]);
    setActiveSessionId(null);
    setMessages([]);
    setMemories([]);
    setRecalledNow([]);
    setFollowUpTopic(null);
    setFollowUpAt(null);
  };

  const authFetch = async (url, options = {}) => {
    const headers = {
      ...(options.headers || {}),
      ...(currentUser?.token ? { Authorization: `Bearer ${currentUser.token}` } : {}),
    };
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      handleLogout();
      throw new Error('Unauthorized');
    }
    return res;
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!authUsername.trim() || !authPassword.trim()) {
      setAuthError('Please enter both a username and password.');
      return;
    }

    setAuthLoading(true);
    try {
      const isSignup = authMode === 'signup';
      const endpoint = isSignup ? '/auth/signup' : '/auth/login';
      const payload = isSignup
        ? {
            username: authUsername.trim(),
            password: authPassword,
            persona_id: signupPersona,
          }
        : {
            username: authUsername.trim(),
            password: authPassword,
          };

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.detail || 'Authentication failed.');
        return;
      }

      const userObj = {
        user_id: data.user_id,
        username: data.username,
        persona_id: data.persona_id,
        token: data.token,
      };
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userObj));
      setCurrentUser(userObj);
      setAuthPassword('');
    } catch {
      setAuthError('Cannot reach backend server. If Render is waking up, wait 30 seconds and try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const speakTextInstant = (rawText, idx = null) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceStatus('idle');
      return;
    }

    const spoken = cleanTextForSpeech(rawText);
    if (!spoken) {
      setVoiceStatus('idle');
      return;
    }

    stopAudio();

    const utterance = new SpeechSynthesisUtterance(spoken);
    const chosenVoice = pickBrowserVoice(persona);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }
    utterance.rate = 1.05;
    utterance.pitch = persona === 'girlfriend' ? 1.06 : 0.96;

    utterance.onstart = () => {
      setPlayingAudioIdx(idx);
      setVoiceStatus('speaking');
    };
    utterance.onend = () => {
      setPlayingAudioIdx(null);
      setVoiceStatus('idle');
    };
    utterance.onerror = () => {
      setPlayingAudioIdx(null);
      setVoiceStatus('idle');
    };

    window.speechSynthesis.speak(utterance);
  };

  const replayMessageVoice = (msg, idx) => {
    if (playingAudioIdx === idx) {
      stopAudio();
      return;
    }
    speakTextInstant(msg.content, idx);
  };

  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    stopListening();
    stopAudio();
    setActiveSessionId(null);
    setMessages([]);
    setMemories([]);
    setRecalledNow([]);
    setFollowUpTopic(null);
    setFollowUpAt(null);
    setMood('warm');
    setAffinity(50);

    authFetch(`${API_BASE}/sessions/${currentUser.user_id}/${currentUser.persona_id}`)
      .then((res) => res.json())
      .then((list) => {
        if (!active) return;
        setSessions(Array.isArray(list) ? list : []);
      })
      .catch((err) => console.error('Failed to load sessions:', err));

    return () => {
      active = false;
    };
  }, [currentUser]);

  const selectSession = async (sessionId, scopeOverride = memoryScope) => {
    stopAudio();
    setActiveSessionId(sessionId);
    setRecalledNow([]);
    try {
      const res = await authFetch(
        `${API_BASE}/session/${sessionId}?memory_scope=${scopeOverride}&voice_enabled=false`
      );
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages || []);
      setMood(data.mood || 'warm');
      setAffinity(data.affinity_score ?? 50);
      setMemories(data.memories || []);
      setFollowUpTopic(data.follow_up_topic || null);
      setFollowUpAt(data.follow_up_at || null);
    } catch (err) {
      console.error('Error loading session:', err);
    }
  };

  const handleScopeChange = (newScope) => {
    setMemoryScope(newScope);
    if (activeSessionId) {
      selectSession(activeSessionId, newScope);
    }
  };

  const handleDeleteMemory = async (memoryId) => {
    try {
      await authFetch(`${API_BASE}/memories/${memoryId}`, { method: 'DELETE' });
      setMemories((prev) => prev.filter((m) => m.id !== memoryId));
    } catch (err) {
      console.error('Failed to delete memory:', err);
    }
  };

  const handleTriggerCheckinNow = async () => {
    if (!activeSessionId || isTyping) return;
    setIsTyping(true);
    try {
      const res = await authFetch(
        `${API_BASE}/session/${activeSessionId}/checkin-now?voice_enabled=false`,
        { method: 'POST' }
      );
      if (!res.ok) return;
      const data = await res.json();
      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply }]);
      setFollowUpTopic(null);
      setFollowUpAt(null);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSessionId ? { ...s, follow_up_topic: null, follow_up_at: null } : s
        )
      );
    } catch (err) {
      console.error('Failed proactive check-in:', err);
    } finally {
      setIsTyping(false);
    }
  };

  useEffect(() => {
    if (!activeSessionId || !followUpTopic || !followUpAt || isTyping) return;

    const checkDue = () => {
      const dueMs = new Date(followUpAt).getTime();
      if (!Number.isNaN(dueMs) && Date.now() >= dueMs) {
        handleTriggerCheckinNow();
      }
    };

    checkDue();
    const timer = setInterval(checkDue, 15000);
    return () => clearInterval(timer);
  }, [activeSessionId, followUpTopic, followUpAt, isTyping]);

  const clearAttachments = () => {
    setAttachedImage(null);
    setAttachedYoutube('');
    setAttachedReference('');
    setActiveModalInput(null);
    setTempAttachmentValue('');
    setPlusMenuOpen(false);
  };

  const handleNewChat = () => {
    stopAudio();
    setActiveSessionId(null);
    setMessages([]);
    setMemories([]);
    setRecalledNow([]);
    setFollowUpTopic(null);
    setFollowUpAt(null);
    setMood('warm');
    setAffinity(50);
    clearAttachments();
  };

  const handleDeleteSession = async (e, sessionId) => {
    e.stopPropagation();
    try {
      await authFetch(`${API_BASE}/sessions/${sessionId}`, { method: 'DELETE' });
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        handleNewChat();
      }
    } catch (err) {
      console.error('Failed to delete session:', err);
    }
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const handleImageFile = (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      setAttachedImage(reader.result);
      setPlusMenuOpen(false);
    };
    reader.readAsDataURL(file);
  };

  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        handleImageFile(file);
        return;
      }
    }
  };

  const saveModalAttachment = () => {
    const val = tempAttachmentValue.trim();
    if (!val) return;
    if (activeModalInput === 'youtube') {
      setAttachedYoutube(val);
    } else if (activeModalInput === 'reference') {
      setAttachedReference(val);
    }
    setActiveModalInput(null);
    setTempAttachmentValue('');
    setPlusMenuOpen(false);
  };

  const hasAnyAttachment = Boolean(attachedImage || attachedYoutube || attachedReference);

  const sendMessageText = async (textToSend, isVoiceTurn = false) => {
    if (!currentUser) return;
    const trimmed = textToSend.trim();
    if ((!trimmed && !hasAnyAttachment) || isTyping) return;

    stopAudio();
    const currentImg = isVoiceTurn ? null : attachedImage;
    const currentYt = isVoiceTurn ? '' : attachedYoutube;
    const currentRef = isVoiceTurn ? '' : attachedReference;

    const optimisticMsg = {
      role: 'user',
      content: trimmed,
      image: currentImg,
      youtube: currentYt,
      reference: currentRef,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    if (!isVoiceTurn) {
      setInput('');
      clearAttachments();
    } else {
      setVoiceStatus('thinking');
    }
    setIsTyping(true);

    try {
      const res = await authFetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: currentUser.user_id,
          persona_id: persona,
          message: trimmed,
          session_id: activeSessionId,
          image_data: currentImg,
          youtube_url: currentYt || null,
          reference_text: currentRef || null,
          voice_enabled: false,
          memory_scope: memoryScope,
        }),
      });

      if (!res.ok) {
        let errDetail = `Server error (${res.status})`;
        try {
          const errData = await res.json();
          if (errData?.detail) errDetail = errData.detail;
        } catch {}
        throw new Error(errDetail);
      }

      const data = await res.json();

      if (!activeSessionId && data.session_id) {
        setActiveSessionId(data.session_id);
        setSessions((prev) => [
          {
            id: data.session_id,
            title: data.title || trimmed.slice(0, 36) || 'Shared media',
            mood: data.mood,
            affinity_score: data.affinity_score,
            follow_up_topic: data.follow_up_topic,
            follow_up_at: data.follow_up_at,
          },
          ...prev,
        ]);
      } else {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === data.session_id
              ? {
                  ...s,
                  title: data.title || s.title,
                  follow_up_topic: data.follow_up_topic ?? s.follow_up_topic,
                  follow_up_at: data.follow_up_at ?? s.follow_up_at,
                }
              : s
          )
        );
      }

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply },
      ]);

      if (isVoiceTurn && data.reply) {
        speakTextInstant(data.reply);
      }

      if (data.mood) setMood(data.mood);
      if (typeof data.affinity_score === 'number') setAffinity(data.affinity_score);
      if (data.recalled_memories) setRecalledNow(data.recalled_memories);
      if (data.follow_up_topic) {
        setFollowUpTopic(data.follow_up_topic);
        setFollowUpAt(data.follow_up_at || null);
      }
      if (data.saved_memory) {
        setMemories((prev) =>
          prev.some((m) => m.id === data.saved_memory.id) ? prev : [data.saved_memory, ...prev]
        );
      }
    } catch (err) {
      if (err?.message === 'Unauthorized') return;
      console.error('Chat error:', err);
      if (isVoiceTurn) setVoiceStatus('idle');
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content:
            err?.message && err.message !== 'Failed to fetch'
              ? `Error: ${err.message}`
              : 'The server took too long to respond. Please try again in a few seconds!',
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  voiceSendRef.current = (spokenText) => sendMessageText(spokenText, true);

  const handleTapToTalk = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Your browser does not support Speech Recognition. Try Chrome or Edge!');
      return;
    }

    if (isListening) {
      stopListening();
      setVoiceStatus('idle');
      return;
    }

    stopAudio();
    setVoiceTranscript('');

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;

    let finalTranscript = '';

    recognition.onstart = () => {
      setIsListening(true);
      setVoiceStatus('listening');
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript;
        } else {
          interim += transcript;
        }
      }
      setVoiceTranscript(finalTranscript || interim);
    };

    recognition.onerror = () => {
      setIsListening(false);
      setVoiceStatus('idle');
    };

    recognition.onend = () => {
      setIsListening(false);
      const cleanSpoken = finalTranscript.trim();
      if (cleanSpoken) {
        voiceSendRef.current(cleanSpoken);
      } else {
        setVoiceStatus('idle');
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessageText(input, false);
  };

  if (!currentUser) {
    return (
      <div className="relative min-h-screen w-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4 overflow-hidden selection:bg-white/20">
        <motion.div
          key={`auth-orb-${activeThemeKey}`}
          initial={{ opacity: 0.3 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6 }}
          className={`pointer-events-none fixed top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[420px] rounded-full blur-[150px] ${theme.ambientOrb}`}
        />

        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="relative z-10 w-full max-w-md rounded-3xl bg-zinc-900/90 backdrop-blur-2xl border border-white/10 p-6 sm:p-8 shadow-2xl space-y-6"
        >
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-white/5 border border-white/10 mb-1">
              <PersonaIcon className={`w-6 h-6 ${theme.accentText}`} />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              {authMode === 'login' ? 'Welcome Back' : 'Create Your Account'}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400">
              {authMode === 'login'
                ? 'Log in to continue talking with your companion.'
                : 'Choose your companion permanently when creating your account.'}
            </p>
          </div>

          <div className="grid grid-cols-2 p-1 rounded-2xl bg-zinc-950 border border-white/10 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
              }}
              className={`py-2 rounded-xl transition-colors cursor-pointer ${
                authMode === 'login'
                  ? 'bg-white/10 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setAuthError('');
              }}
              className={`py-2 rounded-xl transition-colors cursor-pointer ${
                authMode === 'signup'
                  ? 'bg-white/10 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-400 px-1">Username</label>
              <div className="flex items-center gap-2.5 bg-zinc-950 border border-white/10 focus-within:border-white/30 rounded-2xl px-3.5 py-2.5">
                <User className="w-4 h-4 text-zinc-500 shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={authUsername}
                  onChange={(e) => setAuthUsername(e.target.value)}
                  placeholder="Enter your username..."
                  className="flex-1 bg-transparent text-sm text-white placeholder-zinc-600 outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-400 px-1">Password</label>
              <div className="flex items-center gap-2.5 bg-zinc-950 border border-white/10 focus-within:border-white/30 rounded-2xl px-3.5 py-2.5">
                <Lock className="w-4 h-4 text-zinc-500 shrink-0" />
                <input
                  type="password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Enter your password..."
                  className="flex-1 bg-transparent text-sm text-white placeholder-zinc-600 outline-none"
                />
              </div>
            </div>

            {authMode === 'signup' && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between px-1">
                  <label className="text-xs font-medium text-zinc-300">
                    Choose your companion
                  </label>
                  <span className="text-[11px] text-zinc-500">Permanent choice</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {['girlfriend', 'boyfriend'].map((key) => {
                    const item = PERSONA_THEMES[key];
                    const Icon = item.icon;
                    const isSelected = signupPersona === key;
                    return (
                      <motion.button
                        key={key}
                        type="button"
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => setSignupPersona(key)}
                        className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer space-y-1.5 ${
                          isSelected
                            ? item.selectedCard
                            : 'bg-zinc-950/80 border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className={`w-7 h-7 rounded-xl ${item.accentBg} flex items-center justify-center`}>
                            <Icon className="w-3.5 h-3.5 text-white" />
                          </div>
                          <span className="text-[11px] font-medium text-zinc-400">
                            {item.roleLabel}
                          </span>
                        </div>
                        <div className="font-semibold text-sm text-white">{item.name}</div>
                        <div className="text-[11px] text-zinc-400 leading-snug">
                          {item.tagline}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            )}

            {authError && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
                {authError}
              </div>
            )}

            <motion.button
              type="submit"
              disabled={authLoading}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              className={`w-full flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-semibold text-white shadow-lg ${theme.accentBg} ${theme.accentHover} ${theme.accentGlow} disabled:opacity-50 cursor-pointer`}
            >
              <span>
                {authLoading
                  ? 'Connecting...'
                  : authMode === 'login'
                  ? 'Log In'
                  : `Sign Up with ${theme.name}`}
              </span>
              <ArrowRight className="w-4 h-4" />
            </motion.button>
          </form>
        </motion.div>
      </div>
    );
  }

  const renderComposer = (placement = 'bottom') => {
    const isCentered = placement === 'center';
    return (
      <div className="relative w-full">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleImageFile(e.target.files?.[0])}
        />

        {hasAnyAttachment && (
          <div className="mb-2.5 flex flex-wrap items-center gap-2 px-2">
            {attachedImage && (
              <div className="relative group rounded-xl overflow-hidden border border-white/15 bg-zinc-900">
                <img src={attachedImage} alt="Preview" className="h-16 w-16 object-cover" />
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="absolute top-1 right-1 p-0.5 rounded-full bg-black/80 text-white hover:bg-rose-500 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {attachedYoutube && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200">
                <Play className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span className="max-w-[200px] truncate">{attachedYoutube}</span>
                <button
                  type="button"
                  onClick={() => setAttachedYoutube('')}
                  className="text-red-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {attachedReference && (
              <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs ${theme.pillBg}`}>
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="max-w-[200px] truncate">{attachedReference}</span>
                <button
                  type="button"
                  onClick={() => setAttachedReference('')}
                  className="opacity-80 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="flex items-center gap-2 bg-zinc-900/95 border border-white/15 focus-within:border-white/30 rounded-full px-3.5 py-2 shadow-2xl transition-colors">
            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen((v) => !v);
                setActiveModalInput(null);
              }}
              title="Add photos, YouTube link, or reference"
              className={`p-2 rounded-full transition-all cursor-pointer ${
                plusMenuOpen
                  ? 'bg-white/15 text-white rotate-45'
                  : 'text-zinc-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <Plus className="w-4 h-4" />
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={handlePaste}
              placeholder={`Message ${theme.name} or paste an image...`}
              className="flex-1 bg-transparent text-sm sm:text-base text-white placeholder-zinc-500 outline-none"
            />

            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                stopAudio();
                setVoiceTranscript('');
                setVoiceStatus('idle');
                setVoiceModeOpen(true);
              }}
              title={`Open Voice Mode with ${theme.name}`}
              className="p-2.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Mic className="w-4 h-4" />
            </motion.button>

            <motion.button
              type="submit"
              disabled={(!input.trim() && !hasAnyAttachment) || isTyping}
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              className={`p-2.5 rounded-full ${theme.accentBg} ${theme.accentHover} text-white shadow-lg ${theme.accentGlow} disabled:opacity-30 disabled:pointer-events-none cursor-pointer`}
            >
              <ArrowUp className="w-4 h-4" />
            </motion.button>
          </div>
        </form>

        <AnimatePresence>
          {plusMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: isCentered ? -6 : 6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: isCentered ? -6 : 6, scale: 0.97 }}
              transition={{ duration: 0.15 }}
              className={`absolute left-0 ${
                isCentered ? 'top-full mt-2.5' : 'bottom-full mb-2.5'
              } w-64 p-1.5 rounded-2xl bg-zinc-900 border border-white/15 shadow-2xl z-40 text-left`}
            >
              {!activeModalInput ? (
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/10 text-sm text-zinc-100 transition-colors cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4 text-zinc-300 shrink-0" />
                    <span>Add photos</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveModalInput('youtube');
                      setTempAttachmentValue(attachedYoutube);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/10 text-sm text-zinc-100 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 text-zinc-300 shrink-0" />
                    <span>Add YouTube link</span>
                  </button>

                  <div className="my-1 border-t border-white/10" />

                  <button
                    type="button"
                    onClick={() => {
                      setActiveModalInput('reference');
                      setTempAttachmentValue(attachedReference);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/10 text-sm text-zinc-100 transition-colors cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-zinc-300 shrink-0" />
                    <span>Add reference / notes</span>
                  </button>
                </div>
              ) : (
                <div className="p-2 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                    <span>
                      {activeModalInput === 'youtube' ? 'YouTube URL' : 'Reference / Link / Note'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveModalInput(null)}
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {activeModalInput === 'youtube' ? (
                    <input
                      type="url"
                      autoFocus
                      value={tempAttachmentValue}
                      onChange={(e) => setTempAttachmentValue(e.target.value)}
                      onKeyDown={(e) =>
                        e.key === 'Enter' && (e.preventDefault(), saveModalAttachment())
                      }
                      placeholder="https://youtube.com/watch?v=..."
                      className="w-full bg-zinc-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
                    />
                  ) : (
                    <textarea
                      rows={3}
                      autoFocus
                      value={tempAttachmentValue}
                      onChange={(e) => setTempAttachmentValue(e.target.value)}
                      placeholder="Paste link, quote, or context..."
                      className="w-full bg-zinc-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none resize-none"
                    />
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveModalInput(null)}
                      className="px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={saveModalAttachment}
                      className={`px-3 py-1 rounded-lg text-xs font-medium text-white ${theme.accentBg} cursor-pointer`}
                    >
                      Attach
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <div className="relative h-screen w-screen bg-zinc-950 text-zinc-100 flex overflow-hidden selection:bg-white/20">
      <AnimatePresence>
        {voiceModeOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 z-50 bg-black flex flex-col justify-between p-6 text-white"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold tracking-tight text-zinc-200">
                <PersonaIcon className={`w-4 h-4 ${theme.accentText}`} />
                <span>OmniCompanion • {theme.name}</span>
              </div>

              <button
                type="button"
                onClick={exitVoiceMode}
                title="Exit Voice Mode"
                className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-7">
              <div className="space-y-2">
                <h2 className="text-3xl font-semibold tracking-tight">Meet Voice</h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Say what&apos;s on your mind. {theme.name} listens and responds out loud immediately.
                </p>
              </div>

              <motion.div
                animate={
                  voiceStatus === 'listening'
                    ? { scale: [1, 1.12, 1], rotate: [0, 6, -6, 0] }
                    : voiceStatus === 'speaking'
                    ? { scale: [1, 1.16, 0.97, 1.1, 1] }
                    : voiceStatus === 'thinking'
                    ? { scale: [1, 0.94, 1.04, 1], opacity: [0.85, 1, 0.85] }
                    : { scale: [1, 1.03, 1] }
                }
                transition={{
                  repeat: Infinity,
                  duration:
                    voiceStatus === 'speaking'
                      ? 1.1
                      : voiceStatus === 'listening'
                      ? 1.4
                      : 3.6,
                  ease: 'easeInOut',
                }}
                className={`relative w-40 h-40 rounded-full bg-gradient-to-br ${theme.voiceOrbGradient} ${theme.voiceOrbGlow} overflow-hidden`}
              >
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.65),transparent_60%)]" />
                <div className="absolute -bottom-6 -right-4 w-32 h-24 rounded-full bg-white/75 blur-md" />
              </motion.div>

              <div className="min-h-[24px] text-xs text-zinc-400">
                {voiceStatus === 'listening' && (
                  <span className="text-rose-400 font-medium">
                    {voiceTranscript || 'Listening to you...'}
                  </span>
                )}
                {voiceStatus === 'thinking' && <span>{theme.name} is thinking...</span>}
                {voiceStatus === 'speaking' && (
                  <span className={theme.accentText}>{theme.name} is speaking...</span>
                )}
              </div>

              <motion.button
                type="button"
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.96 }}
                onClick={handleTapToTalk}
                disabled={voiceStatus === 'thinking'}
                className={`flex items-center gap-2.5 px-6 py-3 rounded-full border text-sm font-medium transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                    : 'bg-zinc-900/90 hover:bg-zinc-800 border-white/15 text-white'
                } disabled:opacity-40`}
              >
                {isListening ? (
                  <>
                    <MicOff className="w-4 h-4 text-rose-400 animate-pulse" />
                    <span>Tap to stop</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>Tap to talk</span>
                  </>
                )}
              </motion.button>
            </div>

            <div className="max-w-md mx-auto w-full text-center space-y-3 pb-2">
              <div className="px-4 py-3 rounded-xl bg-zinc-950 border border-white/10 text-xs text-zinc-400 flex items-center justify-center gap-2.5">
                <Mic className="w-4 h-4 text-zinc-400 shrink-0" />
                <span>
                  Tap the button above when you&apos;re ready to speak. Your voice chat saves directly to this thread.
                </span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className={`pointer-events-none fixed top-0 left-1/2 -translate-x-1/2 w-[700px] h-[360px] rounded-full blur-[140px] ${theme.ambientOrb}`}
      />

      <AnimatePresence initial={false}>
        {sidebarOpen && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 268, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            className="h-full bg-zinc-900/90 border-r border-white/10 flex flex-col shrink-0 overflow-hidden z-20"
          >
            <div className="p-3 flex items-center justify-between">
              <div className="flex items-center gap-2 px-2">
                <div className={`w-6 h-6 rounded-lg ${theme.accentBg} flex items-center justify-center`}>
                  <PersonaIcon className="w-3.5 h-3.5 text-white" />
                </div>
                <span className="font-semibold text-sm tracking-tight text-zinc-100">
                  OmniCompanion
                </span>
              </div>
              <motion.button
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => setSidebarOpen(false)}
                title="Close sidebar"
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                <PanelLeft className="w-4 h-4" />
              </motion.button>
            </div>

            <div className="px-3 pb-3">
              <motion.button
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleNewChat}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-sm font-medium text-zinc-100 transition-colors cursor-pointer"
              >
                <SquarePen className={`w-4 h-4 ${theme.accentText}`} />
                <span>New chat</span>
              </motion.button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 space-y-1">
              <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {theme.name}&apos;s Chats
              </div>

              {sessions.length === 0 ? (
                <p className="px-2 py-3 text-xs text-zinc-500">
                  No saved threads yet. Start chatting to create one!
                </p>
              ) : (
                sessions.map((s) => {
                  const isSelected = activeSessionId === s.id;
                  return (
                    <motion.div
                      key={s.id}
                      layout
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      onClick={() => selectSession(s.id)}
                      className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-white/10 text-white font-medium'
                          : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{s.title}</span>
                      </div>

                      <div className="flex items-center gap-1">
                        {s.follow_up_topic && (
                          <Bell
                            title={`Scheduled check-in: ${s.follow_up_topic}`}
                            className={`w-3 h-3 ${theme.accentText} shrink-0`}
                          />
                        )}
                        <button
                          type="button"
                          onClick={(e) => handleDeleteSession(e, s.id)}
                          title="Delete chat & memory"
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/10 transition-all cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`w-7 h-7 rounded-full ${theme.accentBg} flex items-center justify-center text-xs font-bold text-white uppercase shrink-0`}>
                  {currentUser.username.slice(0, 1)}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100 truncate">
                    {currentUser.username}
                  </div>
                  <div className="text-[10px] text-zinc-500">
                    {theme.name} ({theme.roleLabel})
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="Log out"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log out</span>
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col h-full relative z-10 min-w-0">
        <header className="h-14 px-4 flex items-center justify-between border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            {!sidebarOpen && (
              <>
                <motion.button
                  whileHover={{ scale: 1.08 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => setSidebarOpen(true)}
                  title="Open sidebar"
                  className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <PanelLeft className="w-4 h-4" />
                </motion.button>
                <motion.button
                  whileHover={{ scale: 1.08 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={handleNewChat}
                  title="New chat"
                  className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <SquarePen className="w-4 h-4" />
                </motion.button>
              </>
            )}

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-zinc-900 border border-white/10">
              <div className={`w-5 h-5 rounded-lg ${theme.accentBg} flex items-center justify-center`}>
                <PersonaIcon className="w-3 h-3 text-white" />
              </div>
              <span className="text-xs font-semibold text-white">{theme.name}</span>
              <span className="text-[11px] text-zinc-400">• {theme.roleLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium capitalize border ${theme.pillBg}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${theme.accentBg}`} />
              {mood} • {affinity}%
            </span>

            <motion.button
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => setMemoryDrawerOpen((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                memoryDrawerOpen
                  ? `${theme.pillBg}`
                  : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Memory</span>
              {memories.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-[10px]">
                  {memories.length}
                </span>
              )}
            </motion.button>
          </div>
        </header>

        {followUpTopic && (
          <div className="px-4 py-2 bg-zinc-900/80 border-b border-white/10 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-zinc-300 min-w-0">
              <Bell className={`w-3.5 h-3.5 ${theme.accentText} shrink-0`} />
              <span className="truncate">
                Auto check-in armed: <strong className="text-white">{followUpTopic}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={handleTriggerCheckinNow}
              className={`px-2.5 py-1 rounded-lg font-medium text-white shrink-0 ${theme.accentBg} ${theme.accentHover} cursor-pointer`}
            >
              Check In Now
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center px-4 pb-12">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="w-full max-w-2xl flex flex-col items-center text-center space-y-7"
            >
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100">
                {theme.promptHeading}
              </h1>

              {renderComposer('center')}

              <div className="flex flex-wrap items-center justify-center gap-2">
                {theme.suggestions.map((prompt) => (
                  <motion.button
                    key={prompt}
                    type="button"
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => sendMessageText(prompt, false)}
                    className="px-4 py-2 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-white/10 text-xs text-zinc-300 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </motion.button>
                ))}
              </div>
            </motion.div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4 py-6">
              <div className="max-w-3xl mx-auto space-y-5">
                <AnimatePresence initial={false}>
                  {messages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const ytId = extractYouTubeId(msg.youtube);
                    return (
                      <motion.div
                        key={`${activeSessionId}-${idx}`}
                        initial={{ opacity: 0, y: 10, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                        className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`group relative max-w-[85%] px-4 py-3 rounded-3xl text-sm sm:text-[15px] leading-relaxed shadow-md space-y-2.5 overflow-x-auto ${
                            isUser
                              ? `${theme.bubbleUser} rounded-br-md`
                              : 'bg-zinc-900 border border-white/10 text-zinc-100 rounded-bl-md'
                          }`}
                        >
                          {msg.image && (
                            <img
                              src={msg.image}
                              alt="Shared attachment"
                              className="max-h-60 rounded-2xl object-cover border border-white/15"
                            />
                          )}

                          {msg.youtube && (
                            <a
                              href={msg.youtube}
                              target="_blank"
                              rel="noreferrer"
                              className="block rounded-2xl overflow-hidden bg-black/30 border border-white/15 hover:border-white/30 transition-colors"
                            >
                              {ytId && (
                                <img
                                  src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`}
                                  alt="YouTube thumbnail"
                                  className="w-full max-h-44 object-cover"
                                />
                              )}
                              <div className="px-3 py-2 flex items-center gap-2 text-xs">
                                <Play className="w-4 h-4 text-red-400 shrink-0" />
                                <span className="truncate">{msg.youtube}</span>
                              </div>
                            </a>
                          )}

                          {msg.reference && (
                            <div className="p-2.5 rounded-xl bg-black/25 border border-white/15 text-xs whitespace-pre-wrap">
                              <div className="font-semibold opacity-75 mb-1 flex items-center gap-1">
                                <FileText className="w-3 h-3" /> Reference
                              </div>
                              {msg.reference}
                            </div>
                          )}

                          {msg.content &&
                            (isUser ? (
                              <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                            ) : (
                              <FormattedMessage content={msg.content} />
                            ))}

                          {!isUser && msg.content && (
                            <div className="pt-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() => replayMessageVoice(msg, idx)}
                                title="Listen to this message"
                                className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                              >
                                <Volume2
                                  className={`w-3.5 h-3.5 ${
                                    playingAudioIdx === idx ? `${theme.accentText} animate-pulse` : ''
                                  }`}
                                />
                                <span>{playingAudioIdx === idx ? 'Stop voice' : 'Play voice'}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>

                {isTyping && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex justify-start"
                  >
                    <div className="px-4 py-3 rounded-3xl rounded-bl-md bg-zinc-900 border border-white/10 flex items-center gap-1.5">
                      {[0, 1, 2].map((dot) => (
                        <motion.span
                          key={dot}
                          animate={{ y: [0, -5, 0] }}
                          transition={{
                            repeat: Infinity,
                            duration: 0.65,
                            delay: dot * 0.14,
                          }}
                          className={`w-2 h-2 rounded-full ${theme.accentBg}`}
                        />
                      ))}
                    </div>
                  </motion.div>
                )}
                <div ref={chatEndRef} />
              </div>
            </div>

            <div className="px-4 pb-4 pt-2">
              <div className="max-w-3xl mx-auto">{renderComposer('bottom')}</div>
            </div>
          </>
        )}
      </div>

      <AnimatePresence>
        {memoryDrawerOpen && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 320, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            className="h-full bg-zinc-900/95 border-l border-white/10 p-4 flex flex-col gap-4 shrink-0 overflow-y-auto z-20"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Activity className={`w-4 h-4 ${theme.accentText}`} />
                <span>Telemetry & Memory</span>
              </div>
              {activeSessionId && (
                <button
                  type="button"
                  onClick={(e) => handleDeleteSession(e, activeSessionId)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete Chat</span>
                </button>
              )}
            </div>

            <div className="p-1 rounded-xl bg-zinc-950 border border-white/10 grid grid-cols-2 gap-1 text-xs">
              <button
                type="button"
                onClick={() => handleScopeChange('thread')}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  memoryScope === 'thread'
                    ? `${theme.accentBg} text-white`
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Thread Only</span>
              </button>
              <button
                type="button"
                onClick={() => handleScopeChange('global')}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  memoryScope === 'global'
                    ? `${theme.accentBg} text-white`
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Global Persona</span>
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-zinc-950/80 border border-white/5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Mood</span>
                <span className={`px-2.5 py-0.5 rounded-full capitalize border ${theme.pillBg}`}>
                  {mood}
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Affinity</span>
                  <span className="text-zinc-200 font-medium">{affinity} / 100</span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden">
                  <motion.div
                    animate={{ width: `${affinity}%` }}
                    className={`h-full rounded-full bg-gradient-to-r ${theme.barGradient}`}
                  />
                </div>
              </div>
            </div>

            {recalledNow.length > 0 && (
              <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                  <Sparkles className="w-3 h-3" />
                  <span>Recalled This Turn</span>
                </div>
                {recalledNow.map((fact, i) => (
                  <p key={i} className="text-xs text-emerald-200/90">
                    • {fact}
                  </p>
                ))}
              </div>
            )}

            <div className="flex-1 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                <div className="flex items-center gap-1.5">
                  <Brain className={`w-3.5 h-3.5 ${theme.accentText}`} />
                  <span>
                    {memoryScope === 'thread' ? 'Thread Memories' : `All ${theme.name} Memories`}
                  </span>
                </div>
                <span className="text-[10px] text-zinc-500">Hover to delete</span>
              </div>

              {memories.length === 0 ? (
                <p className="text-xs text-zinc-500 leading-relaxed">
                  {memoryScope === 'thread'
                    ? 'Scoped to this thread only. Switch to Global Persona to recall across all chats.'
                    : `No global facts stored for ${theme.name} yet.`}
                </p>
              ) : (
                memories.map((mem) => (
                  <div
                    key={mem.id}
                    className="group flex items-start justify-between gap-2 p-2.5 rounded-xl bg-zinc-950/80 border border-white/5 text-xs text-zinc-300"
                  >
                    <span className="leading-relaxed">{mem.fact_text}</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteMemory(mem.id)}
                      title="Delete memory fact"
                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-zinc-500 hover:text-rose-400 transition-opacity cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
}