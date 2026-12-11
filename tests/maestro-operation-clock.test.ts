import test from "node:test";
import assert from "node:assert/strict";
import { createMaestroOperationClock, getMaestroOperationClock } from "../src/lib/maestro-query-execution-clock";

test("operation clock is independently addressable and accumulates server execution time", () => {
  const clock = createMaestroOperationClock();
  assert.equal(getMaestroOperationClock(clock.id), clock);
  assert.equal(clock.getElapsedMs(), 0);
  clock.start();
  assert.equal(clock.isRunning(), true);
  clock.complete(125);
  assert.equal(clock.isRunning(), false);
  assert.equal(clock.getElapsedMs(), 125);
});

test("operation clock aggregates concurrent request waves without stopping at the first completion", () => {
  const clock = createMaestroOperationClock();
  clock.start();
  clock.start();
  clock.complete(40);
  assert.equal(clock.isRunning(), true);
  clock.complete(65);
  assert.equal(clock.isRunning(), false);
  assert.equal(clock.getElapsedMs(), 65);
  clock.start();
  clock.complete(25);
  assert.equal(clock.getElapsedMs(), 90);
});

test("operation clock pause, resume, stop, and reset have explicit lifecycle semantics", () => {
  const clock = createMaestroOperationClock();
  clock.start();
  clock.pause();
  assert.equal(clock.isRunning(), false);
  const pausedElapsed = clock.getElapsedMs();
  clock.resume();
  assert.equal(clock.isRunning(), true);
  clock.stop();
  assert.equal(clock.isRunning(), false);
  assert.ok(clock.getElapsedMs() >= pausedElapsed);
  clock.reset();
  assert.equal(clock.getElapsedMs(), 0);
  assert.equal(clock.isRunning(), false);
});

test("disposed operation clocks release their registry entry and listeners", () => {
  const clock = createMaestroOperationClock();
  const id = clock.id;
  let notifications = 0;
  clock.subscribe(() => { notifications++; });
  assert.equal(getMaestroOperationClock(id), clock);
  clock.start();
  clock.dispose();
  assert.equal(getMaestroOperationClock(id), null);
  assert.equal(clock.isRunning(), false);
  const before = notifications;
  clock.start();
  assert.equal(clock.isRunning(), false);
  assert.equal(notifications, before);
});
