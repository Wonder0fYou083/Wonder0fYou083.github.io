// The page reads without any script. This file only runs the matrix benchmark and draws how each loop order reads memory.
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s) => document.querySelector(s);

  /* ---------- how each loop order reads matrix b ---------- */
  const N = 12;
  const walkers = [...document.querySelectorAll('.walk-c')].map((canvas) => {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = 480 * dpr;
    canvas.height = 560 * dpr;
    ctx.scale(dpr, dpr);
    return { canvas, ctx, order: canvas.dataset.order, t: 0, rate: 34, visible: false };
  });
  // i-j-k walks down a column of b; i-k-j walks along a row.
  const cellAt = (order, t) => {
    const a = Math.floor(t / N) % N;
    const b = Math.floor(t) % N;
    return order === 'ijk' ? { row: b, col: a } : { row: a, col: b };
  };
  function drawWalker(w) {
    const { ctx, order } = w;
    const size = 480, gap = 4, cell = (size - gap * (N - 1)) / N;
    const base = '#2c2c2e', lit = order === 'ijk' ? [161, 161, 166] : [41, 151, 255];
    const stripY = 500, stripH = 44, slot = size / (N * N);
    const trail = new Map();
    const LEN = 30;
    for (let k = 0; k < LEN; k++) {
      const c = cellAt(order, Math.max(0, w.t - k));
      const i = c.row * N + c.col;
      if (!trail.has(i)) trail.set(i, 1 - k / LEN);
    }
    const tint = (a) => `rgba(${lit[0]},${lit[1]},${lit[2]},${(0.18 + 0.82 * a).toFixed(3)})`;
    ctx.clearRect(0, 0, size, 560);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const a = trail.get(r * N + c);
        ctx.fillStyle = a ? tint(a) : base;
        ctx.fillRect(c * (cell + gap), r * (cell + gap), cell, cell);
      }
    }
    // The strip is the same matrix as it sits in memory, row after row.
    ctx.fillStyle = base;
    ctx.fillRect(0, stripY, size, stripH);
    trail.forEach((a, i) => {
      ctx.fillStyle = tint(a);
      ctx.fillRect(i * slot, stripY, Math.max(slot, 2), stripH);
    });
    const head = cellAt(order, w.t);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(head.col * (cell + gap), head.row * (cell + gap), cell, cell);
    ctx.fillRect((head.row * N + head.col) * slot, stripY, Math.max(slot, 2), stripH);
  }

  if (reduced || !('IntersectionObserver' in window)) {
    walkers.forEach((w) => { w.t = N * 2 + 6; drawWalker(w); });
  } else {
    let frame = 0, last = 0;
    const tick = (now) => {
      frame = 0;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      let any = false;
      for (const w of walkers) {
        if (!w.visible) continue;
        any = true;
        w.t += w.rate * dt;
        drawWalker(w);
      }
      if (any && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (frame || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const w = walkers.find((x) => x.canvas === e.target);
        if (w) w.visible = e.isIntersecting;
      });
      wake();
    });
    walkers.forEach((w) => { drawWalker(w); io.observe(w.canvas); });
    document.addEventListener('visibilitychange', wake);
  }

  /* ---------- the benchmark: really runs, on this device ---------- */
  const run = $('#bench-run');
  if (!run) return;

  const SIZE = 512;
  const PASSES = 3;
  const QUESTION = 'How much faster is i‑k‑j?';
  const big = $('#bench-big');
  const sub = $('#bench-sub');
  const note = $('#bench-note');
  const bars = { ijk: $('#bar-ijk'), ikj: $('#bar-ikj') };
  const times = { ijk: $('#time-ijk'), ikj: $('#time-ikj') };

  // An inline worker keeps the page responsive and also works when opened from file://.
  const workerSource = `
    self.onmessage = (event) => {
      const { n, passes } = event.data;
      const a = new Float32Array(n * n), b = new Float32Array(n * n);
      const c = new Float32Array(n * n), check = new Float32Array(n * n);
      for (let i = 0; i < n * n; i++) { a[i] = Math.random() - 0.5; b[i] = Math.random() - 0.5; }

      const ijk = (out) => {
        out.fill(0);
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++)
            for (let k = 0; k < n; k++)
              out[i * n + j] += a[i * n + k] * b[k * n + j];
      };
      const ikj = (out) => {
        out.fill(0);
        for (let i = 0; i < n; i++)
          for (let k = 0; k < n; k++)
            for (let j = 0; j < n; j++)
              out[i * n + j] += a[i * n + k] * b[k * n + j];
      };

      const best = { ijk: Infinity, ikj: Infinity };
      for (let pass = 1; pass <= passes; pass++) {
        for (const [name, fn, out] of [['ijk', ijk, check], ['ikj', ikj, c]]) {
          self.postMessage({ type: 'start', name, pass });
          const t0 = performance.now();
          fn(out);
          best[name] = Math.min(best[name], performance.now() - t0);
          self.postMessage({ type: 'lap', best });
        }
      }
      let identical = true;
      for (let i = 0; i < n * n; i++) if (c[i] !== check[i]) { identical = false; break; }
      self.postMessage({ type: 'done', best, identical });
    };
  `;

  const label = { ijk: 'i‑j‑k', ikj: 'i‑k‑j' };
  const fmt = (ms) => (ms === Infinity ? 'Running' : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);

  function drawBars(best) {
    const known = [best.ijk, best.ikj].filter((v) => v !== Infinity);
    const top = known.length ? Math.max(...known) : 1;
    for (const name of ['ijk', 'ikj']) {
      times[name].textContent = fmt(best[name]);
      bars[name].style.transform = best[name] === Infinity ? 'scaleX(0)' : `scaleX(${(best[name] / top).toFixed(4)})`;
    }
  }

  run.hidden = false;
  run.addEventListener('click', () => {
    let worker;
    const fail = () => {
      if (worker) worker.terminate();
      big.classList.remove('is-result');
      big.textContent = QUESTION;
      sub.textContent = "This browser couldn't run the benchmark.";
      run.disabled = false;
      run.textContent = 'Try again';
    };
    try {
      worker = new Worker(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })));
    } catch (error) {
      fail();
      return;
    }

    run.disabled = true;
    run.textContent = 'Running';
    big.classList.remove('is-result');
    big.textContent = 'Measuring…';
    sub.textContent = `Running ${PASSES} passes of each order on this device.`;
    drawBars({ ijk: Infinity, ikj: Infinity });

    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.type === 'start') {
        sub.textContent = `Pass ${data.pass} of ${PASSES}: ${label[data.name]}`;
      } else if (data.type === 'lap') {
        drawBars(data.best);
      } else if (data.type === 'done') {
        worker.terminate();
        const ratio = data.best.ijk / data.best.ikj;
        drawBars(data.best);
        big.classList.add('is-result');
        big.textContent = `${ratio.toFixed(1)}×`;
        sub.textContent = ratio >= 1.05
          ? 'faster, measured just now on this device.'
          : 'No real difference on this device, measured just now.';
        note.textContent = `512 × 512 floats, best of ${PASSES}.${data.identical ? ' Both orders gave identical results.' : ''} This ran in JavaScript in your browser; the repo itself is C.`;
        // The grid for the faster order now moves faster by the measured ratio.
        const fast = walkers.find((w) => w.order === 'ikj');
        if (fast && ratio >= 1) fast.rate = 34 * ratio;
        run.disabled = false;
        run.textContent = 'Run again';
      }
    };
    worker.postMessage({ n: SIZE, passes: PASSES });
  });
})();
