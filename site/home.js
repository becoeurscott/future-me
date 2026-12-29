// The home page's moving parts. No libraries; everything here is drawn the way the app draws it
// (FutureYou/Design/Aura.swift and Orbit.swift), so the page and the app look like one thing.
(() => {
  'use strict'

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const $ = (id) => document.getElementById(id)
  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value))
  const frac = (value) => value - Math.floor(value)
  document.documentElement.classList.add('js')

  // ---------------------------------------------------------------- the sample recording
  // FutureYou/Resources/welcome.mp3: the sample the app plays on its first screen.
  // Each phrase with the seconds it starts and ends, measured from the recording's own pauses.
  const PHRASES = [
    [0.18, 0.56, 'Hey.'], [1.72, 2.2, "It's you,"], [2.78, 3.58, 'a year from now.'],
    [4.68, 6.82, 'I remember the morning you downloaded this.'],
    [7.86, 9.3, "You weren't sure you'd stick with it."],
    [10.04, 10.84, 'You did.'], [11.62, 12.46, 'Not perfectly.'],
    [13.16, 14.96, 'You just kept coming back.'],
    [16.6, 18.94, "I'm here every morning to remind you why."],
    [19.58, 20.04, 'Today,'], [20.6, 21.28, 'start small:'], [22.12, 23.34, 'put your shoes by the door.']
  ]
  const LENGTH = 23.4
  // How loud the recording is, 25 times a second (0 to 1), so the light can move with the voice.
  const LOUD = [0.03,0.08,0.06,0.09,0.15,0.2,0.29,0.91,0.92,0.73,0.47,0.41,0.26,0.16,0.13,0.12,0.1,0.09,0.08,0.07,0.06,0.05,0.03,0.03,0.03,0.04,0.05,0.06,0.06,0.06,0.06,0.06,0.06,0.05,0.05,0.06,0.06,0.05,0.05,0.05,0.05,0.04,0.07,0.7,0.59,0.12,0.18,0.28,0.21,0.85,0.8,0.68,0.65,0.46,0.27,0.1,0.05,0.04,0.03,0.02,0.02,0.03,0.04,0.04,0.05,0.04,0.05,0.04,0.02,0.39,0.74,0.72,0.57,0.55,0.69,0.72,0.7,0.7,0.7,0.25,0.2,0.41,0.33,0.31,0.29,0.27,0.32,0.24,0.29,0.17,0.1,0.05,0.03,0.03,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.2,0.5,0.6,0.72,0.7,0.82,0.77,0.71,0.77,0.74,0.56,0.56,0.54,0.62,0.48,0.69,0.81,0.82,0.72,0.67,0.67,0.72,0.71,0.7,0.69,0.67,0.59,0.6,0.44,0.15,0.39,0.49,0.46,0.56,0.62,0.56,0.45,0.39,0.26,0.25,0.22,0.09,0.02,0.2,0.17,0.25,0.25,0.17,0.19,0.16,0.17,0.17,0.19,0.17,0.08,0.08,0.07,0.05,0.05,0.03,0.02,0.02,0.01,0.01,0.02,0.02,0.02,0.03,0.02,0.03,0.03,0.05,0.04,0.04,0.04,0.02,0.01,0.02,0.02,0.36,0.22,0.5,0.76,0.68,0.58,0.52,0.62,0.52,0.32,0.33,0.54,0.46,0.54,0.27,0.65,0.65,0.68,0.53,0.61,0.6,0.44,0.2,0.2,0.1,0.51,0.57,0.56,0.22,0.2,0.41,0.38,0.16,0.31,0.29,0.23,0.24,0.02,0.08,0.03,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.06,0.43,0.35,0.85,0.93,0.82,0.45,0.11,0.33,0.78,0.83,0.79,0.7,0.59,0.41,0.32,0.29,0.26,0.22,0.18,0.17,0.13,0.09,0.08,0.06,0.05,0.04,0.03,0.02,0.02,0.02,0.02,0.03,0.03,0.03,0.03,0.03,0.03,0.03,0.02,0.46,0.52,0.62,0.63,0.53,0.25,0.02,0.3,0.27,1,0.83,0.78,0.14,0.44,0.4,0.17,0.21,0.32,0.26,0.29,0.39,0.33,0.08,0.04,0.02,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.03,0.11,0.22,0.55,0.55,0.08,0.07,0.44,0.5,0.43,0.64,0.65,0.59,0.27,0.21,0.16,0.23,0.29,0.38,0.27,0.51,0.71,0.04,0.37,0.19,0.46,0.38,0.3,0.55,0.52,0.63,0.58,0.61,0.45,0.44,0.6,0.53,0.5,0.48,0.48,0.34,0.17,0.26,0.22,0.29,0.22,0.16,0.14,0.12,0.1,0.08,0.06,0.04,0.03,0.03,0.03,0.04,0.05,0.05,0.04,0.04,0.04,0.04,0.04,0.04,0.02,0.09,0.19,0.25,0.3,0.28,0.2,0.13,0.11,0.09,0.06,0.04,0.03,0.02,0.02,0.02,0.02,0.03,0.03,0.03,0.03,0.03,0.02,0.02,0.39,0.65,0.83,0.87,0.76,0.34,0.22,0.85,0.86,0.85,0.48,0.07,0.01,0.14,0.62,0.84,0.86,0.78,0.56,0.69,0.95,0.8,0.75,0.72,0.65,0.61,0.6,0.6,0.51,0.48,0.43,0.49,0.57,0.19,0.27,0.53,0.56,0.5,0.48,0.48,0.47,0.5,0.4,0.43,0.53,0.45,0.39,0.48,0.46,0.39,0.36,0.35,0.35,0.36,0.31,0.34,0.17,0.15,0.09,0.03,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.02,0.15,0.33,0.94,0.7,0.88,0.82,0.77,0.81,0.66,0.56,0.47,0.31,0.08,0.06,0.05,0.04,0.03,0.02,0.01,0.01,0.01,0.02,0.02,0.02,0.03,0.14,0.18,0.16,0.3,0.84,0.78,0.68,0.45,0.13,0.18,0.24,0.25,0.84,0.73,0.65,0.48,0.3,0.27,0.14,0.07,0.04,0.03,0.02,0.02,0.03,0.03,0.04,0.04,0.04,0.04,0.04,0.04,0.03,0.03,0.04,0.04,0.04,0.03,0.02,0.35,0.79,0.43,0.49,0.76,0.69,0.5,0.44,0.5,0.96,0.92,0.76,0.63,0.25,0.47,0.68,0.63,0.59,0.47,0.51,0.28,0.43,0.39,0.31,0.24,0.2,0.23,0.11,0.06,0.02,0.01]
  // The same recording as 72 bars, for the row under the orb.
  const BARS = [0.9,0.9,0.06,0.06,0.06,0.66,0.83,0.06,0.7,0.68,0.36,0.13,0.06,0.06,0.68,0.8,0.79,0.68,0.57,0.38,0.2,0.12,0.06,0.06,0.73,0.58,0.64,0.52,0.33,0.06,0.06,0.92,0.8,0.21,0.06,0.43,1,0.9,0.33,0.06,0.5,0.6,0.46,0.67,0.58,0.44,0.14,0.06,0.24,0.23,0.06,0.84,0.84,0.94,0.78,0.52,0.47,0.42,0.28,0.06,0.93,0.79,0.06,0.44,0.82,0.82,0.06,0.06,0.76,0.95,0.64,0.33]

  // ---------------------------------------------------------------- drawing
  const ACCENT = [255, 90, 22]
  const LOBES = [[255, 90, 22], [255, 160, 74], [255, 111, 125]]
  const INK = [20, 20, 19]
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`

  function fit(canvas) {
    const box = canvas.getBoundingClientRect()
    const scale = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.round(box.width * scale), height = Math.round(box.height * scale)
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
    const ctx = canvas.getContext('2d')
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, box.width, box.height)
    return { ctx, width: box.width, height: box.height }
  }

  // A circle of light with a soft edge, standing in for a blurred disc.
  function soft(ctx, x, y, radius, color, alpha) {
    const reach = radius * 1.55
    const fill = ctx.createRadialGradient(x, y, 0, x, y, reach)
    fill.addColorStop(0, rgba(color, alpha))
    fill.addColorStop(0.42, rgba(color, alpha * 0.72))
    fill.addColorStop(1, rgba(color, 0))
    ctx.fillStyle = fill
    ctx.beginPath(); ctx.arc(x, y, reach, 0, Math.PI * 2); ctx.fill()
  }

  // Rings of dots. Dots light up clockwise from the top as progress goes from 0 to 1.
  function rings(ctx, cx, cy, outer, time, progress, count = 4, inner = 0.6) {
    const size = clamp(outer / 150, 0.8, 1.5)
    for (let ring = 0; ring < count; ring++) {
      const depth = ring / Math.max(count - 1, 1)
      const radius = outer * (inner + (0.98 - inner) * depth)
      const dot = (5.6 - 3.4 * depth) * size
      const dots = Math.max(12, Math.floor(2 * Math.PI * radius / (dot * 2.5)))
      const drift = time * (0.1 - 0.04 * depth) * (ring % 2 === 0 ? 1 : -1)
      for (let index = 0; index < dots; index++) {
        const part = index / dots
        const angle = part * 2 * Math.PI - Math.PI / 2 + drift
        const lit = frac(part + drift / (2 * Math.PI)) < progress
        ctx.fillStyle = lit ? rgba(ACCENT, 1 - 0.62 * depth) : rgba(INK, 0.13 - 0.05 * depth)
        ctx.beginPath()
        ctx.arc(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, dot / 2, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // The glow: drifting warm light, slow rings and sparks leaving it, and a pale core.
  // energy is 0 while quiet and up to 1 on a word; lean pulls the light toward the pointer.
  function glow(ctx, cx, cy, outer, time, energy, hit, lean) {
    const breath = Math.sin(time * 1.1) * 0.5 + 0.5
    const swell = 1 + 0.07 * breath + 0.09 * energy + 0.04 * hit
    const quiet = still ? 1 : 0.42 + 0.58 * breath
    const fade = quiet + (1 - quiet) * energy
    const x = cx + lean.x * outer * 0.07, y = cy + lean.y * outer * 0.07

    ctx.globalAlpha = fade
    soft(ctx, x, y, outer * 0.48 * swell, ACCENT, 0.2 + 0.2 * energy)
    LOBES.forEach((color, index) => {
      const turn = index % 2 === 0 ? 1 : -1
      const angle = time * (0.34 + 0.12 * index) * turn + index * 2.1
      const reach = outer * (0.13 + 0.05 * energy)
      soft(ctx, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach, outer * 0.34 * swell, color, 0.36 + 0.2 * energy)
    })
    ctx.globalAlpha = 1

    if (!still) {
      for (let wave = 0; wave < 2; wave++) {
        const phase = frac(time * 0.17 + wave * 0.5)
        const radius = outer * (0.4 + 0.58 * phase)
        const strength = Math.sin(Math.PI * phase) * (0.16 + 0.2 * energy)
        for (const [width, share] of [[0.09, 0.35], [0.045, 0.65]]) {
          ctx.strokeStyle = rgba(ACCENT, strength * share)
          ctx.lineWidth = outer * width
          ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke()
        }
      }
      for (let index = 0; index < 26; index++) {
        const phase = frac(time * (0.09 + 0.08 * frac(index * 0.618)) + frac(index * 0.377))
        const eased = 1 - (1 - phase) * (1 - phase)
        const angle = index * 2.399963 + phase * 0.7 * (index % 2 === 0 ? 1 : -1)
        const distance = outer * (0.3 + 0.72 * eased)
        const dot = (3 + 4.5 * frac(index * 0.71)) * (1 - 0.4 * phase) * (1 + 0.5 * energy) * clamp(outer / 200, 0.8, 1.3)
        ctx.fillStyle = rgba(LOBES[index % 3], Math.sin(Math.PI * phase) * (0.7 + 0.25 * energy))
        ctx.beginPath()
        ctx.arc(cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance, dot / 2, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    const radius = outer * 0.4 * swell
    const core = ctx.createRadialGradient(x, y, 0, x, y, radius)
    core.addColorStop(0, 'rgba(255,252,248,1)')
    core.addColorStop(0.5, 'rgba(255,231,212,.9)')
    core.addColorStop(1, 'rgba(255,194,158,0)')
    ctx.globalAlpha = 0.55 + 0.45 * fade
    ctx.fillStyle = core
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill()
    ctx.globalAlpha = 1
  }

  // ---------------------------------------------------------------- hero: headline and orb
  const headline = $('headline')
  const words = (element, text) => {
    element.textContent = ''
    return text.split(' ').map((word, index, all) => {
      const span = document.createElement('span')
      span.className = 'w'
      span.textContent = word
      element.append(span, index < all.length - 1 ? ' ' : '')
      return span
    })
  }
  const said = words(headline, headline.textContent.trim())
  // The headline is spoken once as the page opens, a word at a time, while the rings fill.
  said.forEach((span, index) => {
    if (still) span.classList.add('said')
    else setTimeout(() => span.classList.add('said'), 350 + index * 190)
  })

  const audio = $('sample'), hear = $('hear'), hearLabel = $('hearLabel')
  const caption = $('caption'), wave = $('wave'), stage = $('stage')
  const orb = { opened: performance.now(), energy: 0, hit: 0, lean: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, seen: true }

  // Captions: every word knows the second it is spoken.
  const cues = []
  caption.classList.add('idle')
  PHRASES.forEach(([from, to, text]) => {
    const parts = text.split(' ')
    const weight = parts.map((part) => part.length + 1)
    const total = weight.reduce((sum, value) => sum + value, 0)
    let before = 0
    parts.forEach((part, index) => {
      const span = document.createElement('span')
      span.className = 'w'
      span.textContent = part
      caption.append(span, ' ')
      cues.push({ at: from + (to - from) * (before / total), span })
      before += weight[index]
    })
  })

  BARS.forEach(() => wave.append(document.createElement('i')))
  const bars = [...wave.children]
  let grown = false
  const grow = () => {
    if (grown) return
    grown = true
    bars.forEach((bar, index) => {
      bar.style.transitionDelay = still ? '0s' : `${index * 12}ms`
      bar.style.height = `${Math.max(4, 44 * BARS[index])}px`
    })
    setTimeout(() => bars.forEach((bar) => { bar.style.transitionDelay = '0s' }), 1600)
  }

  const label = (text) => { hearLabel.textContent = text; hearLabel.style.opacity = text ? 1 : 0 }
  const follow = () => {
    const now = audio.currentTime
    cues.forEach((cue) => cue.span.classList.toggle('said', now >= cue.at))
    const lit = Math.round(clamp(now / LENGTH) * bars.length)
    bars.forEach((bar, index) => bar.classList.toggle('lit', index < lit))
  }
  hear.addEventListener('click', () => {
    if (audio.paused) {
      if (audio.ended) audio.currentTime = 0
      caption.classList.remove('idle')
      audio.play().catch(() => label("The sample couldn't play. Tap to try again"))
    } else audio.pause()
  })
  audio.addEventListener('play', () => { label(''); hear.setAttribute('aria-label', 'Pause the sample message') })
  audio.addEventListener('pause', () => {
    if (audio.ended) return
    label('Tap to go on'); hear.setAttribute('aria-label', 'Go on playing the sample message')
  })
  audio.addEventListener('ended', () => {
    follow(); label('Hear it again'); hear.setAttribute('aria-label', 'Play the sample message again')
  })
  audio.addEventListener('timeupdate', follow)
  audio.addEventListener('error', () => label("The sample couldn't load. Tap to try again"))

  // ---------------------------------------------------------------- the waiting list
  // The form sends the address to the app's server (server/src/waitlist.ts) and stays on the page.
  // (A browser can hold an older copy of the page for a while: without the form there, this part is skipped.)
  const join = $('join'), joinEmail = $('joinEmail'), joinButton = $('joinButton'), joinSay = $('joinSay')
  const say = (text) => { joinSay.textContent = text }
  if (join) {
    join.hidden = false
    join.addEventListener('submit', async (event) => {
      event.preventDefault()
      const email = joinEmail.value.trim()
      if (!email || !joinEmail.checkValidity()) {
        say(email ? "That doesn't look like an email address. Check it and try again." : 'Type your email address first.')
        joinEmail.focus()
        return
      }
      joinButton.disabled = true
      joinButton.textContent = 'Joining…'
      say('')
      let status = 0
      try {
        const response = await fetch(join.action, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, website: join.elements.website.value }),
        })
        status = response.status
      } catch { /* No connection, or the server could not be reached: status stays 0. */ }
      if (status === 200) {
        join.hidden = true
        joinSay.classList.add('done')
        say("You're on the list. One email, the day it's out.")
        return
      }
      joinButton.disabled = false
      joinButton.textContent = 'Join the waitlist'
      say(status === 400 ? "That doesn't look like an email address. Check it and try again."
        : status === 429 ? 'Too many tries from this connection. Try again in an hour.'
        : "The list couldn't be reached. Check your connection and try again.")
    })
    joinEmail.addEventListener('input', () => { if (!joinSay.classList.contains('done')) say('') })
    // The "Join the waitlist" links go to the form and put the cursor in it.
    document.querySelectorAll('a[href="#waitlist"]').forEach((link) => link.addEventListener('click', (event) => {
      event.preventDefault()
      $('waitlist').scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' })
      joinEmail.focus({ preventScroll: true })
    }))
  }

  // ---------------------------------------------------------------- the film
  // The "Watch the film" links open it over the page: the tall cut on a phone held upright, the wide
  // cut everywhere else. Where the browser can't do that, the link opens the video file as usual.
  const film = $('film'), filmVideo = $('filmVideo')
  if (film && film.showModal) {
    const upright = matchMedia('(max-width: 700px) and (orientation: portrait)')
    document.querySelectorAll('a.watch').forEach((link) => link.addEventListener('click', (event) => {
      event.preventDefault()
      const cut = upright.matches ? 'tall' : 'wide'
      if (filmVideo.dataset.cut !== cut) {
        filmVideo.dataset.cut = cut
        filmVideo.poster = `/media/film-${cut}.jpg`
        filmVideo.src = `/media/film-${cut}.mp4`
      }
      film.classList.toggle('tall', cut === 'tall')
      audio.pause()
      film.showModal()
      filmVideo.play().catch(() => {})
    }))
    $('filmClose').addEventListener('click', () => film.close())
    film.addEventListener('click', (event) => { if (event.target === film) film.close() })
    film.addEventListener('close', () => filmVideo.pause())
  }

  // The light leans toward the pointer, and the three labels drift at different depths.
  const chips = [...stage.querySelectorAll('.chip')]
  if (!still) {
    window.addEventListener('pointermove', (event) => {
      const box = stage.getBoundingClientRect()
      orb.aim.x = clamp((event.clientX - (box.left + box.width / 2)) / (box.width / 2), -1.5, 1.5)
      orb.aim.y = clamp((event.clientY - (box.top + box.height / 2)) / (box.height / 2), -1.5, 1.5)
    }, { passive: true })
  }

  function drawOrb(now) {
    const { ctx, width, height } = fit($('orb'))
    const time = still ? 0 : now / 1000
    const playing = !audio.paused && !audio.ended
    const level = playing ? LOUD[Math.min(LOUD.length - 1, Math.floor(audio.currentTime * 25))] || 0 : 0
    const energy = playing ? Math.min(1, 0.24 + 0.8 * level) : 0
    orb.energy += (energy - orb.energy) * 0.22
    orb.hit += ((playing ? Math.min(1, level * 1.15) : 0) - orb.hit) * 0.35
    orb.lean.x += (orb.aim.x - orb.lean.x) * 0.06
    orb.lean.y += (orb.aim.y - orb.lean.y) * 0.06
    if (playing) follow()

    const outer = width / 1.18 / 2
    const opening = still ? 1 : clamp((now - orb.opened - 250) / 1900)
    const eased = 1 - Math.pow(1 - opening, 3)
    rings(ctx, width / 2, height / 2, outer, time, eased)
    glow(ctx, width / 2, height / 2, outer * 0.92, time, orb.energy, orb.hit, orb.lean)

    const down = clamp(window.scrollY / 600)
    chips.forEach((chip) => {
      const depth = Number(chip.dataset.depth)
      chip.style.transform = `translate(${(-orb.lean.x * depth * 0.5).toFixed(1)}px, ${(-orb.lean.y * depth * 0.4 - down * depth * 2.2).toFixed(1)}px)`
    })
  }

  // ---------------------------------------------------------------- closing rings, filled by scrolling
  const closing = $('closing')
  const ending = { seen: false }
  function drawEnding(now) {
    const { ctx, width, height } = fit($('rings'))
    const box = closing.getBoundingClientRect()
    const view = window.innerHeight
    const progress = still ? 1 : clamp((view - box.top) / (view * 0.5 + box.height * 0.5))
    const time = still ? 0 : now / 1000
    rings(ctx, width / 2, height / 2, width / 2, time, progress, 5, 0.68)
    glow(ctx, width / 2, height / 2, width / 2 * 0.7, time, 0.2 * progress, 0, { x: 0, y: 0 })
  }

  // ---------------------------------------------------------------- header: scroll progress as thin bars
  const strip = $('scrollbars')
  const tall = [8, 12, 16, 11, 18, 14, 9, 13, 20, 15, 10, 17, 12, 8, 14, 19, 13, 9, 16, 11]
  const fill = () => {
    const room = strip.clientWidth
    const wanted = clamp(Math.floor(room / 6), 0, 44)
    if (strip.children.length !== wanted) {
      strip.textContent = ''
      for (let index = 0; index < wanted; index++) {
        const bar = document.createElement('i')
        bar.style.height = `${tall[index % tall.length]}px`
        strip.append(bar)
      }
    }
  }
  const page = () => {
    const most = document.documentElement.scrollHeight - window.innerHeight
    const lit = Math.round(clamp(most > 0 ? window.scrollY / most : 0) * strip.children.length)
    ;[...strip.children].forEach((bar, index) => bar.classList.toggle('lit', index < lit))
  }

  // ---------------------------------------------------------------- a day with the app
  const steps = [...document.querySelectorAll('.step')]
  const screens = [...$('phone').querySelectorAll('img')]
  const phone = $('phone'), day = $('day')
  const show = (index) => {
    steps.forEach((step, at) => step.classList.toggle('on', at === index))
    screens.forEach((screen, at) => {
      screen.classList.toggle('on', at === index)
      screen.classList.toggle('gone', at < index)
    })
  }
  show(0)
  const turn = () => {
    if (still) return
    const box = day.getBoundingClientRect()
    const through = clamp((window.innerHeight * 0.5 - box.top) / box.height)
    phone.style.setProperty('--turn', `${(-7 + 14 * through).toFixed(2)}deg`)
    phone.style.setProperty('--lean', `${(3 - 6 * through).toFixed(2)}deg`)
  }

  // ---------------------------------------------------------------- kinds of day
  // The app's own built-in words (FutureYou/Services/ScriptLibrary.swift), for the goal "Exercise every week".
  const icon = (path) => `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`
  const KINDS = [
    { title: 'A planned day', tint: 'var(--blue)', icon: icon('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="#fff"/>'),
      text: "Hey Sam. It's you, a year from now. Today is one of your days for training, and I know part of you is weighing it up. It doesn't have to be impressive. It only has to happen. The ordinary days, the ones where you show up, do a little and get on with your life, are the ones that add up. I'm prouder of you for those than for any big one. One thing right now: put your training shoes by the door." },
    { title: 'Back at it', tint: 'var(--amber)', icon: icon('<path d="M9 14l-4-4 4-4"/><path d="M5 10h9a5 5 0 0 1 0 10h-3"/>'),
      text: "Hey Sam. It's you, a year from now. You missed a day. That's all it was: one day. It says nothing about who you are, and it doesn't undo what you've built. What matters is the next step, and that one is still yours. Coming back after a miss is the real habit. Nobody who keeps going has a clean record. They just start again a little sooner each time. One thing: decide what time you'll start today, and say it out loud." },
    { title: 'On a roll', tint: 'var(--rose)', icon: icon('<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-1.500.5-2.600 1.300-3.500.4 1.400 1.100 2.100 2 2.400C9.800 8.600 10.600 5.400 12 3z" fill="#fff" stroke="none"/>'),
      text: "Hey Sam. It's you, a year from now. Look at what you've been doing. Day after day, you've shown up, and nobody had to push you. That isn't luck. That's you. Don't make today special. Make it ordinary, the way the others were. I know it didn't feel like much while you were doing it. Most of those days were plain, and a few were hard. You came anyway, and that's the part I trust. One thing: put your training shoes by the door." },
    { title: 'A day off', tint: 'var(--green)', icon: icon('<path d="M5 19c0-8 5-13 14-14 0 9-4 14-12 14"/><path d="M5 19c2-4 5-7 9-9"/>'),
      text: "Hey Sam. It's you, a year from now. Nothing is asked of you today. This isn't one of your days for training, and rest is part of the plan, not a gap in it. Let today be easy, and enjoy something that has nothing to do with your goal. Your mind does its quiet work on days like this. You haven't lost anything by stopping. You're keeping a promise to come back fresh. One small thing: look at your next planned day and decide what time you'll start." },
    { title: 'A hard moment', tint: 'var(--ink)', icon: icon('<path d="M12 20s-7-4.400-7-9.500A4 4 0 0 1 12 8a4 4 0 0 1 7 2.500C19 15.600 12 20 12 20z" fill="#fff" stroke="none"/>'),
      text: "Hey Sam. It's you, a year from now. I can hear that right now is hard. You don't have to fix the whole day, and you don't have to feel strong to take one small step. Breathe out slowly. I'm right here, and I'm not going anywhere. Hard moments pass, even when it doesn't feel like they will. You've come through every one of them so far. One thing: drink a glass of water, then stand by a window for a minute." }
  ]
  const tabs = $('kindTabs'), kindText = $('kindText'), kindIcon = $('kindIcon')
  const pick = (index, focus) => {
    const kind = KINDS[index]
    picked = index
    ;[...tabs.children].forEach((tab, at) => {
      tab.setAttribute('aria-selected', at === index ? 'true' : 'false')
      tab.tabIndex = at === index ? 0 : -1
      if (at === index && focus) tab.focus()
    })
    kindIcon.style.setProperty('--tint', kind.tint)
    kindIcon.innerHTML = kind.icon
    words(kindText, kind.text).forEach((span, at) => { span.style.animationDelay = `${at * 16}ms` })
  }
  KINDS.forEach((kind, index) => {
    const tab = document.createElement('button')
    tab.type = 'button'
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', 'kindPanel')
    tab.textContent = kind.title
    tab.addEventListener('click', () => pick(index))
    tab.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      if (step) { event.preventDefault(); pick((index + step + KINDS.length) % KINDS.length, true) }
    })
    tabs.append(tab)
  })
  let picked = 0
  $('kindCard').addEventListener('revealed', () => pick(picked))
  pick(0)

  // ---------------------------------------------------------------- who speaks
  // The same line each voice says in the app's picker (ScriptLibrary.sampleLine).
  const whoName = $('whoName'), whoLine = $('whoLine'), whoQuick = [...$('whoQuick').children]
  const speak = () => {
    const name = whoName.value.trim().replace(/\s+/g, ' ')
    whoLine.textContent = ''
    if (name) {
      const who = document.createElement('span')
      who.className = 'name'
      who.textContent = name
      whoLine.append("Hey, it's ", who, ". I see the best in you, and I'll be here every day to remind you.")
    } else {
      whoLine.textContent = "Hey. It's you, a year from now. I've seen how far you go. Let's get there together."
    }
    whoQuick.forEach((button) => button.classList.toggle('on', button.dataset.name.toLowerCase() === name.toLowerCase()))
  }
  whoName.addEventListener('input', speak)
  whoQuick.forEach((button) => button.addEventListener('click', () => { whoName.value = button.dataset.name; speak() }))
  speak()

  // The ready-made voices (FutureYou/Services/VoiceCatalog.swift).
  const VOICES = [
    ['Caleb', 'Down-to-earth, with a slight smile'], ['Talia', 'Warm, soft and caring'],
    ['Darian', 'Warm, deep and grounded'], ['Maisie', 'Friendly and easygoing'],
    ['Wyatt', 'A calm, experienced mentor'], ['Elowen', 'Young, bright and lively'],
    ['Warren', 'A relaxed, laid-back friend'], ['Florence', 'British, graceful and close'],
    ['Kaelen', 'A gravelly, intense coach'], ['Eldrin', 'British, clear and steady']
  ]
  VOICES.forEach(([name, how]) => {
    const item = document.createElement('li')
    const detail = document.createElement('span')
    detail.textContent = how
    item.append(name, detail)
    $('voiceList').append(item)
  })

  // ---------------------------------------------------------------- arriving on scroll
  const count = (element) => {
    const to = Number(element.dataset.to), prefix = element.dataset.prefix || ''
    if (still) return
    const began = performance.now()
    const tick = (now) => {
      const through = clamp((now - began) / 1100)
      element.textContent = prefix + (to * (1 - Math.pow(1 - through, 3))).toFixed(2)
      if (through < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  if ('IntersectionObserver' in window) {
    // Everything marked "reveal" starts hidden and arrives once, when its top edge is a little way
    // into the window. Afterwards the mark is taken off, so the element's own hover and focus
    // transitions work as usual.
    const land = (element) => {
      if (element.classList.contains('in')) return
      element.classList.add('in')
      element.querySelectorAll('.count').forEach(count)
      element.dispatchEvent(new Event('revealed'))
      arrive.unobserve(element)
      const wait = parseFloat(element.style.getPropertyValue('--wait')) || 0
      setTimeout(() => {
        element.classList.remove('reveal', 'in')
        element.style.removeProperty('--wait')
      }, 1500 + wait * 1000 + element.childElementCount * 60)
    }
    const arrive = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) land(entry.target) })
    }, { rootMargin: '0px 0px -9% 0px' })
    // The last few things on the page can never climb that far up the window, so reaching the
    // bottom brings in whatever is on screen and still waiting.
    window.addEventListener('scroll', () => {
      if (window.scrollY + window.innerHeight < document.documentElement.scrollHeight - 4) return
      document.querySelectorAll('.reveal:not(.in)').forEach((element) => {
        if (element.getBoundingClientRect().top < window.innerHeight) land(element)
      })
    }, { passive: true })
    document.querySelectorAll('.reveal').forEach((element) => {
      if (still) { element.classList.remove('reveal'); return }
      const kind = element.dataset.reveal
      if (kind === 'words') {
        const parts = element.textContent.trim().split(' ')
        element.textContent = ''
        parts.forEach((part, index) => {
          const mask = document.createElement('span'), word = document.createElement('span')
          mask.className = 'rw'
          word.textContent = part
          word.style.setProperty('--i', index)
          mask.append(word)
          element.append(mask, index < parts.length - 1 ? ' ' : '')
        })
      }
      if (kind === 'stagger') [...element.children].forEach((child, index) => child.style.setProperty('--i', index))
      const order = [...element.parentElement.children].filter((child) => child.classList.contains('reveal')).indexOf(element)
      element.style.setProperty('--wait', `${Math.min(order, 3) * 0.12}s`)
      arrive.observe(element)
    })

    const middle = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) show(steps.indexOf(entry.target)) })
    }, { rootMargin: '-48% 0px -48% 0px' })
    steps.forEach((step) => middle.observe(step))

    const watch = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target === stage) orb.seen = entry.isIntersecting
        if (entry.target === closing) ending.seen = entry.isIntersecting
        if (entry.target === wave && entry.isIntersecting) grow()
      })
    })
    ;[stage, closing, wave].forEach((element) => watch.observe(element))
  } else {
    document.querySelectorAll('.reveal').forEach((element) => element.classList.remove('reveal'))
    ending.seen = true
    grow()
  }

  // ---------------------------------------------------------------- one loop for everything that moves
  const scrolled = () => { page(); turn(); if (still) { drawOrb(0); drawEnding(0) } }
  window.addEventListener('scroll', scrolled, { passive: true })
  window.addEventListener('resize', () => { fill(); scrolled() })
  fill(); scrolled()

  if (still) { drawOrb(0); drawEnding(0); return }
  const loop = (now) => {
    if (!document.hidden) {
      if (orb.seen) drawOrb(now)
      if (ending.seen) drawEnding(now)
    }
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
})()
