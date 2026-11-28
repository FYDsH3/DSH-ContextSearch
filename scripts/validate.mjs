#!/usr/bin/env node
/**
 * Static validation for the DSH-ContextSearch bundle.
 * Runs in CI and locally through `npm run validate` (no dependencies).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []

function check(condition, message, detail) {
  if (condition) {
    console.log(`ok - ${message}`)
    return
  }
  failures.push(message)
  console.error(`not ok - ${message}${detail === undefined ? '' : `: ${detail}`}`)
}

function readText(relative) {
  return readFileSync(path.join(root, relative), 'utf8')
}

function readJson(relative) {
  return JSON.parse(readText(relative))
}

function exists(relative) {
  return existsSync(path.join(root, relative))
}

const pkg = readJson('package.json')

check(pkg.name === 'dsh-context-search', 'package name is dsh-context-search', pkg.name)
check(pkg.private === true, 'package stays private')
check(pkg.type === 'module', 'package is ESM')
check(pkg.license === 'MIT', 'package license is MIT', pkg.license)
check(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(pkg.version), 'package version is valid semver', pkg.version)

check(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'bundle patch is declared')
check(exists('cordis.patch.yml'), 'cordis.patch.yml exists')
check(pkg.dsh?.client?.platform === 'web', 'client platform is web')
check(Array.isArray(pkg.dsh?.client?.inject), 'client inject list is present')

const requiredExports = {
  '.': './index.js',
  './client': './client.js',
  './icon': './icon.svg',
}
for (const [key, value] of Object.entries(requiredExports)) {
  check(pkg.exports?.[key] === value, `export ${key} points at ${value}`)
  check(exists(value.replace(/^\.\//, '')), `export target ${value} exists`)
}
check(pkg.exports?.['./locale/*.json'] === './locale/*.json', 'locale JSON export is declared')

const requiredFiles = ['index.js', 'client.js', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'README.md']
for (const file of requiredFiles) {
  check(Array.isArray(pkg.files) && pkg.files.includes(file), `files array includes ${file}`)
}

const patch = readText('cordis.patch.yml')
check(/^\s*-\s*insert:/m.test(patch), 'patch inserts a Loader row')
check(new RegExp(`id:\\s*${pkg.name}\\b`).test(patch), 'patch row id matches the package name')
check(new RegExp(`name:\\s*${pkg.name}\\b`).test(patch), 'patch row name matches the package name')

const localeFiles = readdirSync(path.join(root, 'locale')).filter(file => file.endsWith('.json'))
check(localeFiles.length >= 2, 'at least two locale files exist')
for (const file of localeFiles) {
  let meta
  try {
    meta = readJson(`locale/${file}`).meta
  } catch (error) {
    check(false, `locale/${file} is valid JSON`, error.message)
    continue
  }
  check(meta?.title === 'DSH-ContextSearch', `locale/${file} uses the branded title`, meta?.title)
  check(typeof meta?.description === 'string' && meta.description.trim().length > 20, `locale/${file} has a description`)
}

const client = readText('client.js')
check(client.includes(`id: '${pkg.name}'`), 'client module id matches the package name')
check(/name:\s*'shell\.overlay'/.test(client), 'find bar registers in shell.overlay')
const requires = [...client.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map(match => match[1])
check(requires.includes('react'), 'client requires react from the platform table')
for (const request of new Set(requires)) {
  check(request === 'react', `client stays on the platform module table (${request})`)
}

for (const file of ['index.js', 'client.js', 'scripts/validate.mjs']) {
  try {
    execFileSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'pipe' })
    check(true, `${file} parses`)
  } catch (error) {
    const detail = String(error.stderr || error.message).trim().split('\n')[0]
    check(false, `${file} parses`, detail)
  }
}

const iconSize = statSync(path.join(root, 'icon.svg')).size
check(iconSize < 256 * 1024, 'icon is under 256 KiB', `${iconSize} bytes`)
const icon = readText('icon.svg')
check(/^<svg[^>]*width="36"[^>]*height="36"/.test(icon), 'icon is a 36x36 SVG')
check(!/<script|<foreignObject/i.test(icon), 'icon has no script or foreignObject')

check(exists('LICENSE'), 'LICENSE exists')
check(readText('LICENSE').startsWith('MIT License'), 'LICENSE is the MIT text')
check(exists('README.md'), 'README.md exists')
check(exists('README.en.md'), 'README.en.md exists')
check(readText('README.md').includes('README.en.md'), 'Chinese README links the English one')
check(readText('README.en.md').includes('[中文](README.md)'), 'English README links the Chinese one')

const textFileList = [
  'package.json',
  'cordis.patch.yml',
  'index.js',
  'client.js',
  'README.md',
  'README.en.md',
  'locale/en.json',
  'locale/zh.json',
]
const forbidden = ['@local/conversation-find', 'conversation-find', 'conversationFind']
for (const file of textFileList) {
  const text = readText(file)
  for (const term of forbidden) {
    check(!text.includes(term), `${file} has no stale identifier ${term}`)
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nAll DSH-ContextSearch checks passed')
}
