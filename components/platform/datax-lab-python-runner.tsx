'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

const PYODIDE_VERSION = '0.29.2'
const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/pyodide.js`
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`

const runnerDocument = `
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'"
  >
  <meta name="referrer" content="no-referrer">
  <script src="${PYODIDE_URL}"></script>
</head>
<body>
<script>
(function () {
  'use strict';

  var pyodide = null;
  var running = false;

  function send(type, text) {
    parent.postMessage({
      source: 'datax-python-runner',
      type: type,
      text: String(text == null ? '' : text).slice(0, 12000)
    }, '*');
  }

  async function initialize() {
    try {
      pyodide = await loadPyodide({ indexURL: '${PYODIDE_BASE}' });
      pyodide.setStdout({
        batched: function (text) { send('stdout', text); }
      });
      pyodide.setStderr({
        batched: function (text) { send('stderr', text); }
      });
      send('ready', 'Python is ready.');
    } catch (error) {
      send('runtime-error', error && error.message ? error.message : error);
    }
  }

  window.addEventListener('message', async function (event) {
    if (event.source !== parent || !event.data || running || !pyodide) return;

    var message = event.data;
    if (message.source !== 'datax-python-parent') return;
    if (message.type !== 'run' || typeof message.code !== 'string') return;

    running = true;
    try {
      var result = await pyodide.runPythonAsync(message.code);
      if (result !== undefined && result !== null) {
        send('result', result.toString());
        if (result && typeof result.destroy === 'function') result.destroy();
      }
      send('done', 'Execution finished.');
    } catch (error) {
      send('python-error', error && error.message ? error.message : error);
      send('done', 'Execution finished with an error.');
    } finally {
      running = false;
    }
  });

  initialize();
})();
</script>
</body>
</html>
`

type RunnerMessage = {
  source?: string
  type?: string
  text?: string
}

type DataXLabPythonRunnerProps = {
  code: string
  runRequest: number
}

const MAX_OUTPUT_LENGTH = 30000
const EXECUTION_TIMEOUT_MS = 15000

export default function DataXLabPythonRunner({
  code,
  runRequest,
}: DataXLabPythonRunnerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const lastRunRequestRef = useRef(0)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [runnerKey, setRunnerKey] = useState(0)
  const [ready, setReady] = useState(false)
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('Loading Python runtime…')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')

  const clearExecutionTimeout = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
  }, [])

  const resetRunner = useCallback((message = 'Restarting Python runtime…') => {
    clearExecutionTimeout()
    setRunnerKey((key) => key + 1)
    setReady(false)
    setRunning(false)
    setStatus(message)
    setOutput('')
    setError('')
  }, [clearExecutionTimeout])

  useEffect(() => {
    function handleMessage(event: MessageEvent<RunnerMessage>) {
      if (event.source !== iframeRef.current?.contentWindow) return

      const message = event.data
      if (!message || message.source !== 'datax-python-runner') return

      const text = typeof message.text === 'string'
        ? message.text.slice(0, 12000)
        : ''

      switch (message.type) {
        case 'ready':
          setReady(true)
          setStatus('Python is ready.')
          break
        case 'stdout':
          setOutput((previous) =>
            (previous + text + '\n').slice(-MAX_OUTPUT_LENGTH),
          )
          break
        case 'stderr':
        case 'python-error':
        case 'runtime-error':
          setError((previous) =>
            (previous ? previous + '\n' : '') + text,
          )
          if (message.type === 'runtime-error') {
            setReady(false)
            setStatus('Python runtime failed to load.')
          }
          break
        case 'result':
          setOutput((previous) =>
            (previous + (previous ? '\n' : '') + text).slice(-MAX_OUTPUT_LENGTH),
          )
          break
        case 'done':
          clearExecutionTimeout()
          setRunning(false)
          setStatus(text || 'Execution finished.')
          break
      }
    }

    window.addEventListener('message', handleMessage)
    return () => {
      window.removeEventListener('message', handleMessage)
      clearExecutionTimeout()
    }
  }, [clearExecutionTimeout])

  const runCode = useCallback(() => {
    if (!ready || running) return

    clearExecutionTimeout()
    setOutput('')
    setError('')
    setRunning(true)
    setStatus('Running Python…')

    iframeRef.current?.contentWindow?.postMessage({
      source: 'datax-python-parent',
      type: 'run',
      code,
    }, '*')

    timeoutRef.current = setTimeout(() => {
      resetRunner('Execution timed out. Restarting Python runtime…')
      setError('Execution exceeded 15 seconds. The runner iframe was replaced.')
    }, EXECUTION_TIMEOUT_MS)
  }, [code, ready, running, clearExecutionTimeout, resetRunner])

  useEffect(() => {
    if (runRequest > lastRunRequestRef.current && ready && !running) {
      lastRunRequestRef.current = runRequest
      runCode()
    }
  }, [runRequest, ready, running, runCode])

  useEffect(() => {
    return () => clearExecutionTimeout()
  }, [clearExecutionTimeout])

  return (
    <section
      aria-label="Python code runner"
      style={{
        marginTop: 20,
        padding: 20,
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        border: '1px solid var(--border, #d1d5db)',
        borderRadius: 12,
        display: 'grid',
        gap: 16,
      }}
    >
      <div>
        <h3 style={{ margin: 0 }}>Python console</h3>
        <p role="status" aria-live="polite" style={{ margin: '6px 0 0' }}>
          {status}
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <button
          type="button"
          onClick={runCode}
          disabled={!ready || running}
          style={{ minHeight: 42, padding: '10px 16px', borderRadius: 8, cursor: 'pointer' }}
        >
          Run Python
        </button>
        <button
          type="button"
          onClick={() => resetRunner('Stopping Python and restarting the runtime…')}
          disabled={!running && !ready}
        >
          Stop
        </button>
        <button
          type="button"
          onClick={() => resetRunner()}
          style={{ minHeight: 42, padding: '10px 16px', borderRadius: 8, cursor: 'pointer' }}
        >
          Reset runtime
        </button>
      </div>

      <div>
        <strong>Output</strong>
        <pre
          aria-label="Python output"
          style={{
            minHeight: 150,
            maxHeight: 420,
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            padding: 12,
            borderRadius: 6,
            background: 'var(--muted, #f3f4f6)',
            color: 'var(--foreground, #111827)',
          }}
        >
          {output || 'Your Python output will appear here.'}
        </pre>
      </div>

      {error ? (
        <div role="alert">
          <strong>Errors</strong>
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              color: 'var(--destructive, #b91c1c)',
            }}
          >
            {error}
          </pre>
        </div>
      ) : null}

      <iframe
        key={runnerKey}
        ref={iframeRef}
        title="Isolated Python execution runtime"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={runnerDocument}
        style={{ display: 'none' }}
      />
    </section>
  )
}
