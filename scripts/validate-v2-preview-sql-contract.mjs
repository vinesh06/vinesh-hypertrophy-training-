import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const proposal = await readFile(new URL("../supabase/proposals/0014_vinesh_hypertrophy_v2_forward.sql", import.meta.url), "utf8");
const previewSource = await readFile(new URL("../src/lib/v2-programme-preview.ts", import.meta.url), "utf8");
const previewModuleSource = ts.transpileModule(previewSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { v2PreviewSlotPlans } = await import(`data:text/javascript;base64,${Buffer.from(previewModuleSource).toString("base64")}`);

function equalJson(left, right) {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => equalJson(value, right[index]));
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => key === rightKeys[index] && equalJson(left[key], right[key]));
}

function unescapeSql(value) {
  return value.replace(/''/g, "'");
}

function extractPairs(block) {
  const result = new Map();
  for (const match of block.matchAll(/\('((?:''|[^'])*)',\s*(\d+)\)/g)) result.set(`${unescapeSql(match[1])}:${match[2]}`, Number(match[2]));
  return result;
}

function extractNormaliserMap(block, fieldStart, nextField) {
  const section = block.match(new RegExp(`'${fieldStart}', case([\\s\\S]*?)'${nextField}', case`));
  assert(section, `Could not parse V2 ${fieldStart} normaliser.`);
  const result = new Map();
  for (const match of section[1].matchAll(/when\s+\(p_label,[\s\S]*?\)\s+in\s*\(([\s\S]*?)\)\s+then\s+(\d+)/g)) {
    for (const [key] of extractPairs(match[1])) result.set(key, Number(match[2]));
  }
  return result;
}

function extractRestNormaliserMap(block, fieldStart, nextField) {
  const section = block.match(new RegExp(`'${fieldStart}', case([\\s\\S]*?)'${nextField}'`));
  assert(section, `Could not parse V2 ${fieldStart} normaliser.`);
  const values = new Map();
  const labelCase = section[1].match(/when p_label in \(([\s\S]*?)\) then (\d+)/);
  if (labelCase) {
    for (const label of labelCase[1].matchAll(/'((?:''|[^'])*)'/g)) values.set(`${unescapeSql(label[1])}:*`, Number(labelCase[2]));
  }
  for (const match of section[1].matchAll(/when\s+\(p_label,[\s\S]*?\)\s+in\s*\(([\s\S]*?)\)\s+then\s+null/g)) {
    for (const [key] of extractPairs(match[1])) values.set(key, null);
  }
  return values;
}

const normaliser = proposal.match(/create or replace function public\.normalise_v2_working_set_prescriptions[\s\S]*?\$\$;\n\ncreate or replace function public\.install/);
assert(normaliser, "V2 normaliser is missing.");
const rirMin = extractNormaliserMap(normaliser[0], "rirMin", "rirMax");
const rirMax = extractNormaliserMap(normaliser[0], "rirMax", "restMinSeconds");
const restMin = extractRestNormaliserMap(normaliser[0], "restMinSeconds", "restMaxSeconds");
const restMax = extractRestNormaliserMap(normaliser[0], "restMaxSeconds", "technicalFailure");

function normaliseSet(label, raw) {
  const key = `${label}:${raw.setNumber}`;
  const mapped = (map, specific, wildcard, fallback) => map.has(specific) ? map.get(specific) : map.has(wildcard) ? map.get(wildcard) : fallback;
  const technicalFailure = raw.setNumber === 3 && ["Hanging Leg Raises", "Hanging Knee Raises"].includes(label);
  if (technicalFailure) return {
    setNumber: raw.setNumber, repMin: null, repMax: null, rirMin: null, rirMax: null,
    restMinSeconds: null, restMaxSeconds: null, technicalFailure: true,
    loadInstruction: raw.loadInstruction, techniqueInstruction: raw.techniqueInstruction,
  };
  return {
    setNumber: raw.setNumber,
    repMin: raw.repMin,
    repMax: raw.repMax,
    rirMin: mapped(rirMin, key, `${label}:*`, raw.rirTarget),
    rirMax: mapped(rirMax, key, `${label}:*`, raw.rirTarget),
    restMinSeconds: mapped(restMin, key, `${label}:*`, raw.restSeconds),
    restMaxSeconds: mapped(restMax, key, `${label}:*`, raw.restSeconds),
    technicalFailure: false,
    loadInstruction: raw.loadInstruction,
    techniqueInstruction: raw.techniqueInstruction,
  };
}

const optionPattern = /\('([^']+)','([^']+)','([^']+)',(true|false),(\d+),(\d+),(\d+),(\d+),([\d.]+),(\d+),(?:null|[\d.]+),'((?:''|[^'])*)',(null|'((?:''|[^'])*)'),\s*\$v2\$(\[[\s\S]*?\])\$v2\$::jsonb\)/g;
const sqlOptions = [...proposal.matchAll(optionPattern)].map((match) => ({
  slotName: match[1], roleKey: match[2], isDefault: match[4] === "true", targetSets: Number(match[6]),
  prescriptionLabel: unescapeSql(match[11]), executionCue: match[12] === "null" ? null : unescapeSql(match[13]),
  rawSets: JSON.parse(match[14]),
}));
assert(sqlOptions.length > 0, "Could not parse V2 SQL seed options.");
const previewOptions = v2PreviewSlotPlans.flatMap(({ slot, alternatives }) => alternatives.map((option) => ({
  slotName: slot.name, roleKey: option.roleKey, isDefault: option.isDefault, targetSets: option.targetSets,
  prescriptionLabel: option.prescriptionLabel, executionCue: option.executionCue,
  workingSetPrescriptions: option.workingSetPrescriptions,
})));
assert.equal(sqlOptions.length, previewOptions.length, "V2 SQL and preview have different option counts.");

const mismatches = [];
for (const preview of previewOptions) {
  const sql = sqlOptions.find((option) => option.slotName === preview.slotName && option.roleKey === preview.roleKey
    && option.isDefault === preview.isDefault && option.prescriptionLabel === preview.prescriptionLabel);
  assert(sql, `V2 SQL is missing preview option ${preview.slotName} / ${preview.prescriptionLabel}.`);
  assert.equal(sql.targetSets, preview.targetSets, `${preview.prescriptionLabel} target-set count differs.`);
  assert.equal(sql.executionCue, preview.executionCue, `${preview.prescriptionLabel} cue differs.`);
  const normalisedSets = sql.rawSets.map((set) => normaliseSet(sql.prescriptionLabel, set));
  if (!equalJson(normalisedSets, preview.workingSetPrescriptions)) mismatches.push(preview.prescriptionLabel);
}
assert.deepEqual(mismatches, [], `V2 SQL and preview per-set prescriptions differ: ${mismatches.join(", ")}`);

console.log("V2 preview and SQL prescription contract checks passed.");
