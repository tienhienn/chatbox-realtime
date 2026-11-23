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
      background: 'linear-gradient(135deg, #dbeafe 0%, #bfdbfe 50%, #c7d2fe 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 55%, #e0e7ff 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #0f172a 0%, #172554 55%, #1e1b4b 100%)',
    },
  },
  {
    id: 'aurora',
    name: 'Cực quang',
    themeType: 'gradient',
    previewStyle: {
      background: 'linear-gradient(135deg, #ccfbf1 0%, #dbeafe 50%, #e9d5ff 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #f0fdfa 0%, #eff6ff 55%, #faf5ff 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #042f2e 0%, #0f172a 55%, #2e1065 100%)',
    },
  },
  {
    id: 'sunset',
    name: 'Hoàng hôn',
    themeType: 'gradient',
    previewStyle: {
      background: 'linear-gradient(135deg, #ffedd5 0%, #fecdd3 55%, #fde68a 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #fff7ed 0%, #fff1f2 55%, #fefce8 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #2b140d 0%, #2f1019 55%, #1f172a 100%)',
    },
  },
  {
    id: 'lavender',
    name: 'Oải hương',
    themeType: 'light',
    previewStyle: {
      background: 'linear-gradient(135deg, #ede9fe 0%, #e0e7ff 55%, #fce7f3 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #f5f3ff 0%, #eef2ff 55%, #fdf2f8 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #1e1b4b 0%, #2e1065 55%, #1f122b 100%)',
    },
  },
  {
    id: 'forest',
    name: 'Rừng thông',
    themeType: 'gradient',
    previewStyle: {
      background: 'linear-gradient(135deg, #dcfce7 0%, #d1fae5 55%, #e0f2fe 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 55%, #f0f9ff 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #052e16 0%, #064e3b 55%, #0c1f2e 100%)',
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
      background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 60%, #1e1b4b 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #020617 0%, #0f172a 60%, #1e1b4b 100%)',
    },
  },
  {
    id: 'dots',
    name: 'Họa tiết nhẹ',
    themeType: 'textured',
    previewStyle: {
      backgroundColor: '#eff6ff',
      backgroundImage: 'radial-gradient(rgba(37,99,235,0.22) 1.2px, transparent 1.2px)',
      backgroundSize: '12px 12px',
    },
    lightStyle: {
      backgroundColor: '#f8fafc',
      backgroundImage: 'radial-gradient(rgba(37,99,235,0.14) 1.2px, transparent 1.2px)',
      backgroundSize: '18px 18px',
    },
    darkStyle: {
      backgroundColor: '#0b1120',
      backgroundImage: 'radial-gradient(rgba(96,165,250,0.16) 1.2px, transparent 1.2px)',
      backgroundSize: '18px 18px',
    },
  },
];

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
 * Trả về bộ token theme đồng bộ cho toàn bộ khung chat (header, bubbles, composer, chip)
 * tương ứng với từng loại hình nền (light / soft-blue / gradient / dark / textured / custom image).
 */
export function getWallpaperThemeTokens(wallpaperConfig, isDarkMode = false) {
  const containerStyle = getWallpaperContainerStyle(wallpaperConfig, isDarkMode);
  const isDefault =
    !wallpaperConfig || (wallpaperConfig.type === 'preset' && wallpaperConfig.value === 'default');

  if (isDefault) {
    return {
      isDefault: true,
      isDarkSurface: isDarkMode,
      themeType: 'default',
      containerStyle: {},
      headerClass: 'cw-surface',
      composerClass: 'cw-surface',
      ownBubbleClass: 'cw-bubble-own',
      otherBubbleClass: 'cw-bubble-other',
      metaPillClass: 'cw-text-secondary',
      emptyCardClass: '',
    };
  }

  const isImage = wallpaperConfig.type === 'image';
  const preset = !isImage ? WALLPAPER_PRESETS.find((p) => p.id === wallpaperConfig.value) : null;
  const themeType = isImage ? 'image' : preset?.themeType || 'light';
  const isDarkSurface = isDarkMode || themeType === 'dark';

  if (isImage) {
    return {
      isDefault: false,
      isDarkSurface,
      themeType: 'image',
      containerStyle,
      headerClass: isDarkMode
        ? 'bg-slate-900/85 backdrop-blur-md text-slate-100'
        : 'bg-white/85 backdrop-blur-md text-slate-900',
      composerClass: isDarkMode
        ? 'bg-slate-900/88 backdrop-blur-md'
        : 'bg-white/88 backdrop-blur-md',
      ownBubbleClass: 'cw-bubble-own shadow-md',
      otherBubbleClass: isDarkMode
        ? 'bg-slate-800/92 text-slate-100 border border-slate-700/80 backdrop-blur-xs shadow-md'
        : 'bg-white/92 text-slate-900 border border-white/70 backdrop-blur-xs shadow-md',
      metaPillClass: isDarkMode
        ? 'bg-slate-900/75 text-slate-200 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs'
        : 'bg-white/82 text-slate-700 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
      emptyCardClass: isDarkMode
        ? 'bg-slate-900/75 backdrop-blur-md p-6 rounded-3xl border border-slate-700/60'
        : 'bg-white/80 backdrop-blur-md p-6 rounded-3xl border border-white/70',
    };
  }

  if (themeType === 'dark') {
    return {
      isDefault: false,
      isDarkSurface: true,
      themeType: 'dark',
      containerStyle,
      headerClass: 'bg-slate-900/90 backdrop-blur-md text-slate-100 border-slate-800/80',
      composerClass: 'bg-slate-900/92 backdrop-blur-md border-slate-800/80',
      ownBubbleClass: 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md',
      otherBubbleClass:
        'bg-slate-800/95 text-slate-100 border border-slate-700/80 shadow-sm',
      metaPillClass:
        'bg-slate-800/85 text-slate-200 px-2.5 py-0.5 rounded-full border border-slate-700/60',
      emptyCardClass:
        'bg-slate-900/80 backdrop-blur-md p-6 rounded-3xl border border-slate-700/60 text-slate-100',
    };
  }

  // soft-blue, gradient, light, textured
  return {
    isDefault: false,
    isDarkSurface: isDarkMode,
    themeType,
    containerStyle,
    headerClass: isDarkMode
      ? 'bg-slate-900/85 backdrop-blur-md'
      : 'bg-white/82 backdrop-blur-md',
    composerClass: isDarkMode
      ? 'bg-slate-900/88 backdrop-blur-md'
      : 'bg-white/85 backdrop-blur-md',
    ownBubbleClass: 'cw-bubble-own shadow-sm',
    otherBubbleClass: isDarkMode
      ? 'bg-slate-800/92 text-slate-100 border border-slate-700/80 backdrop-blur-xs shadow-sm'
      : 'bg-white/94 text-slate-900 border border-slate-200/80 backdrop-blur-xs shadow-sm',
    metaPillClass: isDarkMode
      ? 'bg-slate-900/70 text-slate-200 px-2.5 py-0.5 rounded-full backdrop-blur-xs'
      : 'bg-white/80 text-slate-700 px-2.5 py-0.5 rounded-full backdrop-blur-xs shadow-2xs',
    emptyCardClass: isDarkMode
      ? 'bg-slate-900/70 backdrop-blur-md p-6 rounded-3xl border border-slate-700/60'
      : 'bg-white/75 backdrop-blur-md p-6 rounded-3xl border border-white/80',
  };
}
