// Stops your running Codespace when DroidPocket closes or becomes idle (POST /api/stop?key=SECRET).
import { runCodespaceLifecycle } from './codespace.js';

export default async function handler(req, res) {
  return runCodespaceLifecycle(req, res, 'stop');
}
