export const WALLPAPER_PRESETS = [
  {
    id: 'default',
    name: 'Mặc định',
    previewStyle: {
      background: 'linear-gradient(135deg, rgba(148,163,184,0.12), rgba(148,163,184,0.04))',
    },
    lightStyle: {},
    darkStyle: {},
  },
  {
    id: 'ocean',
    name: 'Đại dương',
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
    previewStyle: {
      background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 60%, #1e1b4b 100%)',
    },
    lightStyle: {
      background: 'linear-gradient(135deg, #e2e8f0 0%, #cbd5e1 60%, #c7d2fe 100%)',
    },
    darkStyle: {
      background: 'linear-gradient(135deg, #020617 0%, #0f172a 60%, #1e1b4b 100%)',
    },
  },
  {
    id: 'dots',
    name: 'Họa tiết nhẹ',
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
      : 'linear-gradient(rgba(248, 250, 252, 0.45), rgba(248, 250, 252, 0.45))';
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
