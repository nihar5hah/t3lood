// The node side of workflows: loads definition files and runs their bodies with the original's own
// step library. Everything a run keeps is asked of the server, one JSON message per line.
// Bundled into src/flows_worker_js.blood by harness/build-flows-worker.mjs.
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import Module, { registerHooks } from "node:module";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as api from "@dist/api";
import {
  answerStamped, engineTag, engineWorkflow, layerDefinition, text, EngineLink, KeyValues, forStep,
  WorkflowForge, WorkflowAgents, WorkflowAgentError, Suspended, Result, intoResult, stepReferences,
  noteReference, END,
  nextScheduledRunAt, currentFixedTimeSlot, isMissedFixedTimeRun, currentScheduleId,
} from "@dist/workflow";
import { answerProblem, settleTurn, TurnEnd, TurnWatch } from "@dist/workflowAgent";
import { WorkflowStore } from "@dist/WorkflowStore";
import { WorkflowInputError, WorkflowNotRegisteredError, WorkflowRunNotFoundError } from "@dist/Workflows";
import { checkOutput, rejectionText } from "@dist/webhookVerification";
import { WorkflowEngine, WorkflowInstance, makeUnsafe } from "@dist/WorkflowEngine";

const { Effect, Schema, Option, Duration, Schedule } = api;

// Only messages to the server go to stdout, whatever a workflow file prints.
const out = process.stdout.write.bind(process.stdout);
console.log = console.info = console.debug = console.error;
const post = (message) => out(`${JSON.stringify(message)}\n`);

let calls = 0;
const waiting = new Map();
/** Asks the server. A call given up on is told to it, so nothing there waits for good. */
const ask = (call, ...args) =>
  Effect.callback((resume) => {
    const id = ++calls;
    waiting.set(id, resume);
    post({ id, call, args });
    return Effect.sync(() => {
      if (waiting.delete(id)) post({ drop: id });
    });
  });
const known = {
  WorkflowInputError: (e) => new WorkflowInputError({ problem: e.problem }),
  WorkflowNotRegisteredError: (e) =>
    new WorkflowNotRegisteredError({ workflow: e.workflow, ...(e.version == null ? {} : { version: e.version }) }),
  WorkflowRunNotFoundError: (e) => new WorkflowRunNotFoundError({ runId: e.runId }),
  WorkflowAgentError: (e) => new WorkflowAgentError({ reason: e.reason, ...(e.final ? { final: true } : {}) }),
  WorkflowForgeError: (e) => new ForgeError(e.reason, e.cause),
};
class ForgeError extends Error {
  _tag = "WorkflowForgeError";
  constructor(reason, cause) {
    super(reason, cause === undefined ? undefined : { cause });
    this.reason = reason;
  }
}
const answered = ({ id, ok, error }) => {
  const resume = waiting.get(id);
  if (resume === undefined) return;
  waiting.delete(id);
  resume(
    error === undefined
      ? Effect.succeed(ok)
      : typeof error === "string"
        ? Effect.die(new Error(error))
        : Effect.fail(known[error._tag](error)),
  );
};

const undefinedFor = (value) => value ?? undefined;
const store = new Proxy(
  {
    run: (id) => Effect.map(ask("run", id), undefinedFor),
    mailNext: (addresses, passed) => Effect.map(ask("mailNext", addresses, [...(passed ?? [])]), undefinedFor),
  },
  { get: (own, name) => own[name] ?? ((...args) => ask(name, ...args.map((arg) => arg ?? null))) },
);

// A transaction reads through what it wrote, then hands the server all of it with what it read:
// when something else wrote meanwhile, it runs again. One at a time here, so that is rare.
let turn = Promise.resolve();
const tx = { key: "t3/worker/Tx" };
const inTx = (use) => Effect.flatMap(Effect.serviceOption(tx), (now) => use(Option.getOrUndefined(now)));
const keyValues = {
  get: (key) =>
    inTx((now) => {
      if (now === undefined) return Effect.map(ask("kvGet", key), undefinedFor);
      if (now.writes.has(key)) return Effect.succeed(now.writes.get(key) ?? undefined);
      return Effect.map(ask("kvGet", key), (value) => {
        now.reads.push([key, value]);
        return value ?? undefined;
      });
    }),
  set: (key, value) =>
    inTx((now) => (now === undefined ? Effect.asVoid(ask("kvCommit", [], [], [[key, value]])) : Effect.sync(() => void now.writes.set(key, value)))),
  delete: (key) =>
    inTx((now) => (now === undefined ? Effect.asVoid(ask("kvCommit", [], [], [[key, null]])) : Effect.sync(() => void now.writes.set(key, null)))),
  list: (prefix) =>
    inTx((now) =>
      Effect.map(ask("kvList", prefix), (rows) => {
        if (now === undefined) return rows;
        now.lists.push([prefix, rows]);
        const all = new Map(rows.map((row) => [row.key, row.valueJson]));
        for (const [key, value] of now.writes) {
          if (!key.startsWith(prefix)) continue;
          if (value === null) all.delete(key);
          else all.set(key, value);
        }
        return [...all].toSorted(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b))).map(([key, valueJson]) => ({ key, valueJson }));
      }),
    ),
  transaction: (effect) =>
    inTx((outer) => {
      if (outer !== undefined) return effect;
      const once = Effect.suspend(() => {
        const now = { reads: [], lists: [], writes: new Map() };
        return Effect.flatMap(Effect.provideService(effect, tx, now), (value) =>
          Effect.map(ask("kvCommit", now.reads, now.lists, [...now.writes]), (kept) => (kept ? { value } : undefined)),
        );
      });
      const loop = Effect.flatMap(once, (done) => (done === undefined ? loop : Effect.succeed(done.value)));
      return Effect.acquireUseRelease(
        Effect.promise(async () => {
          let free;
          const before = turn;
          turn = new Promise((resolve) => (free = resolve));
          await before;
          return free;
        }),
        () => loop,
        (free) => Effect.sync(() => free()),
      );
    }),
};

const agents = {
  start: (input) => ask("agentStart", input),
  result: (agentTurn, options) =>
    Effect.flatMap(
      ask("agentResult", agentTurn, options?.quiet === undefined ? null : Duration.toMillis(options.quiet)),
      ({ refs, ...result }) => Effect.as(Effect.forEach(refs ?? [], noteReference, { discard: true }), result),
    ),
  interrupt: (thread, options) => ask("agentInterrupt", thread, options?.once === true),
};

const forge = (name) => (...args) =>
  Effect.flatMap(ask("forge", name, ...args.map((arg) => arg ?? null)), ({ value, refs }) =>
    Effect.as(Effect.forEach(refs ?? [], noteReference, { discard: true }), value ?? undefined),
  );
const trackers = {
  issues: Object.fromEntries(["list", "listPage", "read", "comment", "setState", "create"].map((name) => [name, forge(`issues.${name}`)])),
  pullRequests: Object.fromEntries(["list", "listPage", "read", "comment", "act"].map((name) => [name, forge(`pullRequests.${name}`)])),
};

const running = new Map();
const inFlight = {
  track: (runId, effect) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const entry = running.get(runId) ?? { count: 0, idle: [] };
        entry.count++;
        running.set(runId, entry);
        return entry;
      }),
      () => effect,
      (entry) =>
        Effect.sync(() => {
          if (--entry.count > 0) return;
          running.delete(runId);
          for (const tell of entry.idle) tell();
        }),
    ),
  busy: (runId) => running.has(runId),
  settled: (runId) =>
    Effect.promise(() => new Promise((resolve) => (running.has(runId) ? running.get(runId).idle.push(resolve) : resolve()))),
};

/** The definitions of each loaded file that may still run, and those that do. */
const loads = new Map();
let registered = [];
const encodedFor = (definition, input) =>
  Schema.encodeUnknownEffect(Schema.toCodecJson(definition.payload))(input).pipe(
    Effect.map((encoded) => ({ encoded: encoded ?? null })),
    Effect.catch((error) => Effect.succeed({ problem: text(error) })),
  );
const latest = (name) =>
  registered.filter(([definition]) => definition.name === name).toSorted(([a], [b]) => b.version - a.version)[0];
const millis = (value) => (value === undefined ? null : Duration.isFinite(Duration.fromInputUnsafe(value)) ? Duration.toMillis(Duration.fromInputUnsafe(value)) : Duration.isNegative(Duration.fromInputUnsafe(value)) ? -1 : -2);
const link = {
  inFlight,
  current: {
    signal: (address, value, options) =>
      ask("signal", address, value, { ...options, ttl: options.ttl === undefined ? undefined : millis(options.ttl) }),
    signalAll: (address, value) => ask("signalAll", address, value),
    start: (workflow, input, options) => {
      const found =
        options.version === undefined
          ? latest(workflow)
          : registered.find(([d]) => d.name === workflow && d.version === options.version);
      return Effect.flatMap(found === undefined ? Effect.succeed({}) : encodedFor(found[0], input), (payload) =>
        ask("start", workflow, payload, options),
      );
    },
    cancel: (runId, reason) => ask("cancel", runId, reason ?? null),
    withdraw: (runId, name, options) => ask("withdraw", runId, name, options),
    list: (filter) => ask("list", filter),
    ended: (runId) => ask("ended", runId),
    watchTurn: (runId, wait) => ask("watchTurn", runId, wait),
    placeAsked: (place) => ask("placeAsked", place),
    placeLeft: (runId, name) => ask("placeLeft", runId, name),
    placesFreed: ask("placesFreed"),
  },
};

const services = [
  [WorkflowStore, store],
  [KeyValues, keyValues],
  [EngineLink, link],
  [WorkflowForge, trackers],
  [WorkflowAgents, agents],
];
const provided = (effect) => services.reduce((now, [tag, value]) => Effect.provideService(now, tag, value), effect);

// The engine: the original's in-memory one with the journal in the server's database, and each step
// in a fiber of its own, so a run woken while a step still goes on finds that step again.
const ExitJson = Schema.toCodecJson(Schema.Exit(Schema.Any, Schema.Any, Schema.Defect()));
const encodeExit = Schema.encodeUnknownSync(ExitJson);
const decodeExit = Schema.decodeUnknownSync(ExitJson);
const encodeEnd = (engine) =>
  Schema.encodeUnknownSync(Schema.toCodecJson(Result({ success: engine.successSchema, error: engine.errorSchema })));

const makeEngine = () => {
  const bodies = new Map();
  const runs = new Map();
  const steps = new Map();
  const fibers = new Set();
  let closed = false;
  const fork = (effect) => {
    const fiber = Effect.runFork(effect);
    fibers.add(fiber);
    fiber.addObserver(() => fibers.delete(fiber));
    return fiber;
  };

  const activate = (tag, runId) => {
    if (closed) return;
    const now = runs.get(runId);
    if (now !== undefined) {
      now.again = true;
      return;
    }
    const body = bodies.get(tag);
    if (body === undefined) return;
    const run = { again: false, interrupted: false, journal: undefined, instance: undefined, fiber: undefined };
    runs.set(runId, run);
    const once = Effect.gen(function* () {
      run.again = false;
      run.journal = yield* ask("journal", runId, tag);
      if (run.journal === null || run.interrupted) return;
      const instance = WorkflowInstance.initial(body.workflow, runId);
      run.instance = instance;
      const work = intoResult(body.execute(run.journal.payload, runId)).pipe(
        Effect.provideService(WorkflowInstance, instance),
        Effect.provideService(WorkflowEngine, engine),
        provided,
      );
      const exit = yield* Effect.promise(
        () =>
          new Promise((resolve) => {
            run.fiber = fork(work);
            run.fiber.addObserver(resolve);
          }),
      );
      run.instance = run.fiber = undefined;
      if (closed || run.interrupted) return;
      if (exit._tag === "Success") {
        const value = body.encode(exit.value);
        if (exit.value._tag === "Suspended") yield* ask("settled", runId, tag, value, run.again);
        else yield* ask("settled", runId, tag, value, false);
      } else if (!run.again) {
        yield* ask("settled", runId, tag, { _tag: "Suspended", failed: true, cause: encodeExit(exit).cause }, false);
      }
    });
    const loop = Effect.flatMap(once, () => (run.again && !closed && !run.interrupted ? loop : Effect.void));
    fork(Effect.ensuring(loop, Effect.sync(() => runs.delete(runId)))).addObserver((exit) => {
      if (exit._tag === "Failure" && !closed) console.error("A workflow run stopped:", exit.cause);
    });
  };

  const engine = makeUnsafe({
    register: (workflow, execute) =>
      Effect.sync(() => void bodies.set(workflow._tag, { workflow, execute, encode: encodeEnd(workflow) })),
    execute: () => Effect.die(new Error("A run is started by the server.")),
    awaitComplete: undefined,
    poll: () => Effect.succeed(Option.none()),
    interrupt: () => Effect.void,
    interruptUnsafe: () => Effect.void,
    resume: () => Effect.void,
    activityExecute: (activity, attempt) =>
      Effect.flatMap(Effect.context(), (context) =>
        Effect.suspend(() => {
          const instance = context.mapUnsafe.get(WorkflowInstance.key);
          const runId = instance.executionId;
          const id = `${activity.name}/${attempt}`;
          const run = runs.get(runId);
          const saved = run?.journal?.activities[id];
          if (saved !== undefined) return Effect.succeed({ _tag: "Complete", exit: decodeExit(saved) });
          const key = `${runId}/${id}`;
          let step = steps.get(key);
          if (step === undefined) {
            if (run === undefined || run.interrupted) return Effect.succeed(new Suspended({}));
            const own = WorkflowInstance.initial(instance.workflow, runId);
            const work = intoResult(activity.executeEncoded).pipe(
              Effect.provideService(WorkflowInstance, own),
              Effect.provideContext(context),
              Effect.tap((result) =>
                result._tag === "Complete" ? ask("activity", runId, instance.workflow._tag, activity.name, attempt, encodeExit(result.exit)) : Effect.void,
              ),
            );
            step = new Promise((resolve) => {
              fork(work).addObserver((exit) => {
                steps.delete(key);
                resolve(exit);
              });
            });
            steps.set(key, step);
          }
          return Effect.flatMap(Effect.promise(() => step), (exit) => exit);
        }),
      ),
    deferredResult: (deferred) =>
      Effect.map(WorkflowInstance, (instance) => {
        const exit = runs.get(instance.executionId)?.journal?.deferreds[deferred.name];
        return exit === undefined ? Option.none() : Option.some(decodeExit(exit));
      }),
    deferredDone: ({ workflowName, executionId, deferredName, exit }) =>
      ask("deferred", executionId, workflowName, deferredName, encodeExit(exit)),
    scheduleClock: (workflow, { executionId, clock }) =>
      ask("clock", executionId, workflow._tag, clock.name, Math.ceil(Date.now() + Duration.toMillis(clock.duration))),
  });

  return {
    service: engine,
    activate,
    /** A wake the server has written. A run already past it takes no notice; one stuck on it starts over. */
    woken: (runId, name, exit) => {
      const run = runs.get(runId);
      if (run?.journal == null) return;
      run.journal.deferreds[name] ??= exit;
      if (run.instance?.awaitedDeferreds.has(name)) {
        run.instance.suspended = true;
        run.again = true;
        run.fiber?.interruptUnsafe();
      }
    },
    interrupt: (runId) => {
      const run = runs.get(runId);
      if (run === undefined) return;
      run.interrupted = true;
      if (run.instance !== undefined) run.instance.interrupted = true;
      run.fiber?.interruptUnsafe();
    },
    close: async () => {
      closed = true;
      const all = [...fibers];
      await Promise.race([
        Promise.all(all.map((fiber) => new Promise((resolve) => (fiber.addObserver(resolve), fiber.interruptUnsafe())))),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    },
    fork,
  };
};
let engine = makeEngine();
let scope;

const boot = async (ids) => {
  await engine.close();
  scope?.interruptUnsafe();
  running.clear();
  engine = makeEngine();
  registered = ids.flatMap((id) => loads.get(id) ?? []).map((definition) => [definition, engineWorkflow(definition)]);
  for (const id of loads.keys()) if (!ids.includes(id) && id < ids.at(-1)) loads.delete(id);
  if (registered.length === 0) return {};
  return new Promise((resolve) => {
    let main = Effect.andThen(Effect.sync(() => resolve({})), Effect.never);
    for (const [definition, workflow] of registered) main = Effect.provide(main, layerDefinition(definition, workflow));
    scope = Effect.runFork(provided(Effect.provideService(main, WorkflowEngine, engine.service)));
    scope.addObserver((exit) => resolve({ problem: exit._tag === "Failure" ? text(exit.cause.reasons?.[0]?.error ?? exit.cause.reasons?.[0]?.defect ?? exit.cause) : "" }));
  });
};

// Loading, as WorkflowRuntime.ts does it.
const isDefinition = (value) =>
  typeof value === "object" && value !== null && typeof value.name === "string" && typeof value.version === "number" &&
  typeof value.body === "function" && Array.isArray(value.triggers) && Array.isArray(value.resumeAfter) &&
  typeof value.asks === "object" && value.asks !== null;
const DEADLINE_MS = 20_000;
const evaluating = new AsyncLocalStorage();
const required = Module.createRequire(import.meta.url);
const importsOf = new Map();
registerHooks({
  resolve(specifier, context, next) {
    const load = context.parentURL?.startsWith("file:") ? /\?\d+$/.exec(context.parentURL)?.[0] : undefined;
    let resolved;
    try {
      resolved = next(specifier, context);
    } catch (error) {
      if (load !== undefined && /^\.{0,2}\//.test(specifier)) importsOf.get(load)?.add(fileURLToPath(new URL(specifier, context.parentURL)));
      throw error;
    }
    if (load === undefined || !resolved.url.startsWith("file:") || resolved.url.includes("?") || resolved.url.includes("/node_modules/")) return resolved;
    importsOf.get(load)?.add(fileURLToPath(resolved.url));
    return { ...resolved, url: resolved.url + load };
  },
});
const forget = (file) => {
  delete required.cache[file];
  try {
    delete required.cache[fs.realpathSync(file)];
  } catch {}
};
const { Duration: _d, Effect: _e, Option: _o, Schedule: _s, Schema: _c, ...t3 } = api;
Object.assign(globalThis, {
  T3: {
    ...t3,
    workflow: (...input) => {
      const current = evaluating.getStore();
      if (current === undefined || !current.open) throw new Error("T3.workflow was called after its file finished loading. Call it at the top of the file.");
      const definition = api.workflow(...input);
      current.registered.push(definition);
      return definition;
    },
  },
  Effect, Schema, Option, Duration, Schedule,
});
const evaluate = async (url, evaluation) => {
  const loaded = await evaluating.run(evaluation, () => import(url));
  const commonJs = "module.exports" in loaded;
  const exported =
    commonJs && typeof loaded.default === "object" && loaded.default !== null && !Array.isArray(loaded.default) && Object.keys(loaded.default).length === 0
      ? undefined
      : loaded.default;
  const listed = exported === undefined ? [] : Array.isArray(exported) ? exported : isDefinition(exported) ? [exported] : undefined;
  if (listed === undefined) throw new Error("The default export is not a workflow or a list of them. Call T3.workflow(…), or export what it returned.");
  return [...new Set([...evaluation.registered, ...listed])];
};
let loading = Promise.resolve();
const describe = (definition) => ({
  name: definition.name,
  version: definition.version,
  tag: engineTag(definition),
  resumeAfter: definition.resumeAfter.map((rest) => millis(rest)),
  onEnd: definition.onEnd !== undefined,
  asks: Object.entries(definition.asks).map(([kind, label]) => ({ kind, label })),
  triggers: definition.triggers.map(({ key, ...trigger }) =>
    trigger.schedule?.type === "interval" ? { ...trigger, every: Duration.format(Duration.millis(trigger.schedule.everyMs)) } : trigger,
  ),
});
/** The workflows of the file at `from`, or what is wrong with it as the file `name`. */
const load = async ({ from, name, id }) => {
  const imports = new Set();
  const evaluation = { registered: [], open: true };
  const before = loading;
  let free;
  loading = new Promise((resolve) => (free = resolve));
  await before;
  let cause;
  let timer;
  try {
    forget(from);
    importsOf.set(`?${id}`, imports);
    const late = new Promise((resolve) => (timer = setTimeout(resolve, DEADLINE_MS, undefined)));
    const definitions = await Promise.race([evaluate(`${pathToFileURL(from).href}?${id}`, evaluation), late]);
    if (definitions === undefined) cause = `It did not finish loading within ${DEADLINE_MS / 1000} seconds. Something at the top of the file waits for good.`;
    else if (!definitions.every(isDefinition)) cause = "Something it exports is not a workflow. Export only what `T3.workflow` returned.";
    else {
      loads.set(id, definitions);
      return { definitions: definitions.map(describe), helpers: [...imports].toSorted() };
    }
  } catch (error) {
    cause = error;
  } finally {
    clearTimeout(timer);
    evaluation.open = false;
    importsOf.delete(`?${id}`);
    forget(from);
    free();
  }
  const stack = cause instanceof Error ? (cause.stack ?? "") : "";
  const escaped = from.split("/").at(-1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const line = new RegExp(`(?:^|[\\\\/])${escaped}(?:\\?\\d+)?:(\\d+)`).exec(stack);
  return { problem: { message: text(cause), file: name, ...(line === null ? {} : { line: Number(line[1]) }) }, helpers: [...imports].toSorted() };
};

const run = (effect) => Effect.runPromise(effect);
const definitionOf = (tag) => registered.find(([definition]) => engineTag(definition) === tag);
const commands = {
  load,
  boot: ({ ids }) => boot(ids),
  encode: async ({ tag, input }) => run(encodedFor(definitionOf(tag)[0], input)),
  /** A hook's own key for a request: `{}` when it has none. */
  key: async ({ workflow, name, request }) => {
    try {
      const trigger = latest(workflow)[0].triggers.find((each) => each.kind === "webhook" && each.name === name);
      return { key: trigger.key?.(request) };
    } catch (error) {
      return { problem: text(error) };
    }
  },
  /** Whether a value fits a wait, as its question stamps it. */
  check: async ({ wait, value, sender, words }) => {
    const request = JSON.parse(wait.request_json ?? "null");
    const object = typeof value === "object" && value !== null && !Array.isArray(value);
    if (words && request !== null && object) {
      const problem = answerProblem(request, value);
      if (problem !== undefined) return { problem };
    }
    const answer =
      sender === null || !object
        ? undefined
        : answerStamped({ request: wait.request_json !== null, schemaJson: wait.schema_json }, value, sender);
    const sent = answer ?? value;
    const checked = await run(checkOutput(JSON.parse(wait.schema_json), JSON.stringify(sent)));
    return checked._tag === "Failure"
      ? { problem: `The value does not fit what ${wait.name} waits for. ${rejectionText(checked.failure)}` }
      : { value: sent };
  },
  /** The id a trigger's state is kept under: a saved one that spelled the same times otherwise stays. */
  keeps: async ({ ids, saved }) => ({
    ids: ids.map(({ workflow, id, schedule }) => {
      const prefix = `${workflow}/`;
      if (!schedule || saved.includes(prefix + id)) return prefix + id;
      return saved.filter((each) => each.startsWith(prefix) && currentScheduleId(each.slice(prefix.length)) === id).toSorted()[0] ?? prefix + id;
    }),
  }),
  /** What a schedule with a saved next time starts now (`start`), and its next time after that. */
  due: async ({ schedule, due }) => {
    const at = Date.now();
    const minutes = -new Date(at).getTimezoneOffset();
    const two = (n) => String(Math.trunc(Math.abs(n))).padStart(2, "0");
    const now = Schema.decodeUnknownSync(Schema.DateTimeZonedFromString)(
      `${new Date(at + minutes * 60_000).toISOString().slice(0, -1)}${minutes < 0 ? "-" : "+"}${two(minutes / 60)}:${two(minutes % 60)}[${Intl.DateTimeFormat().resolvedOptions().timeZone}]`,
    );
    const iso = (time) => (time === null ? null : new Date(time.epochMilliseconds).toISOString());
    const next = (after) => {
      const time = nextScheduledRunAt(schedule, now, after);
      if (time === null) return {};
      return Number.isNaN(new Date(time.epochMilliseconds).getTime()) ? { never: true } : { next: iso(time) };
    };
    if (due === null) return next();
    const dueAt = Schema.decodeUnknownSync(Schema.DateTimeUtcFromString)(due);
    if (at < dueAt.epochMilliseconds) return { early: true };
    if (!isMissedFixedTimeRun(schedule, dueAt, now)) return { start: due, ...next(dueAt) };
    const slot = currentFixedTimeSlot(schedule, now);
    return { ...(slot === null ? {} : { start: iso(slot) }), ...next() };
  },
  run: async ({ tag, runId }) => (engine.activate(tag, runId), {}),
  woken: async ({ runId, name, exit }) => (engine.woken(runId, name, exit), {}),
  interrupt: async ({ runId }) => (engine.interrupt(runId), {}),
  busy: async ({ runId }) => ({ busy: inFlight.busy(runId) }),
  /** Sees one turn of an agent step through, then tells the server how it ended. */
  watch: async ({ wait }) => {
    let watch;
    try {
      watch = Schema.decodeUnknownSync(Schema.toCodecJson(TurnWatch))(JSON.parse(wait.watch_json ?? "null"));
    } catch {
      return {};
    }
    const encode = Schema.encodeSync(Schema.toCodecJson(TurnEnd));
    engine.fork(
      settleTurn(watch).pipe(
        Effect.map(encode),
        Effect.catch((error) => Effect.succeed({ lost: text(error) })),
        Effect.flatMap((end) => ask("turnEnded", wait, { expired: false, value: end })),
        Effect.provideContext(stepReferences(store, wait.run_id, watch.agent.step)),
        Effect.provideService(WorkflowAgents, agents),
      ),
    ).addObserver(() => post({ call: "turnLeft", args: [wait.run_id, wait.name] }));
    return {};
  },
  /** A cancelled run's `onEnd`, once the steps it still had are over. */
  end: async ({ row }) => {
    const found = definitionOf(row.engine_tag);
    if (found?.[0].onEnd === undefined) return {};
    const [definition] = found;
    const work = Effect.gen(function* () {
      yield* inFlight.settled(row.run_id);
      const steps = yield* store.steps(row.run_id);
      if (steps.some((step) => step.name === END && step.status === "completed")) return;
      if (!(yield* store.cancelStopReady(row.run_id))) return;
      const cleanup = Schema.decodeUnknownEffect(Schema.toCodecJson(definition.payload))(JSON.parse(row.input_json ?? "null")).pipe(
        Effect.flatMap((input) => definition.onEnd(input, { id: row.run_id, outcome: "cancelled", reason: row.detail ?? undefined })),
        Effect.provideContext(forStep(store, keyValues, link, trackers, row.run_id, END)),
        Effect.matchCauseEffect({
          onSuccess: () => store.stepEnded(row.run_id, END, "completed", null),
          onFailure: (cause) => {
            const first = cause.reasons.find((reason) => reason._tag !== "Interrupt");
            return first === undefined ? Effect.interrupt : store.stepEnded(row.run_id, END, "failed", text(first._tag === "Die" ? first.defect : first.error));
          },
        }),
      );
      yield* Effect.uninterruptibleMask((restore) =>
        Effect.andThen(
          store.stepStarted(row.run_id, END, "step"),
          restore(cleanup).pipe(Effect.onInterrupt(() => store.stepCutOff(row.run_id, END))),
        ),
      );
    });
    return new Promise((resolve) => engine.fork(work).addObserver(() => resolve({})));
  },
};

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", async (line) => {
  const message = JSON.parse(line);
  if (message.do === undefined) return answered(message);
  try {
    post({ re: message.re, ok: await commands[message.do](message) });
  } catch (error) {
    post({ re: message.re, error: String(error?.stack ?? error) });
  }
}).on("close", () => process.exit(0));
process.on("unhandledRejection", (error) => console.error(error));
process.on("uncaughtException", (error) => console.error(error));
post({ ready: process.version });
