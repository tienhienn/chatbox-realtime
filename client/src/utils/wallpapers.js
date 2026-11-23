export const WALLPAPER_PRESETS = [
  {
    id: 'default',
    name: 'Mặc định',
    themeType: 'default',
    previewStyle: {
      background: 'linear-gradient(135deg, rgba(148,163,184,0.12), rgba(148,163,184,0.04))',
    },
    lightStyle: {},
    darkStyle: {},
  },
  {
    id: 'ocean',
    name: 'Đại dương',
    themeType: 'soft-blue',
    previewStyle: {
      background: 'linear-gradient(135deg, #bae6fd 0%, #7dd3fc 50%, #93c5fd 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #ecfeff 0%, #e0f2fe 52%, #dbeafe 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #082f49 0%, #0c4a6e 52%, #172554 100%)',
    },
  },
  {
    id: 'aurora',
    name: 'Cực quang',
    themeType: 'gradient',
    previewStyle: {
      background: 'linear-gradient(135deg, #99f6e4 0%, #c4b5fd 55%, #a5f3fc 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #f0fdfa 0%, #eef2ff 52%, #f5f3ff 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #042f2e 0%, #1e1b4b 55%, #2e1065 100%)',
    },
  },
  {
    id: 'sunset',
    name: 'Hoàng hôn',
    themeType: 'gradient',
    previewStyle: {
      background: 'linear-gradient(135deg, #fed7aa 0%, #fda4af 55%, #fde68a 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #fff7ed 0%, #fff1f2 55%, #fefce8 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #431407 0%, #4c0519 55%, #27152e 100%)',
    },
  },
  {
    id: 'lavender',
    name: 'Oải hương',
    themeType: 'light',
    previewStyle: {
      background: 'linear-gradient(135deg, #ddd6fe 0%, #e9d5ff 55%, #fbcfe8 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #f5f3ff 0%, #faf5ff 55%, #fdf2f8 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #2e1065 0%, #3b0764 55%, #3b1237 100%)',
    },
  },
  {
    id: 'forest',
    name: 'Rừng thông',
    themeType: 'gradient',
    previewStyle: {
      background: 'linear-gradient(135deg, #bbf7d0 0%, #99f6e4 55%, #a7f3d0 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 55%, #f0fdfa 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #052e16 0%, #064e3b 55%, #042f2e 100%)',
    },
  },
  {
    id: 'midnight',
    name: 'Đêm sâu',
    themeType: 'dark',
    previewStyle: {
      background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 60%, #1e1b4b 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 58%, #1e293b 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #020617 0%, #0f172a 58%, #1e1b4b 100%)',
    },
  },
  {
    id: 'dots',
    name: 'Họa tiết nhẹ',
    themeType: 'textured',
    previewStyle: {
      backgroundColor: '#f1f5f9',
      backgroundImage: 'radial-gradient(rgba(71,85,105,0.24) 1.2px, transparent 1.2px)',
      backgroundSize: '12px 12px',
    },
    lightStyle: {
      backgroundColor: '#f8fafc',
      backgroundImage: 'radial-gradient(rgba(71,85,105,0.16) 1.2px, transparent 1.2px)',
      backgroundSize: '18px 18px',
    },
    darkStyle: {
      backgroundColor: '#0b1120',
      backgroundImage: 'radial-gradient(rgba(148,163,184,0.18) 1.2px, transparent 1.2px)',
      backgroundSize: '18px 18px',
    },
  },
];

const PALETTE_CONFIG = {
  default: {
    light: {
      headerClass: 'cw-surface',
      composerClass: 'cw-surface',
      ownBubbleClass: 'cw-bubble-own',
      ownBubbleStyle: undefined,
      otherBubbleClass: 'cw-bubble-other',
      ownMetaClass: 'text-blue-100',
      otherMetaClass: 'cw-text-secondary',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-white/80 text-white',
      replyOtherClass: 'cw-soft-blue-subtle hover:cw-soft-blue border-blue-500 cw-text-main',
      reactionActiveClass: 'cw-soft-blue border-blue-500 cw-text-primary font-semibold',
      reactionDefaultClass: 'cw-surface cw-border cw-text-main hover:bg-blue-500/10',
      metaPillClass: 'cw-text-secondary',
      datePillClass: 'cw-surface cw-text-secondary border cw-border',
      emptyCardClass: '',
    },
    dark: {
      headerClass: 'cw-surface',
      composerClass: 'cw-surface',
      ownBubbleClass: 'cw-bubble-own',
      ownBubbleStyle: undefined,
      otherBubbleClass: 'cw-bubble-other',
      ownMetaClass: 'text-blue-100',
      otherMetaClass: 'cw-text-secondary',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-white/80 text-white',
      replyOtherClass: 'cw-soft-blue-subtle hover:cw-soft-blue border-blue-500 cw-text-main',
      reactionActiveClass: 'cw-soft-blue border-blue-500 cw-text-primary font-semibold',
      reactionDefaultClass: 'cw-surface cw-border cw-text-main hover:bg-blue-500/10',
      metaPillClass: 'cw-text-secondary',
      datePillClass: 'cw-surface cw-text-secondary border cw-border',
      emptyCardClass: '',
    },
  },
  ocean: {
    light: {
      headerClass: 'bg-cyan-50/88 backdrop-blur-md border-cyan-200/70',
      composerClass: 'bg-cyan-50/90 backdrop-blur-md border-cyan-200/70',
      ownBubbleClass: 'text-white shadow-sm',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)' },
      otherBubbleClass: 'bg-cyan-50/95 text-slate-900 border border-cyan-200/85 shadow-sm',
      ownMetaClass: 'text-cyan-100',
      otherMetaClass: 'text-cyan-800/75',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-cyan-100 text-white',
      replyOtherClass: 'bg-cyan-100/80 hover:bg-cyan-100 border-cyan-600 text-slate-900',
      reactionActiveClass: 'bg-cyan-100 border-cyan-500 text-cyan-900 font-semibold',
      reactionDefaultClass: 'bg-white/90 border-cyan-200 text-slate-800 hover:bg-cyan-50',
      metaPillClass: 'bg-white/85 text-cyan-900 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      datePillClass: 'bg-white/88 text-cyan-900 border border-cyan-200/80 backdrop-blur-xs',
      emptyCardClass: 'bg-white/80 backdrop-blur-md p-6 rounded-3xl border border-cyan-200/70',
    },
    dark: {
      headerClass: 'bg-slate-900/88 backdrop-blur-md border-sky-900/60',
      composerClass: 'bg-slate-900/90 backdrop-blur-md border-sky-900/60',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #0284c7 0%, #2563eb 100%)' },
      otherBubbleClass: 'bg-sky-950/92 text-sky-50 border border-sky-800/75 shadow-sm',
      ownMetaClass: 'text-sky-100',
      otherMetaClass: 'text-sky-300/85',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-sky-200 text-white',
      replyOtherClass: 'bg-sky-900/60 hover:bg-sky-900/80 border-sky-400 text-sky-50',
      reactionActiveClass: 'bg-sky-900/80 border-sky-400 text-sky-100 font-semibold',
      reactionDefaultClass: 'bg-slate-900/90 border-sky-800/80 text-sky-100 hover:bg-sky-900/50',
      metaPillClass: 'bg-slate-900/80 text-sky-200 px-2.5 py-0.5 rounded-full backdrop-blur-xs',
      datePillClass: 'bg-slate-900/85 text-sky-200 border border-sky-800/70 backdrop-blur-xs',
      emptyCardClass: 'bg-slate-900/80 backdrop-blur-md p-6 rounded-3xl border border-sky-800/60',
    },
  },
  aurora: {
    light: {
      headerClass: 'bg-teal-50/86 backdrop-blur-md border-teal-200/60',
      composerClass: 'bg-teal-50/88 backdrop-blur-md border-teal-200/60',
      ownBubbleClass: 'text-white shadow-sm',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #0d9488 0%, #6366f1 100%)' },
      otherBubbleClass: 'bg-white/94 text-slate-900 border border-teal-200/80 shadow-sm',
      ownMetaClass: 'text-teal-100',
      otherMetaClass: 'text-slate-600',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-teal-100 text-white',
      replyOtherClass: 'bg-teal-50/90 hover:bg-teal-100 border-teal-600 text-slate-900',
      reactionActiveClass: 'bg-teal-100 border-teal-500 text-teal-900 font-semibold',
      reactionDefaultClass: 'bg-white/90 border-teal-200 text-slate-800 hover:bg-teal-50',
      metaPillClass: 'bg-white/85 text-teal-900 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      datePillClass: 'bg-white/88 text-teal-900 border border-teal-200/80 backdrop-blur-xs',
      emptyCardClass: 'bg-white/80 backdrop-blur-md p-6 rounded-3xl border border-teal-200/70',
    },
    dark: {
      headerClass: 'bg-slate-900/88 backdrop-blur-md border-teal-900/50',
      composerClass: 'bg-slate-900/90 backdrop-blur-md border-teal-900/50',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #0f766e 0%, #4f46e5 100%)' },
      otherBubbleClass: 'bg-slate-900/92 text-teal-50 border border-teal-800/65 shadow-sm',
      ownMetaClass: 'text-teal-100',
      otherMetaClass: 'text-teal-300/85',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-teal-200 text-white',
      replyOtherClass: 'bg-teal-950/70 hover:bg-teal-950 border-teal-400 text-teal-50',
      reactionActiveClass: 'bg-teal-900/75 border-teal-400 text-teal-100 font-semibold',
      reactionDefaultClass: 'bg-slate-900/90 border-teal-800/70 text-teal-100 hover:bg-teal-950',
      metaPillClass: 'bg-slate-900/80 text-teal-200 px-2.5 py-0.5 rounded-full backdrop-blur-xs',
      datePillClass: 'bg-slate-900/85 text-teal-200 border border-teal-800/60 backdrop-blur-xs',
      emptyCardClass: 'bg-slate-900/80 backdrop-blur-md p-6 rounded-3xl border border-teal-800/60',
    },
  },
  sunset: {
    light: {
      headerClass: 'bg-orange-50/88 backdrop-blur-md border-orange-200/70',
      composerClass: 'bg-orange-50/90 backdrop-blur-md border-orange-200/70',
      ownBubbleClass: 'text-white shadow-sm',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #ea580c 0%, #e11d48 100%)' },
      otherBubbleClass: 'bg-orange-50/96 text-stone-900 border border-orange-200/85 shadow-sm',
      ownMetaClass: 'text-orange-100',
      otherMetaClass: 'text-rose-900/70',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-orange-100 text-white',
      replyOtherClass: 'bg-orange-100/80 hover:bg-orange-100 border-orange-500 text-stone-900',
      reactionActiveClass: 'bg-orange-100 border-orange-500 text-orange-950 font-semibold',
      reactionDefaultClass: 'bg-white/92 border-orange-200 text-stone-800 hover:bg-orange-50',
      metaPillClass: 'bg-white/88 text-rose-900 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      datePillClass: 'bg-white/90 text-rose-900 border border-orange-200/80 backdrop-blur-xs',
      emptyCardClass: 'bg-white/82 backdrop-blur-md p-6 rounded-3xl border border-orange-200/70',
    },
    dark: {
      headerClass: 'bg-stone-950/88 backdrop-blur-md border-rose-900/50',
      composerClass: 'bg-stone-950/90 backdrop-blur-md border-rose-900/50',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #c2410c 0%, #be123c 100%)' },
      otherBubbleClass: 'bg-stone-900/94 text-orange-50 border border-rose-900/65 shadow-sm',
      ownMetaClass: 'text-orange-100',
      otherMetaClass: 'text-orange-200/80',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-orange-200 text-white',
      replyOtherClass: 'bg-rose-950/70 hover:bg-rose-950 border-orange-400 text-orange-50',
      reactionActiveClass: 'bg-rose-900/70 border-orange-400 text-orange-100 font-semibold',
      reactionDefaultClass: 'bg-stone-900/90 border-rose-900/70 text-orange-100 hover:bg-rose-950',
      metaPillClass: 'bg-stone-950/82 text-orange-200 px-2.5 py-0.5 rounded-full backdrop-blur-xs',
      datePillClass: 'bg-stone-950/86 text-orange-200 border border-rose-900/60 backdrop-blur-xs',
      emptyCardClass: 'bg-stone-950/82 backdrop-blur-md p-6 rounded-3xl border border-rose-900/60',
    },
  },
  lavender: {
    light: {
      headerClass: 'bg-purple-50/88 backdrop-blur-md border-purple-200/70',
      composerClass: 'bg-purple-50/90 backdrop-blur-md border-purple-200/70',
      ownBubbleClass: 'text-white shadow-sm',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #7c3aed 0%, #9333ea 100%)' },
      otherBubbleClass: 'bg-purple-50/95 text-slate-900 border border-purple-200/85 shadow-sm',
      ownMetaClass: 'text-purple-100',
      otherMetaClass: 'text-purple-900/70',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-purple-100 text-white',
      replyOtherClass: 'bg-purple-100/80 hover:bg-purple-100 border-purple-600 text-slate-900',
      reactionActiveClass: 'bg-purple-100 border-purple-500 text-purple-950 font-semibold',
      reactionDefaultClass: 'bg-white/92 border-purple-200 text-slate-800 hover:bg-purple-50',
      metaPillClass: 'bg-white/88 text-purple-900 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      datePillClass: 'bg-white/90 text-purple-900 border border-purple-200/80 backdrop-blur-xs',
      emptyCardClass: 'bg-white/82 backdrop-blur-md p-6 rounded-3xl border border-purple-200/70',
    },
    dark: {
      headerClass: 'bg-slate-950/88 backdrop-blur-md border-purple-900/50',
      composerClass: 'bg-slate-950/90 backdrop-blur-md border-purple-900/50',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #6d28d9 0%, #7e22ce 100%)' },
      otherBubbleClass: 'bg-indigo-950/92 text-purple-50 border border-purple-800/70 shadow-sm',
      ownMetaClass: 'text-purple-100',
      otherMetaClass: 'text-purple-300/85',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-purple-200 text-white',
      replyOtherClass: 'bg-purple-950/70 hover:bg-purple-950 border-purple-400 text-purple-50',
      reactionActiveClass: 'bg-purple-900/75 border-purple-400 text-purple-100 font-semibold',
      reactionDefaultClass: 'bg-slate-950/90 border-purple-800/70 text-purple-100 hover:bg-purple-950',
      metaPillClass: 'bg-slate-950/82 text-purple-200 px-2.5 py-0.5 rounded-full backdrop-blur-xs',
      datePillClass: 'bg-slate-950/86 text-purple-200 border border-purple-800/60 backdrop-blur-xs',
      emptyCardClass: 'bg-slate-950/82 backdrop-blur-md p-6 rounded-3xl border border-purple-800/60',
    },
  },
  forest: {
    light: {
      headerClass: 'bg-emerald-50/88 backdrop-blur-md border-emerald-200/70',
      composerClass: 'bg-emerald-50/90 backdrop-blur-md border-emerald-200/70',
      ownBubbleClass: 'text-white shadow-sm',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #059669 0%, #0f766e 100%)' },
      otherBubbleClass: 'bg-emerald-50/96 text-slate-900 border border-emerald-200/85 shadow-sm',
      ownMetaClass: 'text-emerald-100',
      otherMetaClass: 'text-emerald-900/75',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-emerald-100 text-white',
      replyOtherClass: 'bg-emerald-100/80 hover:bg-emerald-100 border-emerald-600 text-slate-900',
      reactionActiveClass: 'bg-emerald-100 border-emerald-500 text-emerald-950 font-semibold',
      reactionDefaultClass: 'bg-white/92 border-emerald-200 text-slate-800 hover:bg-emerald-50',
      metaPillClass: 'bg-white/88 text-emerald-900 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      datePillClass: 'bg-white/90 text-emerald-900 border border-emerald-200/80 backdrop-blur-xs',
      emptyCardClass: 'bg-white/82 backdrop-blur-md p-6 rounded-3xl border border-emerald-200/70',
    },
    dark: {
      headerClass: 'bg-slate-950/88 backdrop-blur-md border-emerald-900/50',
      composerClass: 'bg-slate-950/90 backdrop-blur-md border-emerald-900/50',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #047857 0%, #0f766e 100%)' },
      otherBubbleClass: 'bg-emerald-950/92 text-emerald-50 border border-emerald-800/70 shadow-sm',
      ownMetaClass: 'text-emerald-100',
      otherMetaClass: 'text-emerald-300/85',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-emerald-200 text-white',
      replyOtherClass: 'bg-emerald-900/60 hover:bg-emerald-900/80 border-emerald-400 text-emerald-50',
      reactionActiveClass: 'bg-emerald-900/75 border-emerald-400 text-emerald-100 font-semibold',
      reactionDefaultClass: 'bg-slate-950/90 border-emerald-800/70 text-emerald-100 hover:bg-emerald-950',
      metaPillClass: 'bg-slate-950/82 text-emerald-200 px-2.5 py-0.5 rounded-full backdrop-blur-xs',
      datePillClass: 'bg-slate-950/86 text-emerald-200 border border-emerald-800/60 backdrop-blur-xs',
      emptyCardClass: 'bg-slate-950/82 backdrop-blur-md p-6 rounded-3xl border border-emerald-800/60',
    },
  },
  midnight: {
    light: {
      headerClass: 'bg-slate-900/92 backdrop-blur-md text-slate-100 border-slate-800',
      composerClass: 'bg-slate-900/94 backdrop-blur-md text-slate-100 border-slate-800',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #3b82f6 0%, #4f46e5 100%)' },
      otherBubbleClass: 'bg-slate-800/95 text-slate-100 border border-slate-700/85 shadow-sm',
      ownMetaClass: 'text-indigo-100',
      otherMetaClass: 'text-slate-300',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-indigo-200 text-white',
      replyOtherClass: 'bg-slate-700/75 hover:bg-slate-700 border-indigo-400 text-slate-100',
      reactionActiveClass: 'bg-indigo-900/80 border-indigo-400 text-indigo-100 font-semibold',
      reactionDefaultClass: 'bg-slate-800/95 border-slate-700 text-slate-100 hover:bg-slate-700',
      metaPillClass: 'bg-slate-800/90 text-slate-200 px-2.5 py-0.5 rounded-full border border-slate-700/70',
      datePillClass: 'bg-slate-800/90 text-slate-200 border border-slate-700/80',
      emptyCardClass: 'bg-slate-900/85 backdrop-blur-md p-6 rounded-3xl border border-slate-700/70 text-slate-100',
    },
    dark: {
      headerClass: 'bg-slate-950/92 backdrop-blur-md text-slate-100 border-slate-800',
      composerClass: 'bg-slate-950/94 backdrop-blur-md text-slate-100 border-slate-800',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #3b82f6 0%, #4f46e5 100%)' },
      otherBubbleClass: 'bg-slate-800/95 text-slate-100 border border-slate-700/85 shadow-sm',
      ownMetaClass: 'text-indigo-100',
      otherMetaClass: 'text-slate-300',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-indigo-200 text-white',
      replyOtherClass: 'bg-slate-700/75 hover:bg-slate-700 border-indigo-400 text-slate-100',
      reactionActiveClass: 'bg-indigo-900/80 border-indigo-400 text-indigo-100 font-semibold',
      reactionDefaultClass: 'bg-slate-800/95 border-slate-700 text-slate-100 hover:bg-slate-700',
      metaPillClass: 'bg-slate-800/90 text-slate-200 px-2.5 py-0.5 rounded-full border border-slate-700/70',
      datePillClass: 'bg-slate-800/90 text-slate-200 border border-slate-700/80',
      emptyCardClass: 'bg-slate-900/85 backdrop-blur-md p-6 rounded-3xl border border-slate-700/70 text-slate-100',
    },
  },
  dots: {
    light: {
      headerClass: 'bg-white/88 backdrop-blur-md border-slate-200/80',
      composerClass: 'bg-white/90 backdrop-blur-md border-slate-200/80',
      ownBubbleClass: 'text-white shadow-sm',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #334155 0%, #2563eb 100%)' },
      otherBubbleClass: 'bg-white/96 text-slate-900 border border-slate-200/90 shadow-sm',
      ownMetaClass: 'text-slate-200',
      otherMetaClass: 'text-slate-500',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-slate-200 text-white',
      replyOtherClass: 'bg-slate-100/90 hover:bg-slate-200/80 border-slate-500 text-slate-900',
      reactionActiveClass: 'bg-slate-200 border-slate-500 text-slate-900 font-semibold',
      reactionDefaultClass: 'bg-white/95 border-slate-200 text-slate-800 hover:bg-slate-100',
      metaPillClass: 'bg-white/90 text-slate-700 px-2.5 py-0.5 rounded-full border border-slate-200/80 shadow-2xs',
      datePillClass: 'bg-white/92 text-slate-700 border border-slate-200/90',
      emptyCardClass: 'bg-white/86 backdrop-blur-md p-6 rounded-3xl border border-slate-200/80',
    },
    dark: {
      headerClass: 'bg-slate-900/88 backdrop-blur-md border-slate-800',
      composerClass: 'bg-slate-900/90 backdrop-blur-md border-slate-800',
      ownBubbleClass: 'text-white shadow-md',
      ownBubbleStyle: { background: 'linear-gradient(135deg, #334155 0%, #2563eb 100%)' },
      otherBubbleClass: 'bg-slate-800/95 text-slate-100 border border-slate-700/85 shadow-sm',
      ownMetaClass: 'text-slate-200',
      otherMetaClass: 'text-slate-400',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-slate-200 text-white',
      replyOtherClass: 'bg-slate-700/75 hover:bg-slate-700 border-slate-400 text-slate-100',
      reactionActiveClass: 'bg-slate-700 border-slate-400 text-slate-100 font-semibold',
      reactionDefaultClass: 'bg-slate-800/95 border-slate-700 text-slate-100 hover:bg-slate-700',
      metaPillClass: 'bg-slate-900/85 text-slate-300 px-2.5 py-0.5 rounded-full border border-slate-700/70',
      datePillClass: 'bg-slate-900/88 text-slate-300 border border-slate-700/80',
      emptyCardClass: 'bg-slate-900/82 backdrop-blur-md p-6 rounded-3xl border border-slate-700/70',
    },
  },
  image: {
    light: {
      headerClass: 'bg-white/86 backdrop-blur-md border-white/60',
      composerClass: 'bg-white/88 backdrop-blur-md border-white/60',
      ownBubbleClass: 'cw-bubble-own shadow-md',
      ownBubbleStyle: undefined,
      otherBubbleClass: 'bg-white/94 text-slate-900 border border-white/80 backdrop-blur-xs shadow-md',
      ownMetaClass: 'text-blue-100',
      otherMetaClass: 'text-slate-600',
      replyOwnClass: 'bg-black/15 hover:bg-black/25 border-white/80 text-white',
      replyOtherClass: 'bg-slate-100/90 hover:bg-slate-200/80 border-blue-500 text-slate-900',
      reactionActiveClass: 'cw-soft-blue border-blue-500 cw-text-primary font-semibold',
      reactionDefaultClass: 'bg-white/92 border-slate-200 text-slate-800 hover:bg-white',
      metaPillClass: 'bg-white/85 text-slate-800 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      datePillClass: 'bg-white/88 text-slate-800 border border-white/70 backdrop-blur-xs',
      emptyCardClass: 'bg-white/84 backdrop-blur-md p-6 rounded-3xl border border-white/70',
    },
    dark: {
      headerClass: 'bg-slate-900/86 backdrop-blur-md border-slate-800/80',
      composerClass: 'bg-slate-900/88 backdrop-blur-md border-slate-800/80',
      ownBubbleClass: 'cw-bubble-own shadow-md',
      ownBubbleStyle: undefined,
      otherBubbleClass: 'bg-slate-900/92 text-slate-100 border border-slate-700/80 backdrop-blur-xs shadow-md',
      ownMetaClass: 'text-blue-100',
      otherMetaClass: 'text-slate-300',
      replyOwnClass: 'bg-black/20 hover:bg-black/30 border-white/80 text-white',
      replyOtherClass: 'bg-slate-800/80 hover:bg-slate-800 border-blue-400 text-slate-100',
      reactionActiveClass: 'cw-soft-blue border-blue-400 cw-text-primary font-semibold',
      reactionDefaultClass: 'bg-slate-900/90 border-slate-700 text-slate-100 hover:bg-slate-800',
      metaPillClass: 'bg-slate-900/82 text-slate-100 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      datePillClass: 'bg-slate-900/86 text-slate-100 border border-slate-700/70 backdrop-blur-xs',
      emptyCardClass: 'bg-slate-900/82 backdrop-blur-md p-6 rounded-3xl border border-slate-700/70',
    },
  },
};

export function resolveWallpaperConfig(user, conversationId) {
  const convMap = user?.chatSettings?.conversationWallpapers || {};
  const convWp = conversationId ? convMap[conversationId] : null;
  if (convWp && convWp.value) return convWp;

  const defaultWp = user?.chatSettings?.defaultWallpaper;
  if (defaultWp && defaultWp.value) return defaultWp;

  return { type: 'preset', value: 'default' };
}

export function getWallpaperContainerStyle(wallpaperConfig, isDarkMode = false) {
  if (!wallpaperConfig || (wallpaperConfig.type === 'preset' && wallpaperConfig.value === 'default')) {
    return {};
  }

  if (wallpaperConfig.type === 'image' && wallpaperConfig.value) {
    const overlay = isDarkMode
      ? 'linear-gradient(rgba(2, 6, 23, 0.58), rgba(2, 6, 23, 0.58))'
      : 'linear-gradient(rgba(248, 250, 252, 0.42), rgba(248, 250, 252, 0.42))';
    return {
      backgroundImage: `${overlay}, url("${wallpaperConfig.value}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    };
  }

  const preset = WALLPAPER_PRESETS.find((p) => p.id === wallpaperConfig.value);
  if (!preset) return {};
  return isDarkMode ? preset.darkStyle : preset.lightStyle;
}

/**
 * Trả về bộ palette đồng bộ hoàn chỉnh cho từng hình nền (header, bubbles, timestamps, reply, reaction, composer).
 */
export function getWallpaperThemeTokens(wallpaperConfig, isDarkMode = false) {
  const containerStyle = getWallpaperContainerStyle(wallpaperConfig, isDarkMode);
  const isDefault =
    !wallpaperConfig || (wallpaperConfig.type === 'preset' && wallpaperConfig.value === 'default');

  const key = isDefault
    ? 'default'
    : wallpaperConfig.type === 'image'
      ? 'image'
      : PALETTE_CONFIG[wallpaperConfig.value]
        ? wallpaperConfig.value
        : 'default';

  const palette = PALETTE_CONFIG[key][isDarkMode ? 'dark' : 'light'];
  const preset = key !== 'image' ? WALLPAPER_PRESETS.find((p) => p.id === key) : null;

  return {
    isDefault: key === 'default',
    themeType: key === 'image' ? 'image' : preset?.themeType || 'default',
    containerStyle,
    ...palette,
  };
}
