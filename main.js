(() => {
  const canvas = document.getElementById('game');
  const ui = document.getElementById('ui');
  const ctx = canvas.getContext('2d');

  const W = canvas.width;
  const H = canvas.height;

  // Game state
  const State = {
    Title: 'title',
    Playing: 'playing',
    GameOver: 'gameover',
    Cleared: 'cleared',
    Transition: 'transition',
  };

  let game = null;
  // BGM / SFX
  const bgm = new Audio('sounds/bgm1.mp3');
  bgm.loop = true;
  bgm.volume = 0.4;
  const sfxStop = new Audio('sounds/stop.mp3');
  const sfxKnock = new Audio('sounds/knock.mp3');
  const sfxPico = new Audio('sounds/pico.mp3');

  function ensureBgm() {
    if (bgm.__started) return;
    bgm.__started = true;
    bgm.play().catch(() => {
      bgm.__started = false; // retry on next gesture
    });
  }

  function playStopSfx() {
    try { sfxStop.currentTime = 0; sfxStop.play(); } catch (_) {}
  }

  function resetGame(levelParam) {
    const level = levelParam ?? (game?.level ?? 1);
    const groundY = H - 80; // ground baseline
    const player = {
      x: 80,
      y: groundY - 48,
      w: 36,
      h: 48,
      vx: 0,
      vy: 0,
      speed: 3.2,
      onGround: true,
      hasChoco: false,
      hurt: false,
      runAnim: 0,
      jumpsLeft: 2,
      prevX: 80,
      prevY: groundY - 40,
    };

    const camera = { x: 0 };

    // World setup
    const levelLen = (LevelDefs[level]?.length ?? 3200);
    const goal = { x: levelLen, y: groundY - 60, w: 36, h: 60 };
    // Spawn multiple chocolates that hover near terrain (retro collectible)
    const chocolates = [];
    const chBaseW = 28, chBaseH = 24;
    for (let x = 380; x < goal.x - 420; ) {
      const gap = randRange(260, 520);
      x += gap;
      const baseY = groundY - 40; // initial, will be adjusted to surface
      chocolates.push({
        x, y: baseY, baseY, w: chBaseW, h: chBaseH,
        taken: false,
        amp: randRange(2, 6),
        osc: randRange(4, 9) / 100,
        phase: randRange(0, 628) / 100,
        hover: randRange(18, 40),
      });
    }

    // Place obstacles only after chocolate position to fit the theme
    const obstacles = [];
    const dif = game?.difficulty ? Difficulties[game.difficulty] : Difficulties.normal;
    const startX = 700;
    const endX = goal.x - 300; // leave space near the door
    for (let x = startX; x < endX; ) {
      const gap = randRange(dif.gapMin, dif.gapMax) + randRange(80, 180);
      x += gap;
      const r = Math.random();
      if (r < dif.movingRatio) {
        const w = randRange(26, 36);
        const h = randRange(30, 70);
        const baseY = groundY - h - randRange(0, 30);
        obstacles.push({ type: 'moving', x, y: baseY, baseY, w, h, amp: randRange(8, 24), speed: randRange(8, 14) / 100, phase: randRange(0, 628) / 100, sprite: randRange(0,2) });
      } else if (r < dif.movingRatio + dif.spikeRatio) {
        const w = randRange(26, 40);
        const h = randRange(26, 50);
        obstacles.push({ type: 'spike', x, y: groundY - h, w, h, sprite: randRange(0,2) });
      } else {
        const tall = Math.random() < dif.tallRatio;
        const w = randRange(28, 44);
        const h = tall ? randRange(70, 120) : randRange(30, 60);
        obstacles.push({ type: 'block', x, y: groundY - h, w, h, sprite: randRange(0,2) });
      }
    }

    // Exclude objects near the door
    const DOOR_EXCLUDE = 280;
    const doorLeft = goal.x - DOOR_EXCLUDE;
    const doorRight = goal.x + goal.w + DOOR_EXCLUDE;
    const obstaclesFiltered = obstacles.filter(o => o.x + o.w < doorLeft || o.x > doorRight);
    const chocolatesFiltered = chocolates.filter(c => c.x + c.w < doorLeft || c.x > doorRight);

    game = {
      state: State.Title,
      t: 0,
      groundY,
      player,
      camera,
      chocolates: chocolatesFiltered,
      goal,
      obstacles: obstaclesFiltered,
      inputs: createInputs(),
      msg: '',
      pickedAt: 0,
      score: 0,
      bestTime: loadBestTime(),
      difficulty: game?.difficulty ?? 'normal',
      paused: false,
      level,
      uiHover: null,
      uiPressed: null,
      chocoCount: game?.chocoCount ?? 0,
      startX: 20,
      iris: { active: false, start: 0, duration: 60 },
      waitForEnter: false,
    };
  }

  function createInputs() {
    return {
      left: false,
      right: false,
      up: false,
      jump: false,
      jumpPressed: false,
      startPressed: false,
      pausePressed: false,
      dash: false,
      any: false,
    };
  }

  function randRange(a, b) {
    return Math.floor(Math.random() * (b - a + 1)) + a;
  }

  // Input handling
  const keymap = {
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'jump',
    Space: 'jump',
    KeyW: 'jump',
    KeyA: 'left',
    KeyD: 'right',
    ShiftLeft: 'dash',
    ShiftRight: 'dash',
    Enter: 'start',
    KeyP: 'pause',
    Escape: 'pause',
    Digit1: 'diff1',
    Digit2: 'diff2',
    Digit3: 'diff3',
  };

  window.addEventListener('keydown', (e) => {
    const k = keymap[e.code];
    if (!k) return;
    if (k === 'diff1' || k === 'diff2' || k === 'diff3') {
      const d = k === 'diff1' ? 'easy' : k === 'diff2' ? 'normal' : 'hard';
      game.difficulty = d;
      flashToast(`難易度: ${d.toUpperCase()}`);
      return;
    }
    game.inputs[k] = true;
    if (k === 'jump') game.inputs.jumpPressed = true;
    if (k === 'start') game.inputs.startPressed = true;
    if (k === 'pause') game.inputs.pausePressed = true;
    game.inputs.any = true;
    // prevent scrolling on space/arrow
    if (["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.code)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', (e) => {
    const k = keymap[e.code];
    if (!k) return;
    game.inputs[k] = false;
  });

  // Pointer interactions (title hover/press + gameplay jump)
  function eventPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / rect.width;
    const sy = canvas.height / rect.height;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }

  canvas.addEventListener('pointermove', (e) => {
    const pt = eventPoint(e);
    game.uiHover = pt;
  });

  canvas.addEventListener('pointerdown', (e) => {
    const pt = eventPoint(e);
    game.uiHover = pt;
    if (game.state === State.Title) {
      const uiRects = titleUIRects();
      if (ptInRect(pt, uiRects.startRect)) game.uiPressed = 'start';
      else if (ptInRect(pt, uiRects.diffRects.easy)) game.uiPressed = 'easy';
      else if (ptInRect(pt, uiRects.diffRects.normal)) game.uiPressed = 'normal';
      else if (ptInRect(pt, uiRects.diffRects.hard)) game.uiPressed = 'hard';
    }
    // Gameplay tap-to-jump
    game.inputs.jump = true;
    game.inputs.jumpPressed = true;
    game.inputs.any = true;
  });

  canvas.addEventListener('pointerup', (e) => {
    const pt = eventPoint(e);
    if (game.state === State.Title && game.uiPressed) {
      const uiRects = titleUIRects();
      if (game.uiPressed === 'start' && ptInRect(pt, uiRects.startRect)) {
        game.inputs.startPressed = true;
      } else if (['easy','normal','hard'].includes(game.uiPressed)) {
        const map = { easy: uiRects.diffRects.easy, normal: uiRects.diffRects.normal, hard: uiRects.diffRects.hard };
        if (ptInRect(pt, map[game.uiPressed])) game.difficulty = game.uiPressed;
      }
    }
    game.uiPressed = null;
    game.inputs.jump = false;
  });
  canvas.addEventListener('pointerup', () => {
    game.inputs.jump = false;
  });

  function start() {
    resetGame();
    requestAnimationFrame(loop);
  }

  function loop(ts) {
    update();
    draw();
    requestAnimationFrame(loop);
  }

  function update() {
    const g = game;
    g.t++;

    switch (g.state) {
      case State.Title:
        ui.innerHTML = '';
        drawTitle();
        if (g.inputs.startPressed) {
          g.inputs.startPressed = false;
          g.state = State.Playing;
          g.uiHover = null;
          g.uiPressed = null;
          ensureBgm();
          const dif = Difficulties[g.difficulty];
          g.player.speed = 3.2 * dif.playerSpeedMul;
        }
        return; // skip physics until started
      case State.GameOver:
      case State.Cleared:
      case State.Transition:
        return;
    }

    // Pause toggle
    if (g.inputs.pausePressed) {
      g.inputs.pausePressed = false;
      if (!g.paused) {
        g.paused = true;
        try { bgm.pause(); } catch (_) {}
        playStopSfx();
        return; // freeze state but still draw
      } else {
        g.paused = false;
        playStopSfx();
        ensureBgm();
        try { bgm.play(); } catch (_) {}
      }
    }
    if (g.paused) return;

    const p = g.player;

    // Require Space key to start moving on next stage
    if (g.waitForEnter) {
      if (g.inputs.jumpPressed) { // Space/Up/W are mapped to jump; Space is primary
        g.inputs.jumpPressed = false;
        g.inputs.jump = false;
        g.waitForEnter = false;
      } else {
        // draw world but skip physics
        return;
      }
    }

    // Auto-run right; allow subtle control
    const targetSpeed = p.hasChoco ? p.speed * 1.2 : p.speed;
    const moveDir = (g.inputs.right ? 1 : 0) - (g.inputs.left ? 1 : 0);
    const dashMul = g.inputs.dash ? Difficulties[g.difficulty].dashMul : 1.0;
    const desiredVx = (1.0 + 0.5 * moveDir) * targetSpeed * dashMul;
    // Retro: immediate velocity (no smoothing) and integer quantization
    p.vx = Math.round(desiredVx);

    // Gravity + jump
    const GRAV = 1.0;
    const JUMP_V = -12.0;
    p.vy += GRAV;
    p.vy = Math.round(p.vy);
    if (g.inputs.jumpPressed && p.jumpsLeft > 0) {
      p.vy = JUMP_V;
      p.onGround = false;
      p.jumpsLeft--;
    }

    // Integrate
    p.prevX = p.x;
    p.prevY = p.y;
    p.x += p.vx;
    p.y += p.vy;
    // Retro: snap to integer pixels
    p.x = Math.round(p.x);
    p.y = Math.round(p.y);

    // Ground collision
    if (p.y + p.h >= g.groundY) {
      p.y = g.groundY - p.h;
      p.vy = 0;
      p.onGround = true;
      p.jumpsLeft = 2;
    }

    // World bounds (left)
    if (p.x < 20) p.x = 20;

    // Camera follows player
    const camTarget = Math.max(0, p.x - W * 0.35);
    // Stop horizontal scroll once the door is revealed on the right edge
    const maxCam = Math.max(0, g.goal.x + g.goal.w - W + 32);
    const follow = Math.min(camTarget, maxCam);
    g.camera.x += (follow - g.camera.x) * 0.1;
    g.camera.x = Math.round(Math.min(g.camera.x, maxCam));

    // Chocolates update + pickup (hover near terrain)
    for (const c of g.chocolates) {
      if (c.taken) continue;
      const surface = surfaceYAt(g, c.x);
      const targetY = surface - c.h - c.hover;
      c.y += (targetY - c.y) * 0.15;
      c.y += Math.sin((g.t + c.phase) * c.osc) * (1.2 + c.amp * 0.1);
      c.y = Math.round(c.y);
      if (aabb(p, c)) {
        c.taken = true;
        g.chocoCount++;
        try { sfxPico.currentTime = 0; sfxPico.play(); } catch (_) {}
        if (!p.hasChoco) { p.hasChoco = true; g.pickedAt = g.t; }
        // no toast text at bottom after pickup
      }
    }

    // Obstacles: solid platforms (no death)
    for (const o of g.obstacles) {
      if (o.type === 'moving') {
        o.y = o.baseY + Math.sin((g.t + o.phase) * o.speed) * o.amp;
      }
      if (!aabb(p, o)) continue;
      resolveCollisionPlatform(p, o);
    }

    // Reach goal (only valid with chocolate) -> start iris-out transition
    if (p.hasChoco && aabb(p, g.goal)) {
      if (!g.iris.active) {
        g.state = State.Transition;
        g.iris.active = true;
        g.iris.start = g.t;
        try {
          sfxKnock.currentTime = 0; sfxKnock.play();
          setTimeout(()=>{ try { sfxKnock.currentTime = 0; sfxKnock.play(); } catch(_){} }, 220);
        } catch(_) {}
        // Auto-advance after iris
        setTimeout(() => {
          advanceAfterIris();
        }, (g.iris.duration + 10) * (1000/60));
      }
    }

    // Score: distance moved after pickup
    if (p.hasChoco) {
      game.score += Math.max(0, p.x - p.prevX);
    }

    // reset edge
    g.inputs.jumpPressed = false;
    g.inputs.pausePressed = false;
  }

  function setupRetry() {
    window.addEventListener('keydown', handleRetryOnce, { once: true });
    canvas.addEventListener('pointerdown', handleRetryOnce, { once: true });
  }

  function handleRetryOnce() {
    if (game.state === State.Cleared) {
      if (game.level < 3) {
        game.level += 1;
        resetGame(game.level);
        game.state = State.Playing;
        ensureBgm();
        const dif = Difficulties[game.difficulty];
        game.player.speed = 3.2 * dif.playerSpeedMul;
        return;
      } else {
        game.level = 1;
        resetGame(game.level);
        game.state = State.Title;
        return;
      }
    }
    resetGame(game.level);
    game.state = State.Playing;
  }

  function aabb(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  // Forgiving collision
  function aabbSoft(a, b, padX = 6, padY = 6) {
    const ax = a.x + padX, ay = a.y + padY, aw = a.w - padX * 2, ah = a.h - padY * 2;
    const bx = b.x + padX, by = b.y + padY, bw = b.w - padX * 2, bh = b.h - padY * 2;
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  // Solid resolution for platforms/blocks using previous position
  function resolveCollisionPlatform(p, o) {
    const prevBottom = p.prevY + p.h;
    const prevTop = p.prevY;
    const prevRight = p.prevX + p.w;
    const prevLeft = p.prevX;

    const oTop = o.y;
    const oBottom = o.y + o.h;
    const oLeft = o.x;
    const oRight = o.x + o.w;

    const bottom = p.y + p.h;
    const top = p.y;
    const right = p.x + p.w;
    const left = p.x;

    if (prevBottom <= oTop && bottom > oTop) {
      // land on top
      p.y = oTop - p.h;
      p.vy = 0;
      p.onGround = true;
      p.jumpsLeft = 2;
      return;
    }
    if (prevTop >= oBottom && top < oBottom) {
      // hit from below
      p.y = oBottom;
      if (p.vy < 0) p.vy = 0;
      return;
    }
    if (prevRight <= oLeft && right > oLeft) {
      // from left
      p.x = oLeft - p.w;
      if (p.vx > 0) p.vx = 0;
      return;
    }
    if (prevLeft >= oRight && left < oRight) {
      // from right
      p.x = oRight;
      if (p.vx < 0) p.vx = 0;
      return;
    }
  }

  function draw() {
    const g = game;
    if (g.state === State.Title) return; // already drawn in drawTitle

    // Clear
    ctx.clearRect(0, 0, W, H);
    drawBackground(g);

    // World transform (camera)
    ctx.save();
    ctx.translate(-g.camera.x, 0);

    drawGround(g);
    drawChocolates(g);
    drawGoal(g);
    drawObstacles(g);
    drawPlayer(g);
    drawDashFx(g);

    ctx.restore();

    drawHUD(g);
    // Iris-out overlay during transition
    if (g.iris?.active) {
      drawIrisOut(g);
    }
    if (g.paused) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e6e9ef';
      ctx.textAlign = 'center';
      ctx.font = "700 64px 'Shlop', system-ui, sans-serif";
      ctx.fillText('Pause', W/2, H/2 - 8);
      ctx.font = "32px 'Shlop', system-ui, sans-serif";
      ctx.fillText('Press P to return', W/2, H/2 + 36);
    }
  }

  function drawTitle() {
    const g = game;
    ctx.clearRect(0, 0, W, H);
    drawBackground(g);
    // Vignette overlay for richness
    const grad = ctx.createRadialGradient(W/2, H/2, Math.min(W,H)/3, W/2, H/2, Math.max(W,H)/1.1);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Title text and panel (taller to fit buttons)
    const panelX = 120, panelY = 60, panelW = W - 240, panelH = 360;
    ctx.fillStyle = 'rgba(8,10,16,0.78)';
    ctx.fillRect(panelX, panelY, panelW, panelH);
    // Decorative gradient border
    const borderGrad = ctx.createLinearGradient(panelX, panelY, panelX, panelY + panelH);
    borderGrad.addColorStop(0, 'rgba(230,233,239,0.7)');
    borderGrad.addColorStop(1, 'rgba(108,194,122,0.6)');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 5;
    ctx.strokeRect(panelX, panelY, panelW, panelH);

    // Fancy gradient title
    const titleGrad = ctx.createLinearGradient(0, 0, 0, 200);
    titleGrad.addColorStop(0, '#e6e9ef');
    titleGrad.addColorStop(1, '#a7f5c1');
    ctx.fillStyle = titleGrad;
    ctx.textAlign = 'center';
    ctx.font = "900 64px 'Shlop', system-ui, sans-serif";
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 12;
    ctx.fillText('Run for Chocolate!', W / 2, 128);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e6e9ef';
    // Japanese tagline: keep readable size but with Nemuke for Japanese glyphs
    ctx.font = "22px 'NemukeMedium', 'Shlop', system-ui, sans-serif";
    ctx.fillText('チョコをゲットしてゴールまで逃げ切れ！', W / 2, 168);
    // Operation instruction smaller
    ctx.font = "14px 'NemukeMedium', 'Shlop', system-ui, sans-serif";
    ctx.fillText('操作: クリック/スペース/↑=ジャンプ(二段)  Shift=ダッシュ  P/Esc=ポーズ', W / 2, 198);

    // Subtle animated sparkles
    ctx.fillStyle = 'rgba(230,233,239,0.35)';
    for (let i = 0; i < 24; i++) {
      const rx = panelX + 24 + (i * 37 % (panelW - 48));
      const ry = panelY + 40 + Math.sin((g.t + i * 11) * 0.06) * 8;
      ctx.fillRect(rx, ry, 2, 2);
    }

    const { diffRects, startRect } = titleUIRects();
    drawDiffButton(diffRects.easy, 'EASY', g.difficulty === 'easy', g.uiHover && ptInRect(g.uiHover, diffRects.easy), g.uiPressed === 'easy');
    drawDiffButton(diffRects.normal, 'NORMAL', g.difficulty === 'normal', g.uiHover && ptInRect(g.uiHover, diffRects.normal), g.uiPressed === 'normal');
    drawDiffButton(diffRects.hard, 'HARD', g.difficulty === 'hard', g.uiHover && ptInRect(g.uiHover, diffRects.hard), g.uiPressed === 'hard');
    const startHover = g.uiHover && ptInRect(g.uiHover, startRect);
    const startPressed = g.uiPressed === 'start';
    drawStartButton(startRect, startHover, startPressed);
    // Add big "Press Enter to Start" under start button (Shlop)
    ctx.fillStyle = '#e6e9ef';
    ctx.font = "700 28px 'Shlop', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText('Press Enter to Start', startRect.x + startRect.w / 2, startRect.y + startRect.h + 44);
  }

  function drawBackground(g) {
    // Use background image with horizontal parallax tiling; fallback to solid color
    const cam = g ? g.camera.x : 0;
    // Use background2.jpeg for all stages
    const img = assets.bgImgs[2] || assets.bgImgs[1];
    if (img && img.complete && img.naturalWidth) {
      const ih = img.naturalHeight;
      const iw = img.naturalWidth;
      const scale = H / ih;
      const drawW = Math.max(1, Math.round(iw * scale));
      // Faster parallax scroll speed
      const offset = -Math.floor((cam * 0.6) % drawW);
      for (let x = offset - drawW; x < W + drawW; x += drawW) {
        ctx.drawImage(img, x, 0, drawW, H);
      }
    } else {
      const theme = LevelDefs[g.level]?.colors ?? LevelDefs[1].colors;
      ctx.fillStyle = theme.sky;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawGround(g) {
    // Ground rendering removed per request
    return;
  }

  function drawPlayer(g) {
    const p = g.player;
    // Player sprite (~1.5x visual scale, anchored to feet) with fixed aspect ratio
    if (assets.playerImg && assets.playerImg.complete) {
      const targetH = Math.round(p.h * 1.35);
      drawImageAR(assets.playerImg, p.x, p.y + p.h, targetH, false);
    } else {
      // fallback
      ctx.fillStyle = '#222';
      ctx.fillRect(p.x, p.y, p.w, p.h);
    }
  }

  function drawChocolates(g) {
    for (const c of g.chocolates) {
      if (c.taken) continue;
      if (assets.chocoImg && assets.chocoImg.complete) {
        const targetH = Math.round(c.h * 3); // half of previous 6x
        drawImageAR(assets.chocoImg, c.x, c.y + c.h, targetH, false);
      } else {
        ctx.fillStyle = '#6b3f22';
        ctx.fillRect(c.x, c.y, c.w, c.h);
      }
    }
  }

  function drawGoal(g) {
    const goal = g.goal;
    if (assets.doorImg && assets.doorImg.complete) {
      // Keep door aspect ratio, centered on goal rect, bottom-aligned, larger
      const targetH = Math.round(goal.h * 1.8);
      drawImageAR(assets.doorImg, goal.x + goal.w / 2, goal.y + goal.h, targetH, true);
    } else {
      ctx.fillStyle = '#2b2f3d';
      ctx.fillRect(goal.x, goal.y, goal.w, goal.h);
    }
  }

  function drawObstacles(g) {
    const theme = LevelDefs[g.level]?.colors ?? LevelDefs[1].colors;
    for (const o of g.obstacles) {
      // Only draw if near camera
      if (o.x + o.w < g.camera.x - 50 || o.x > g.camera.x + W + 50) continue;
      const img = assets.enemyImgs[(o.sprite ?? 0) % assets.enemyImgs.length];
      if (img && img.complete) {
        // Draw enemy at player's visual height, bottom-aligned to obstacle bottom, centered horizontally
        const targetH = Math.round(g.player.h * 1.35);
        const bob = (o.type === 'moving') ? 0 : Math.round(Math.sin((g.t + o.x * 0.1) * 0.08) * 2);
        const bottomY = o.y + o.h - bob;
        const centerX = o.x + o.w / 2;
        ctx.imageSmoothingEnabled = false;
        drawImageAR(img, centerX, bottomY, targetH, true);
        ctx.imageSmoothingEnabled = true;
      } else {
        // Fallback color blocks
        ctx.fillStyle = theme.block;
        ctx.fillRect(o.x, o.y, o.w, o.h);
      }
    }
  }

  // Helper: draw image with original aspect ratio, bottom-aligned.
  // If center=true, x is treated as center; otherwise x is left edge.
  function drawImageAR(img, x, bottomY, targetH, center=false) {
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const ratio = iw / ih;
    const destH = Math.max(1, targetH);
    const destW = Math.max(1, Math.round(destH * ratio));
    const drawX = center ? Math.round(x - destW / 2) : Math.round(x);
    const drawY = Math.round(bottomY - destH);
    ctx.drawImage(img, drawX, drawY, destW, destH);
  }

  function drawHUD(g) {
    // Distance bar after pickup
    const p = g.player;
    {
      // Rich progress bar (start -> goal) without text
      const from = g.startX;
      const to = g.goal.x;
      const progress = Math.max(0, Math.min(1, (g.player.x - from) / (to - from)));
      const barW = 360;
      const barH = 16;
      const x = Math.round(W / 2 - barW / 2);
      const y = 22;
      // Outer rounded track
      roundRect(x - 6, y - 8, barW + 12, barH + 16, 10, false, true);
      // Track background gradient
      const grd = ctx.createLinearGradient(x, y, x, y + barH);
      grd.addColorStop(0, 'rgba(255,255,255,0.20)');
      grd.addColorStop(1, 'rgba(255,255,255,0.08)');
      ctx.fillStyle = grd;
      roundRect(x, y, barW, barH, 8, true, false);
      // Fill with gradient + subtle stripes
      const fillW = Math.max(0, Math.round(barW * progress));
      if (fillW > 0) {
        const fgrd = ctx.createLinearGradient(x, y, x, y + barH);
        fgrd.addColorStop(0, '#72d38a');
        fgrd.addColorStop(1, '#3aa657');
        ctx.fillStyle = fgrd;
        roundRect(x, y, fillW, barH, 8, true, false);
        // Shimmer
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        for (let sx = x - ((g.t * 2) % 40); sx < x + fillW; sx += 40) {
          ctx.fillRect(sx, y + 2, 10, barH - 4);
        }
        ctx.globalAlpha = 1;
      }
      // End marker: door icon if available
      const door = assets.doorImg;
      if (door && door.complete) {
        const iconH = 18;
        drawImageAR(door, x + barW - 2, y + barH + 10, iconH, false);
      }
      // Player marker
      ctx.fillStyle = '#e6e9ef';
      const markerX = x + fillW;
      ctx.beginPath();
      ctx.arc(markerX, y + barH / 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // Score + best + difficulty (larger font) - top-left
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e6e9ef';
    ctx.font = "22px 'Shlop', system-ui, sans-serif";
    ctx.fillText(`Score: ${Math.floor(g.score)}`, 16, 30);
    if (g.bestTime) ctx.fillText(`Best: ${g.bestTime.toFixed(2)}s`, 16, 56);
    ctx.fillText(`Diff: ${g.difficulty.toUpperCase()}  Stage: ${g.level}`, 16, 82);
    // Chocolate count - top-right (Shlop font)
    ctx.textAlign = 'right';
    ctx.font = "26px 'Shlop', system-ui, sans-serif";
    ctx.fillText(`CHOCOS: ${g.chocoCount}`, W - 16, 34);
  }

  // UI helpers
  function flashToast(text) {
    clearUI();
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }

  function showOverlay(text) {
    clearUI();
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.bottom = '40%';
    el.style.fontSize = '18px';
    el.style.whiteSpace = 'pre-line';
    el.textContent = text;
    document.body.appendChild(el);
  }

  function clearUI() {
    for (const t of Array.from(document.querySelectorAll('.toast'))) t.remove();
  }

  // Title UI helpers (difficulty + start)
  function titleUIRects() {
    const btnW = 160, btnH = 44, gap = 16;
    const totalW = btnW * 3 + gap * 2;
    const y = 230;
    const x0 = W / 2 - totalW / 2;
    return {
      diffRects: {
        easy:   { x: x0 + 0 * (btnW + gap), y, w: btnW, h: btnH },
        normal: { x: x0 + 1 * (btnW + gap), y, w: btnW, h: btnH },
        hard:   { x: x0 + 2 * (btnW + gap), y, w: btnW, h: btnH },
      },
      startRect: { x: W / 2 - 120, y: y + btnH + 24, w: 240, h: 50 },
    };
  }

  function drawDiffButton(r, text, active, hover=false, pressed=false) {
    const base = active ? 'rgba(108,194,122,0.25)' : 'rgba(230,233,239,0.08)';
    const hov = 'rgba(230,233,239,0.18)';
    const prs = 'rgba(108,194,122,0.35)';
    ctx.fillStyle = pressed ? prs : (hover ? hov : base);
    ctx.strokeStyle = active ? '#6cc27a' : 'rgba(230,233,239,0.35)';
    ctx.lineWidth = 2;
    roundRect(r.x, r.y, r.w, r.h, 8, true, true);
    ctx.fillStyle = '#e6e9ef';
    ctx.font = "600 16px 'Shlop', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + 6);
  }

  function drawStartButton(r, hover=false, pressed=false) {
    const base = 'rgba(108,194,122,0.18)';
    const hov = 'rgba(108,194,122,0.3)';
    const prs = 'rgba(108,194,122,0.45)';
    const t = (game?.t ?? 0) / 12;
    const pulse = 0.5 + 0.5 * Math.sin(t);
    // Outer glow pulse
    ctx.save();
    ctx.shadowColor = `rgba(108,194,122,${0.5 * pulse})`;
    ctx.shadowBlur = 24 + 12 * pulse;
    ctx.fillStyle = pressed ? prs : (hover ? hov : base);
    ctx.strokeStyle = '#6cc27a';
    ctx.lineWidth = 2;
    roundRect(r.x, r.y, r.w, r.h, 10, true, true);
    ctx.restore();
    // Inner pulse highlight
    const innerGrad = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
    innerGrad.addColorStop(0, `rgba(255,255,255,${0.18 * pulse})`);
    innerGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = innerGrad;
    roundRect(r.x + 4, r.y + 4, r.w - 8, r.h / 2, 8, true, false);
    ctx.fillStyle = '#e6e9ef';
    ctx.font = "700 20px 'Shlop', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText('START', r.x + r.w / 2, r.y + r.h / 2 + 6);
  }

  function roundRect(x, y, w, h, r, fill, stroke) {
    const rr = Math.min(r, w/2, h/2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }

  function ptInRect(p, r) {
    return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  }

  // Iris-out overlay centered on player
  function drawIrisOut(g) {
    const p = g.player;
    const elapsed = g.t - g.iris.start;
    const t = Math.min(1, Math.max(0, elapsed / g.iris.duration));
    const startR = Math.hypot(W, H);
    const r = Math.max(0, Math.round(startR * (1 - t)));
    ctx.save();
    // Darken whole screen
    ctx.fillStyle = 'rgba(0,0,0,0.95)';
    ctx.fillRect(0, 0, W, H);
    // Punch a hole around player position
    ctx.globalCompositeOperation = 'destination-out';
    const px = Math.round((p.x - g.camera.x) + p.w / 2);
    const py = Math.round(p.y + p.h / 2);
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function advanceAfterIris() {
    if (!game) return;
    const prev = game;
    // Finish transition and move to next stage (never show title here)
    prev.iris.active = false;
    const time = ((prev.t - prev.pickedAt) / 60).toFixed(2);
    const best = saveBestTime(parseFloat(time));
    const nextLevel = prev.level < 3 ? prev.level + 1 : 1;
    resetGame(nextLevel);
    // Apply playing state on the NEW game object
    game.state = State.Playing;
    game.waitForEnter = true; // require Enter to start movement on next stage
    game.level = nextLevel;
    ensureBgm();
    const dif = Difficulties[game.difficulty];
    game.player.speed = 3.2 * dif.playerSpeedMul;
  }

  function drawDashFx(g) {
    const p = g.player;
    if (!g.inputs.dash) return;
    const lines = 6;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < lines; i++) {
      const ox = -randRange(10, 30);
      const oy = randRange(-10, p.h - 4);
      ctx.beginPath();
      ctx.moveTo(p.x + p.w + ox, p.y + 2 + oy);
      ctx.lineTo(p.x + p.w + ox - randRange(12, 24), p.y + 2 + oy);
      ctx.stroke();
    }
  }

  // Difficulty presets
  const Difficulties = {
    easy:   { gapMin: 180, gapMax: 300, playerSpeedMul: 1.0, dashMul: 1.25, movingRatio: 0.10, spikeRatio: 0.15, tallRatio: 0.15 },
    normal: { gapMin: 150, gapMax: 260, playerSpeedMul: 1.0, dashMul: 1.30, movingRatio: 0.18, spikeRatio: 0.20, tallRatio: 0.25 },
    hard:   { gapMin: 120, gapMax: 220, playerSpeedMul: 1.05, dashMul: 1.35, movingRatio: 0.28, spikeRatio: 0.28, tallRatio: 0.35 },
  };

  // Stage definitions (length + palettes)
  // Stage definitions (length of course)
  const LevelDefs = {
    1: { length: 3200, colors: { sky:'#0f1726', hill1:'#172033', hill2:'#1a2740', ground:'#1f3a2e', groundStripe:'#183126', block:'#2f1f28', moving:'#332f5a', spikeBase:'#3a1e1e', spike:'#4a2222' } },
    2: { length: 4200, colors: { sky:'#161321', hill1:'#2a2148', hill2:'#3b2e6b', ground:'#2b2338', groundStripe:'#221c2f', block:'#3e2a47', moving:'#2a4a63', spikeBase:'#32233a', spike:'#4a2f59' } },
    3: { length: 5200, colors: { sky:'#0e1210', hill1:'#183124', hill2:'#274d3a', ground:'#1b2a20', groundStripe:'#142218', block:'#25331d', moving:'#1e3b3b', spikeBase:'#1c2a1c', spike:'#2a3c2a' } },
  };

  // Assets
  const assets = {
    playerImg: (()=>{ const i=new Image(); i.src='images/player.png'; return i; })(),
    chocoImg:  (()=>{ const i=new Image(); i.src='images/chocolate.png'; return i; })(),
    enemyImgs: [
      (()=>{ const i=new Image(); i.src='images/enemy1.png'; return i; })(),
      (()=>{ const i=new Image(); i.src='images/enemy2.png'; return i; })(),
      (()=>{ const i=new Image(); i.src='images/enemy3.png'; return i; })(),
    ],
    doorImg: (()=>{ const i=new Image(); i.src='images/door1.png'; return i; })(),
    bgImgs: {
      1: (()=>{ const i=new Image(); i.src='images/background1.jpeg'; return i; })(),
      2: (()=>{ const i=new Image(); i.src='images/background2.jpeg'; return i; })(),
      3: (()=>{ const i=new Image(); i.src='images/background1.jpeg'; return i; })(),
    },
  };

  const LS_KEY_BEST = 'run_choco_best_time_v1';
  function loadBestTime() {
    try {
      const v = localStorage.getItem(LS_KEY_BEST);
      if (!v) return null;
      const n = parseFloat(v);
      return isNaN(n) ? null : n;
    } catch (_) { return null; }
  }
  function saveBestTime(current) {
    const prev = loadBestTime();
    const best = prev == null ? current : Math.min(prev, current);
    try { localStorage.setItem(LS_KEY_BEST, String(best)); } catch (_) {}
    game.bestTime = best;
    return best;
  }

  // Terrain surface lookup at x (top y of ground or obstacle under x)
  function surfaceYAt(g, x) {
    let y = g.groundY;
    for (const o of g.obstacles) {
      if (x >= o.x && x <= o.x + o.w) {
        y = Math.min(y, o.y); // smaller y is higher on screen
      }
    }
    return y;
  }

  // Boot
  start();
})();
