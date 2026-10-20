import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const projectRoot = path.resolve(new URL("..", import.meta.url).pathname);
const sourceRoot = path.join(projectRoot, "src");
const extensions = [".ts", ".tsx", ".mjs", ".js"];

async function importTypeScriptModule(file, replacements = []) {
  let source = await readFile(file, "utf8");
  for (const [from, to] of replacements) source = source.replace(from, to);
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(output).toString("base64")}`);
}

async function mockModules() {
  const logicFile = path.join(sourceRoot, "lib/training-rebuild-logic.mjs");
  const logicUrl = `data:text/javascript;base64,${Buffer.from(await readFile(logicFile)).toString("base64")}`;
  const preview = await importTypeScriptModule(path.join(sourceRoot, "lib/v2-programme-preview.ts"));
  const adapter = await importTypeScriptModule(
    path.join(sourceRoot, "lib/mock-v2-workout-adapter.ts"),
    [["./training-rebuild-logic.mjs", logicUrl]],
  );
  return { preview, adapter };
}

function draftFor(exercise, setNumber, setKind = "working") {
  return {
    set_kind: setKind,
    set_number: setNumber,
    load_kg: exercise.loggingUnit === "external_load_kg" ? 50 : null,
    assistance_kg: exercise.loggingUnit === "assistance_kg" ? 25 : null,
    reps: 10,
    rir_actual: 1,
  };
}

test("mock V2 sessions use canonical slots with stable synthetic identifiers", async () => {
  const { preview, adapter } = await mockModules();
  const upperA = preview.v2PreviewSlotPlans.find((plan) => plan.slot.weekday === 1);
  assert(upperA, "Canonical Monday Upper A plan is required.");
  const session = adapter.createMockV2Session(upperA);
  assert.equal(session.id, `mock-session-${upperA.slot.id}`);
  assert.equal(session.exercises.length, 6);
  assert(session.exercises.every((exercise) => exercise.id.startsWith("mock-session-exercise-")));
  assert.deepEqual(session.exercises.map((exercise) => exercise.prescriptionLabel), upperA.alternatives.filter((option) => option.isDefault).map((option) => option.prescriptionLabel));
});

test("mock set saves upsert, substitutions preserve originals, and post-log substitutions reject", async () => {
  const { preview, adapter } = await mockModules();
  const lowerA = preview.v2PreviewSlotPlans.find((plan) => plan.slot.weekday === 2);
  assert(lowerA, "Canonical Tuesday Lower A plan is required.");
  const store = new adapter.MockV2WorkoutAdapter();
  const session = store.startOrResume(lowerA);
  const exercise = session.exercises.find((item) => item.alternatives.length > 1);
  assert(exercise, "A canonical Lower A alternative is required.");
  const alternative = exercise.alternatives.find((item) => item.exercise.id !== exercise.exerciseId);
  assert(alternative, "A non-default alternative is required.");
  const original = structuredClone(session.originals[exercise.id]);

  const substitution = store.substitute(exercise.id, alternative);
  assert.deepEqual(substitution, { success: true, selectionRevision: 1 });
  assert.equal(store.sessionFor(lowerA.slot.id)?.exercises.find((item) => item.id === exercise.id)?.exerciseId, alternative.exercise.id);
  assert.deepEqual(store.sessionFor(lowerA.slot.id)?.originals[exercise.id], original);

  const first = store.saveSet(exercise.id, draftFor(exercise, 1));
  const retried = store.saveSet(exercise.id, { ...draftFor(exercise, 1), reps: 11, notes: "Corrected after logging" });
  assert.equal(first.success, true);
  assert.equal(retried.success, true);
  const logs = store.sessionFor(lowerA.slot.id)?.logs.filter((log) => log.sessionExerciseId === exercise.id) || [];
  assert.equal(logs.length, 1);
  assert.equal(logs[0].reps, 11);
  assert.equal(logs[0].notes, "Corrected after logging");
  assert.deepEqual(store.substitute(exercise.id, alternative), {
    success: false,
    message: "Exercise selection cannot change after sets have been logged.",
  });
});

test("mock completion is gated, idempotent, and reset clears every session", async () => {
  const { preview, adapter } = await mockModules();
  const upperA = preview.v2PreviewSlotPlans.find((plan) => plan.slot.weekday === 1);
  assert(upperA, "Canonical Monday Upper A plan is required.");
  const store = new adapter.MockV2WorkoutAdapter();
  const session = store.startOrResume(upperA);
  assert.deepEqual(store.complete(session.id), {
    success: false,
    message: "Complete each prescribed working set before finishing.",
  });
  for (const exercise of session.exercises) {
    for (let setNumber = 1; setNumber <= exercise.targetSets; setNumber += 1) {
      assert.equal(store.saveSet(exercise.id, draftFor(exercise, setNumber)).success, true);
    }
  }
  assert.deepEqual(store.complete(session.id), { success: true });
  assert.deepEqual(store.complete(session.id), { success: true });
  store.reset();
  assert.equal(store.sessionFor(upperA.slot.id), null);
});

test("mock route requires development mode and its dedicated exact-value switch", async () => {
  const route = await readFile(path.join(sourceRoot, "app/v2-mock-workout/page.tsx"), "utf8");
  assert.match(
    route,
    /process\.env\.NODE_ENV\s*!==\s*["']development["']\s*\|\|\s*process\.env\.V2_MOCK_WORKOUT\s*!==\s*["']1["']/,
  );
  assert.match(route, /notFound\(\)/);
});

function importsFrom(source) {
  return [...source.matchAll(/(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g)].map((match) => match[1]);
}

async function resolveLocalModule(fromFile, specifier) {
  const base = specifier.startsWith("@/")
    ? path.join(sourceRoot, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(fromFile), specifier)
      : null;
  if (!base) return null;
  for (const candidate of [base, ...extensions.map((extension) => base + extension), ...extensions.map((extension) => path.join(base, `index${extension}`))]) {
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch { /* Try the next supported module filename. */ }
  }
  throw new Error(`Could not resolve local mock dependency ${specifier} from ${fromFile}.`);
}

test("mock route dependency graph has no Supabase, live adapter, or network path", async () => {
  const entry = path.join(sourceRoot, "app/v2-mock-workout/page.tsx");
  const forbiddenSpecifiers = ["@supabase/", "@/lib/supabase", "@/lib/training-rebuild-data", "@/components/workout/rebuilt-workout-live-local"];
  const forbiddenPaths = ["/src/lib/supabase/", "/src/lib/training-rebuild-data.", "/src/components/workout/rebuilt-workout-live-local.", "/src/app/api/"];
  const visited = new Set();

  async function visit(file) {
    if (visited.has(file)) return;
    visited.add(file);
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /\bfetch\s*\(/, `${file} must not call fetch.`);
    assert.doesNotMatch(source, /\b(?:XMLHttpRequest|WebSocket)\b|\.sendBeacon\s*\(/, `${file} must not use a browser network API.`);
    assert.doesNotMatch(source, /\b(?:localStorage|sessionStorage)\b/, `${file} must not persist mock state in browser storage.`);
    assert.doesNotMatch(source, /\b(?:require|import)\s*\(/, `${file} must not load an unchecked dynamic dependency.`);
    assert.doesNotMatch(source, /["']use server["']/, `${file} must not depend on a server action.`);
    assert.doesNotMatch(source, /\bcreate(?:Browser|Server)?Client\s*\(/, `${file} must not create a persistence client.`);
    for (const specifier of importsFrom(source)) {
      assert(!forbiddenSpecifiers.some((prefix) => specifier.startsWith(prefix)), `${file} imports forbidden dependency ${specifier}.`);
      const resolved = await resolveLocalModule(file, specifier);
      if (!resolved) continue;
      const normalized = resolved.replaceAll(path.sep, "/");
      assert(!forbiddenPaths.some((fragment) => normalized.includes(fragment)), `${file} reaches forbidden local dependency ${normalized}.`);
      await visit(resolved);
    }
  }

  await visit(entry);
  assert(visited.size > 3, "Dependency check must inspect the route transitively, not only the entry file.");
});
