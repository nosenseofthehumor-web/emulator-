// Starts your stopped Codespace when DroidPocket opens (GET/POST /api/wake?key=SECRET).
import { runCodespaceLifecycle } from './codespace.js';

export default async function handler(req, res) {
  return runCodespaceLifecycle(req, res, 'start');
}
