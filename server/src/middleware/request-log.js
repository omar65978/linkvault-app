/**
 * middleware/request-log.js — the two logging lines the brief asks for.
 *
 *   "Every incoming request should be logged with the HTTP method, path, and
 *    query parameters"
 *   "Every response should be logged with the status code and time taken in
 *    milliseconds"
 *
 * The elapsed time is measured until the response actually finishes writing
 * (`finish` event), so slow clients and large bodies are included, and the line
 * is emitted even when the handler throws.
 */
import logger from '../logger.js';

export function requestLog(req, res, next) {
  const started = process.hrtime.bigint();

  // Request line: method, path, query parameters.
  logger.request(req);

  const finish = () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    logger.response(req, res, Math.round(ms * 100) / 100);
  };

  res.once('finish', finish);
  res.once('close', () => {
    // Aborted connections never emit `finish`; make sure they are still logged.
    if (!res.writableEnded) finish();
  });

  next();
}

export default requestLog;
