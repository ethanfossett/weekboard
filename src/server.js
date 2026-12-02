import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { context, errorView, routes } from './routes.js';
import { demoToday, seedDemo } from './demo.js';
import { openWeekboard } from './weekboard.js';
import { NotFound, ValidationError, todayFrom } from './values.js';

const style = readFileSync(new URL('../assets/app.css', import.meta.url));
const localHost = /^(127\.0\.0\.1|localhost)(?::\d{1,5})?$/i;
const smallBody = 8192;

async function readForm(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') {
    request.resume();
    throw new ValidationError('Send this action from a Weekboard form.');
  }
  if (Number(request.headers['content-length']) > smallBody) {
    request.resume();
    throw new ValidationError('This form is too large.');
  }
  let size = 0;
  const chunks = [];
  for await (const part of request.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > smallBody) {
      request.resume();
      throw new ValidationError('This form is too large.');
    }
    chunks.push(part);
  }
  const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  const entries = Object.create(null);
  for (const [key, value] of params) {
    if (Object.hasOwn(entries, key)) throw new ValidationError('A form field was submitted twice.');
    entries[key] = value;
  }
  return entries;
}

function sendHtml(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

export function createWeekboardServer({ filename = ':memory:', demo = false, clock = () => new Date(),
  onError = error => console.error(error) } = {}) {
  const store = openWeekboard(filename);
  if (demo) seedDemo(store);
  const matchRoute = routes(store);
  const server = createServer(async (request, response) => {
    let path = '/';
    try {
      const host = request.headers.host ?? '';
      if (!localHost.test(host)) throw new ValidationError('Use the local Weekboard address.');
      const origin = 'http://' + host;
      const url = new URL(request.url, origin);
      if (url.origin !== origin) throw new ValidationError('Use the local Weekboard address.');
      path = url.pathname;
      if (request.method === 'GET' && path === '/assets/app.css') {
        response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
        return response.end(style);
      }
      const route = matchRoute(request.method, path);
      if (!route) throw new NotFound('That page or action is unavailable.');
      if (request.method === 'POST' && request.headers.origin !== origin) {
        request.resume();
        return sendHtml(response, 403, errorView(path, demo, 403, 'Submit this action from a local Weekboard page.'));
      }
      const fields = request.method === 'POST' ? await readForm(request) : undefined;
      const today = demo ? demoToday : todayFrom(clock);
      const result = route(context(url, today, demo, fields));
      if (result.location) return response.writeHead(303, { Location: result.location, 'Cache-Control': 'no-store' }).end();
      return sendHtml(response, 200, result.content);
    } catch (error) {
      const status = error.status ?? 500;
      if (status === 500) onError(error);
      return sendHtml(response, status, errorView(path, demo, status,
        status === 500 ? 'The app could not complete this request.' : error.message));
    }
  });
  server.once('close', () => store.close());
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const demo = process.argv.includes('--demo');
  const directory = demo ? mkdtempSync(join(tmpdir(), 'weekboard-demo-')) : null;
  const file = demo ? join(directory, 'demo.sqlite') : resolve(process.env.WEEKBOARD_DB ?? 'data/weekboard.sqlite');
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Choose a valid PORT.');
  if (directory) process.once('exit', () => rmSync(directory, { recursive: true, force: true }));
  process.umask(0o077);
  const server = createWeekboardServer({ filename: file, demo });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => process.exit()));
  server.listen(port, '127.0.0.1', () => {
    console.log('Weekboard is available at http://127.0.0.1:' + server.address().port + '/week');
  });
}
