#!/usr/bin/env node
// Turns saved reels into text for the message-writing agent.
//
//   1. Save the reels you want into reels/inbox/ (video or audio files).
//   2. Run: node reels/transcribe.mjs
//   3. The spoken words land in reels/transcripts.json, one entry per reel.
//
// To learn what people love, put a text file with the same name next to the reel, for example
// morning.mp4 and morning.txt. All of it is optional:
//
//   likes: 12000
//   comments: 340
//   caption: the text under the reel
//
//   Then an empty line, and the comments, copied from Instagram and pasted as they are.
//
// Everything here runs on this Mac with ffmpeg and whisper-cli. Nothing is uploaded.
// Reels already in transcripts.json are not transcribed again, but their text file is read again,
// so comments can be added later.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const inbox = join(here, 'inbox')
const output = join(here, 'transcripts.json')
const mediaTypes = new Set(['.mp4', '.mov', '.m4v', '.webm', '.m4a', '.mp3', '.wav', '.aiff', '.aac'])

// The speech model: set WHISPER_MODEL, or put a ggml model in reels/models/.
function findModel() {
  const candidates = [process.env.WHISPER_MODEL]
  const local = join(here, 'models')
  if (existsSync(local)) {
    for (const name of readdirSync(local)) if (name.endsWith('.bin')) candidates.push(join(local, name))
  }
  candidates.push(join(homedir(), '.cache/hyperframes/whisper/models/ggml-small.en.bin'))
  return candidates.find((path) => path && existsSync(path))
}

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function transcribe(file, model, scratch) {
  const wav = join(scratch, 'audio.wav')
  run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav])
  const seconds = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav]))
  run('whisper-cli', ['-m', model, '-f', wav, '-l', 'en', '-otxt', '-of', join(scratch, 'out'), '-np'])
  const text = readFileSync(join(scratch, 'out.txt'), 'utf8').replace(/\s+/g, ' ').trim()
  return { seconds: Math.round(seconds), text }
}

/** Turns "12,4K" or "1.2M" into a number. */
function count(text) {
  const match = /^([\d.,\s]+)\s*([kKmM])?/.exec(text.trim())
  if (!match) return undefined
  const unit = { k: 1000, m: 1_000_000 }[match[2]?.toLowerCase()]
  const digits = match[1].replace(/\s/g, '')
  const value = unit ? Number(digits.replace(',', '.')) * unit : Number(digits.replace(/[.,]/g, ''))
  return Number.isFinite(value) ? Math.round(value) : undefined
}

// What Instagram puts around each comment when it is copied.
const clutter = [
  /^\d+\s?(s|m|h|d|w|y|min|sec|hours?|days?|weeks?|years?)( ago)?$/i,
  /^(reply|like|liked|edited|pinned|author|verified|follow|see translation|hide replies|load more comments)$/i,
  /^(view|see|show) (all |more |\d+ )*(replies|reply|comments)( \(\d+\))?$/i,
  /^[\d.,]+\s?[km]?\s?(likes?|replies|reply)$/i,
  /profile picture$/i,
  // A username on its own line.
  /^@?(?=\S*[._\d])[a-z0-9._]{3,30}$/i,
]

/** Reads the text file next to a reel. Names of people who commented are left out. */
function readDetails(path) {
  if (!existsSync(path)) return {}
  const lines = readFileSync(path, 'utf8').split(/\r?\n/)
  const details = {}
  let at = 0
  for (; at < lines.length; at++) {
    const match = /^\s*(likes|comments|caption)\s*:\s*(.*)$/i.exec(lines[at])
    if (!match) {
      if (lines[at].trim() === '' && at === 0) continue
      break
    }
    const key = match[1].toLowerCase()
    if (key === 'caption') details.caption = match[2].trim()
    else details[key === 'likes' ? 'likes' : 'commentCount'] = count(match[2])
  }
  const comments = lines.slice(at).map((line) => line.replace(/@[\w.]+/g, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 1 && !clutter.some((pattern) => pattern.test(line)))
  if (comments.length > 0) details.comments = [...new Set(comments)]
  return details
}

mkdirSync(inbox, { recursive: true })
const model = findModel()
if (!model) {
  console.error('No speech model found. Set WHISPER_MODEL or put a ggml model file in reels/models/.')
  process.exit(1)
}

const done = existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : []
const known = new Set(done.map((entry) => `${entry.file}:${entry.bytes}`))
const files = readdirSync(inbox).filter((name) => mediaTypes.has(extname(name).toLowerCase())).sort()

let added = 0
let failed = 0
for (const name of files) {
  const path = join(inbox, name)
  const bytes = statSync(path).size
  if (known.has(`${name}:${bytes}`)) continue

  const scratch = mkdtempSync(join(tmpdir(), 'reel-'))
  try {
    const { seconds, text } = transcribe(path, model, scratch)
    if (!text) {
      console.log(`${name}: no speech found, skipped`)
      continue
    }
    done.push({ file: name, bytes, seconds, words: text.split(' ').length, text, transcribedAt: new Date().toISOString() })
    writeFileSync(output, JSON.stringify(done, null, 2) + '\n')
    added += 1
    console.log(`${name}: ${seconds} s, ${text.split(' ').length} words`)
  } catch (error) {
    failed += 1
    console.error(`${name}: failed (${String(error.stderr || error.message).trim().split('\n').pop()})`)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

// The text files are read every time, for new and known reels alike.
let withComments = 0
for (const entry of done) {
  const details = readDetails(join(inbox, `${entry.file.slice(0, -extname(entry.file).length)}.txt`))
  Object.assign(entry, details)
  if (entry.comments?.length) withComments += 1
}
if (done.length > 0) writeFileSync(output, JSON.stringify(done, null, 2) + '\n')

console.log(`${withComments} with comments`)
console.log(`${added} new, ${failed} failed, ${done.length} in ${output}`)
if (failed > 0) process.exitCode = 1
