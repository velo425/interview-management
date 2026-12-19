const FACT_PATTERNS = [
  {
    key: 'location',
    label: 'Location',
    patterns: [
      /(?:^|\n)\s*(?:workplace\s+)?location\s*[:\-]\s*(.+)/i,
      /(?:^|\n)\s*based in\s+(.+)/i,
    ],
  },
  {
    key: 'workSetup',
    label: 'Work setup',
    patterns: [
      /(?:^|\n)\s*(?:work\s+setup|workplace\s+type|work\s+type)\s*[:\-]\s*(.+)/i,
    ],
  },
  {
    key: 'salary',
    label: 'Salary',
    patterns: [
      /(?:^|\n)\s*(?:salary|compensation|pay(?:\s+range)?)\s*[:\-]\s*(.+)/i,
    ],
  },
  {
    key: 'requiredLevel',
    label: 'Required level',
    patterns: [
      /(?:^|\n)\s*(?:required\s+level|seniority|experience\s+level|level)\s*[:\-]\s*(.+)/i,
    ],
  },
  {
    key: 'requiredExperience',
    label: 'Required experience',
    patterns: [
      /(?:^|\n)\s*(?:required\s+experience|years?\s+of\s+experience|experience)\s*[:\-]\s*(.+)/i,
    ],
  },
];

const SECTION_HEADINGS = [
  'position highlights',
  'overview',
  'about the role',
  'about the job',
  'about us',
  'the role',
  'job summary',
  'summary',
  'responsibilities',
  'key responsibilities',
  'what you will do',
  "what you'll do",
  'what you will be doing',
  'duties',
  'requirements',
  'required qualifications',
  'minimum qualifications',
  'qualifications',
  'preferred qualifications',
  'nice to have',
  'skills',
  'required skills',
  'technical skills',
  'preferred skills',
  'benefits',
  'what we offer',
  'experience',
  'required experience',
  'years of experience',
];

const LIST_HEADINGS = [
  'responsibilities',
  'key responsibilities',
  'what you will do',
  "what you'll do",
  'what you will be doing',
  'duties',
  'requirements',
  'required qualifications',
  'minimum qualifications',
  'qualifications',
  'preferred qualifications',
  'nice to have',
];

const SKILL_HEADINGS = [
  'skills',
  'required skills',
  'technical skills',
  'preferred skills',
];

function cleanFact(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/[.;]+$/, '')
    .trim();
}

function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return cleanFact(match[1]);
  }
  return '';
}

function normalizeYearsText(value) {
  return String(value || '')
    .replace(/[～~]/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractExperience(text) {
  const source = normalizeYearsText(text);
  const labeled = firstMatch(source, FACT_PATTERNS.find((field) => field.key === 'requiredExperience').patterns);
  const haystack = labeled || source;

  const range = haystack.match(
    /(\d+)\s*(?:-|to)\s*(\d+)\s*(\+)?\s*(?:\+|plus)?\s*years?/i,
  );
  if (range) {
    return `${range[1]}-${range[2]}${range[3] ? '+' : ''} years`;
  }

  const minimum = haystack.match(
    /(?:minimum|min\.?|at least)\s+(\d+)\s*(\+)?\s*(?:\+|plus)?\s*years?/i,
  );
  if (minimum) {
    return `${minimum[1]}${minimum[2] ? '+' : ''} years`;
  }

  const plus = haystack.match(/(\d+)\s*\+\s*years?/i);
  if (plus) return `${plus[1]}+ years`;

  const plain = haystack.match(/(\d+)\s*years?/i);
  if (plain) return `${plain[1]} ${plain[1] === '1' ? 'year' : 'years'}`;

  return labeled;
}

function guessWorkSetup(text) {
  if (/\bhybrid\b/i.test(text)) return 'Hybrid';
  if (/\bremote\b/i.test(text)) return 'Remote';
  if (/\b(on[-\s]?site|onsite|in[-\s]?office)\b/i.test(text)) return 'Onsite';
  return '';
}

function guessSalary(text) {
  const match = text.match(
    /\$\s?\d[\d,]*(?:\.\d+)?\s*(?:k|\/\s*(?:hr|hour|yr|year))?(?:\s*[–—-]\s*\$?\s?\d[\d,]*(?:\.\d+)?\s*(?:k|\/\s*(?:hr|hour|yr|year))?)?/i,
  );
  return match ? cleanFact(match[0]) : '';
}

function guessLevel(text) {
  const labeled = firstMatch(
    text,
    FACT_PATTERNS.find((field) => field.key === 'requiredLevel').patterns,
  );
  if (labeled) return labeled;

  const match = text.match(
    /\b(intern(?:ship)?|entry[-\s]?level|junior|mid[-\s]?level|senior|staff|principal|lead)\s+(?:software\s+)?(?:engineer|developer|scientist|designer|analyst|manager|consultant)\b/i,
  );
  if (!match) return '';
  const value = match[1].replace(/\s+/g, ' ');
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

/** Pull location, setup, salary, level, and experience out of a pasted description. */
export function extractJobFacts(description) {
  const text = String(description || '').replace(/\r/g, '\n');
  if (!text.trim()) return [];

  const facts = [];
  for (const field of FACT_PATTERNS) {
    let value = '';
    if (field.key === 'requiredExperience') value = extractExperience(text);
    else value = firstMatch(text, field.patterns);
    if (!value && field.key === 'workSetup') value = guessWorkSetup(text);
    if (!value && field.key === 'salary') value = guessSalary(text);
    if (!value && field.key === 'requiredLevel') value = guessLevel(text);
    if (!value) continue;
    facts.push({ key: field.key, label: field.label, value });
  }
  return facts;
}

function factValue(facts, key) {
  return facts.find((fact) => fact.key === key)?.value || '';
}

function compactSalary(value) {
  const text = cleanFact(value);
  if (!text) return '';

  const range = text.match(
    /\$\s?([\d,.]+)\s*(k)?\s*[–—-]\s*\$?\s?([\d,.]+)\s*(k)?/i,
  );
  const single = text.match(/\$\s?([\d,.]+)\s*(k)?/i);
  const unit = /\b(?:per\s+)?(?:hour|hr)\b|\/\s*hr\b/i.test(text)
    ? '/hr'
    : /\b(?:per\s+)?(?:year|yr|annum)\b|\/\s*yr\b/i.test(text)
      ? '/yr'
      : '';

  if (range) {
    return `$${range[1]}${range[2] || ''}-$${range[3]}${range[4] || ''}${unit}`;
  }
  if (single) {
    return `$${single[1]}${single[2] || ''}${unit}`;
  }
  return text;
}

function employmentType(text) {
  if (/\bpart[-\s]?time\b/i.test(text)) return 'Part Time';
  if (/\bfull[-\s]?time\b/i.test(text)) return 'Full Time';
  if (/\b(?:contract(?:or)?\s+(?:role|position|job)|contractor)\b/i.test(text)) {
    return 'Contract';
  }
  if (/\binternship\b/i.test(text)) return 'Internship';
  return '';
}

function locationLabel(value, workSetup) {
  let text = cleanFact(value);
  if (!text) return '';
  text = text.replace(
    /^(?:remote|hybrid|on[-\s]?site|onsite)\s*[;,:]\s*/i,
    '',
  );
  text = text.replace(/^(?:must be )?based in (?:the )?/i, '');
  if (workSetup && text.toLowerCase() === workSetup.toLowerCase()) return '';
  return text;
}

/** Location line plus compact chips for the job detail header. */
export function buildJobFactDisplay(description) {
  const text = String(description || '').replace(/\r/g, '\n');
  const facts = extractJobFacts(text);
  const workSetup = factValue(facts, 'workSetup');
  const location = locationLabel(factValue(facts, 'location'), workSetup);
  const chips = [];

  const salary = compactSalary(factValue(facts, 'salary'));
  if (salary) chips.push({ key: 'salary', label: salary });
  if (workSetup) chips.push({ key: 'workSetup', label: workSetup });

  const employment = employmentType(text);
  if (employment) chips.push({ key: 'employment', label: employment });

  const level = factValue(facts, 'requiredLevel');
  if (level) chips.push({ key: 'requiredLevel', label: level });

  const experience = factValue(facts, 'requiredExperience');
  if (experience) chips.push({ key: 'requiredExperience', label: experience });

  return { location, chips };
}

function headingKey(line) {
  return String(line || '')
    .replace(/:$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isKnownHeading(line) {
  return SECTION_HEADINGS.includes(headingKey(line));
}

function isListHeading(line) {
  return LIST_HEADINGS.includes(headingKey(line));
}

function isSkillHeading(line) {
  return SKILL_HEADINGS.includes(headingKey(line));
}

function isBullet(line) {
  return /^\s*(?:[-*•●▪]|\d+[.)])\s+/.test(line);
}

function bulletText(line) {
  return line.replace(/^\s*(?:[-*•●▪]|\d+[.)])\s+/, '').trim();
}

function isHeading(line, nextLine) {
  const text = line.trim();
  if (!text || isBullet(text)) return false;
  if (isKnownHeading(text)) return true;
  if (text.length > 48 || /[.!?]$/.test(text)) return false;
  if (/:$/.test(text) && text.length < 40 && !/\d/.test(text)) return true;
  if (text.includes(':')) return false;
  const words = text.split(/\s+/);
  if (words.length > 6) return false;
  const titled = words.every(
    (word) => /^[A-Z0-9]/.test(word) || /^(and|or|of|the|for|to)$/i.test(word),
  );
  return titled && Boolean(nextLine);
}

function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function splitSkillItems(lines) {
  const items = [];
  for (const line of lines) {
    const text = isBullet(line) ? bulletText(line) : line.trim();
    if (!text) continue;
    const parts = [];
    let current = '';
    let depth = 0;
    for (const char of text) {
      if (char === '(') depth += 1;
      if (char === ')') depth = Math.max(0, depth - 1);
      if ((char === ',' || char === ';' || char === '|') && depth === 0) {
        if (current.trim()) parts.push(current.trim());
        current = '';
        continue;
      }
      current += char;
    }
    if (current.trim()) parts.push(current.trim());
    items.push(...(parts.length > 1 ? parts : [text]));
  }
  return items
    .map((item) => item.replace(/[.;]+$/, '').trim())
    .filter(Boolean);
}

function looksLikeSkillItems(items) {
  if (items.length < 2) return false;
  return items.every((item) => item.length <= 140 && !/[.!?]$/.test(item));
}

function normalizeDescription(description) {
  let text = String(description || '').replace(/\r/g, '\n');
  const headingPattern = SECTION_HEADINGS
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((heading) => heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  text = text.replace(
    new RegExp(`(^|\\n|[.!?])\\s*(${headingPattern})\\s*:?\\s*(?=\\n|$)`, 'gi'),
    (match, prefix, heading) => `${prefix === '\n' || prefix === '' ? prefix : `${prefix}\n`}\n${heading}\n`,
  );
  return text;
}

/** Split a pasted description into headings, lists, skill badges, and paragraphs. */
export function parseJobDescription(description) {
  const lines = normalizeDescription(description)
    .split('\n')
    .map((line) => line.trimEnd());

  const blocks = [];
  let paragraph = [];
  let bullets = [];
  let skillLines = [];
  let section = '';

  function flushParagraph() {
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    paragraph = [];
    if (!text) return;
    if (isListHeading(section)) {
      const items = splitSentences(text);
      if (items.length) blocks.push({ type: 'list', items });
      return;
    }
    blocks.push({ type: 'paragraph', text });
  }

  function flushBullets() {
    if (bullets.length) blocks.push({ type: 'list', items: bullets });
    bullets = [];
  }

  function flushSkills() {
    if (!skillLines.length) return;
    const items = splitSkillItems(skillLines);
    if (looksLikeSkillItems(items)) blocks.push({ type: 'skills', items });
    else if (items.length) blocks.push({ type: 'list', items });
    skillLines = [];
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const nextLine =
      lines.slice(index + 1).map((item) => item.trim()).find(Boolean) || '';

    if (!line) {
      flushParagraph();
      continue;
    }

    if (isSkillHeading(section) && !isKnownHeading(line)) {
      flushParagraph();
      flushBullets();
      skillLines.push(line);
      continue;
    }

    if (isHeading(line, nextLine)) {
      flushParagraph();
      flushBullets();
      flushSkills();
      section = line.replace(/:$/, '');
      blocks.push({ type: 'heading', text: section });
      continue;
    }

    if (isBullet(line)) {
      flushParagraph();
      flushSkills();
      bullets.push(bulletText(line));
      continue;
    }

    if (isListHeading(section) && !isKnownHeading(line)) {
      flushParagraph();
      flushSkills();
      if (isBullet(line)) bullets.push(bulletText(line));
      else bullets.push(...splitSentences(line));
      continue;
    }

    flushBullets();
    flushSkills();
    paragraph.push(line);
  }

  flushParagraph();
  flushBullets();
  flushSkills();
  return blocks;
}
