#!/usr/bin/env node
// Turns saved reels into text for the message-writing agent.
//
//   1. Save the reels you want into reels/inbox/ (video or audio files).
//   2. Run: node reels/transcribe.mjs
//   3. The spoken words land in reels/transcripts.json, one entry per reel.
//
// Everything runs on this Mac with ffmpeg and whisper-cli. Nothing is uploaded.
// Reels already in transcripts.json are skipped, so it is safe to run again.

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

console.log(`${added} new, ${failed} failed, ${done.length} in ${output}`)
if (failed > 0) process.exitCode = 1
