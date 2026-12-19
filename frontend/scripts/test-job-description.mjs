import {
  buildJobFactDisplay,
  extractJobFacts,
  parseJobDescription,
} from '../src/lib/jobDescription.js';

const text = `Position Highlights

Position Title: Data Scientist

Location: Remote; must be based in the United States.

Salary: $44.57–$64.55 per hour (plus benefits). Part-time, 20 hours per week.

Overview

The CDC Foundation is seeking a Data Scientist.

Qualifications

• Bachelor's degree or higher in Data Science.

• Minimum 5 years of relevant professional experience.`;

const facts = extractJobFacts(text);
const blocks = parseJobDescription(text);
console.log(facts);
console.log(blocks);

const labels = facts.map((fact) => fact.label);
for (const label of ['Location', 'Work setup', 'Salary', 'Required experience']) {
  if (!labels.includes(label)) {
    console.error(`Missing ${label}`);
    process.exit(1);
  }
}
if (labels.includes('Required level')) {
  console.error('Required level should be omitted when the description does not state it.');
  process.exit(1);
}
if (!blocks.some((block) => block.type === 'heading' && block.text === 'Qualifications')) {
  console.error('Qualifications heading was not parsed.');
  process.exit(1);
}
if (!blocks.some((block) => block.type === 'list')) {
  console.error('Qualification bullets were not parsed.');
  process.exit(1);
}
const display = buildJobFactDisplay(text);
console.log(display);
if (display.location !== 'United States') {
  console.error(`Unexpected location: ${display.location}`);
  process.exit(1);
}
const chipLabels = display.chips.map((chip) => chip.label);
for (const label of ['$44.57-$64.55/hr', 'Remote', 'Part Time', '5 years']) {
  if (!chipLabels.includes(label)) {
    console.error(`Missing chip ${label}`);
    process.exit(1);
  }
}
if (chipLabels.some((label) => /relevant professional experience/i.test(label))) {
  console.error('Required experience should show only the number of years.');
  process.exit(1);
}

const pasted = `Responsibilities
Partner with Integration Consultants to understand client requirements and business processes.
Design, develop, and implement custom integrations using Open REST APIs, connectors, and data transformation techniques.
Advise Integration Consultants and clients on how to best use Open REST APIs.

Skills
JavaScript
APIs
Middleware platforms
Data transformation
TypeScript
NodeJS
React
React Native
MySQL
ERP systems (SAP, Oracle, JD Edwards, NetSuite, Microsoft Dynamics AX, Sage Intacct)
Manufacturing
IoT sensors
Historians
SCADA
PLCs
Industry 4.0 technologies
Integration tools (Workato, Tray.io, Zapier)

Experience
1~3+ years`;

const pastedDisplay = buildJobFactDisplay(pasted);
const pastedBlocks = parseJobDescription(pasted);
console.log(pastedDisplay);
console.log(pastedBlocks);

if (!pastedDisplay.chips.some((chip) => chip.label === '1-3+ years')) {
  console.error(`Experience range was not extracted accurately: ${JSON.stringify(pastedDisplay.chips)}`);
  process.exit(1);
}
if (pastedDisplay.chips.some((chip) => chip.label === '3+ years')) {
  console.error('Experience range was shortened to 3+ years.');
  process.exit(1);
}

const responsibilities = pastedBlocks.find(
  (block, index) =>
    block.type === 'list' &&
    pastedBlocks[index - 1]?.type === 'heading' &&
    pastedBlocks[index - 1].text === 'Responsibilities',
);
if (!responsibilities || responsibilities.items.length !== 3) {
  console.error('Responsibility sentences were not structured as a list.');
  process.exit(1);
}

const skills = pastedBlocks.find((block) => block.type === 'skills');
if (!skills || !skills.items.includes('JavaScript') || !skills.items.includes('React Native')) {
  console.error('Skills were not split into badges.');
  process.exit(1);
}
if (!skills.items.includes('ERP systems (SAP, Oracle, JD Edwards, NetSuite, Microsoft Dynamics AX, Sage Intacct)')) {
  console.error('A skill with commas inside parentheses was split incorrectly.');
  process.exit(1);
}

console.log('Job description parsing looks right.');
