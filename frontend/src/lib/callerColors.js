const CALLER_PALETTE = [
  { bg: '#dbeafe', border: '#2563eb', text: '#1e3a8a', soft: '#3b82f6' },
  { bg: '#dcfce7', border: '#16a34a', text: '#14532d', soft: '#22c55e' },
  { bg: '#ffedd5', border: '#ea580c', text: '#9a3412', soft: '#f97316' },
  { bg: '#fce7f3', border: '#db2777', text: '#9d174d', soft: '#ec4899' },
  { bg: '#ede9fe', border: '#7c3aed', text: '#5b21b6', soft: '#8b5cf6' },
  { bg: '#ccfbf1', border: '#0d9488', text: '#115e59', soft: '#14b8a6' },
  { bg: '#fee2e2', border: '#dc2626', text: '#991b1b', soft: '#ef4444' },
  { bg: '#e0e7ff', border: '#4f46e5', text: '#3730a3', soft: '#6366f1' },
  { bg: '#fef3c7', border: '#d97706', text: '#92400e', soft: '#f59e0b' },
  { bg: '#e2e8f0', border: '#475569', text: '#1e293b', soft: '#64748b' },
];

/**
 * One solid color per team member. Hues are spaced so green, blue, yellow,
 * and the rest stay easy to tell apart, including on the interview board.
 */
const MEMBER_PALETTE = [
  { bg: '#dcfce7', border: '#15803d', text: '#14532d', soft: '#16a34a' },
  { bg: '#dbeafe', border: '#1d4ed8', text: '#1e3a8a', soft: '#2563eb' },
  { bg: '#fef9c3', border: '#a16207', text: '#854d0e', soft: '#ca8a04' },
  { bg: '#fee2e2', border: '#b91c1c', text: '#991b1b', soft: '#dc2626' },
  { bg: '#f3e8ff', border: '#7e22ce', text: '#6b21a8', soft: '#9333ea' },
  { bg: '#ffedd5', border: '#c2410c', text: '#9a3412', soft: '#ea580c' },
  { bg: '#ccfbf1', border: '#0f766e', text: '#115e59', soft: '#0d9488' },
  { bg: '#fce7f3', border: '#be185d', text: '#9d174d', soft: '#db2777' },
  { bg: '#e7e5e4', border: '#57534e', text: '#44403c', soft: '#78716c' },
  { bg: '#ecfccb', border: '#4d7c0f', text: '#3f6212', soft: '#65a30d' },
  { bg: '#cffafe', border: '#0e7490', text: '#155e75', soft: '#0891b2' },
  { bg: '#fae8ff', border: '#a21caf', text: '#86198f', soft: '#c026d3' },
];

function colorFromHue(hue) {
  return {
    bg: `hsl(${hue} 80% 94%)`,
    border: `hsl(${hue} 72% 36%)`,
    text: `hsl(${hue} 70% 22%)`,
    soft: `hsl(${hue} 68% 42%)`,
  };
}

function memberColorAt(index, total) {
  if (total <= MEMBER_PALETTE.length) {
    return MEMBER_PALETTE[index];
  }
  const hue = Math.round((index * 360) / total) % 360;
  return colorFromHue(hue);
}

function hashId(value) {
  const text = String(value || 'unknown');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash << 5) - hash + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function getCallerColor(callerId) {
  const index = hashId(callerId) % CALLER_PALETTE.length;
  return CALLER_PALETTE[index];
}

function memberSortKey(member) {
  return `${String(member?.name || '').trim().toLowerCase()}\0${member?.id || ''}`;
}

/** Assign green, blue, yellow, and other distinct colors in a stable name order. */
export function buildMemberColorMap(members = []) {
  const sorted = [...members]
    .filter((member) => member?.id)
    .sort((a, b) => memberSortKey(a).localeCompare(memberSortKey(b)));
  const map = new Map();
  sorted.forEach((member, index) => {
    map.set(member.id, memberColorAt(index, sorted.length));
  });
  return map;
}

const UNASSIGNED_MEMBER_COLOR = {
  bg: '#f1f5f9',
  border: '#64748b',
  text: '#334155',
  soft: '#94a3b8',
};

export function getMemberColor(memberId, colorMap) {
  if (colorMap instanceof Map && colorMap.has(memberId)) {
    return colorMap.get(memberId);
  }
  if (colorMap instanceof Map) return UNASSIGNED_MEMBER_COLOR;
  const index = hashId(memberId) % MEMBER_PALETTE.length;
  return MEMBER_PALETTE[index];
}
