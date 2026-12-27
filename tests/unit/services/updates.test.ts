import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { isNewer } from '../../../src/main/services/updates'
import { tempDir } from './temp-dir'

vi.mock('electron', () => ({ net: {} }))

it.each([
  ['45.8.3', '45.8.2', true],
  ['46.0.0', '45.8.2', true],
  ['45.10.0', '45.9.9', true],
  ['45.8.2', '45.8.2', false],
  ['45.7.9', '45.8.2', false],
  ['9.0.0', '45.0.0', false]
])('%s after %s: %s', (a, b, expected) => {
  expect(isNewer(a, b)).toBe(expected)
})

describe('scripts/update.sh', () => {
  /** A project with an engine at 1.0.0, and stand-ins for npm that install `latest`. `broken` fails that step. */
  function project(latest: string, broken = '') {
    const root = tempDir()
    const write = (path: string, text: string): void => {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    const read = (path: string): string => readFileSync(join(root, path), 'utf8')
    const script = (name: string, lines: string): void => {
      write(`bin/${name}`, `#!/bin/bash\nset -e\n${lines}\n`)
      chmodSync(join(root, `bin/${name}`), 0o755)
    }
    mkdirSync(join(root, 'scripts'))
    cpSync(resolve('scripts/update.sh'), join(root, 'scripts/update.sh'))
    write('package.json', '{"name":"old"}')
    write('package-lock.json', '{"lock":"old"}')
    write('out/main/index.js', 'old build')
    write('node_modules/electron/package.json', '{"version":"1.0.0"}')
    write('node_modules/electron/dist/electron', 'old engine')
    script('npm', `
      case "$1 $2" in
        'view electron@latest') echo ${latest} ;;
        'install --save-dev')
          echo '{}' >package.json; echo '{}' >package-lock.json
          mkdir -p node_modules/electron; echo '{"version":"${latest}"}' >node_modules/electron/package.json
          [[ '${broken}' != install ]] ;;
        'run build') rm -r out; [[ '${broken}' != build ]]; mkdir -p out/main; echo 'new build' >out/main/index.js ;;
      esac`)
    script('npx', `[[ "$2" != playwright || '${broken}' != test ]]`)
    const run = (...args: string[]) =>
      spawnSync(join(root, 'scripts/update.sh'), args, {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env['PATH']}` }
      })
    return { root, run, read, write }
  }

  it('installs a newer engine and leaves nothing behind', () => {
    const { root, run, read } = project('2.0.0')
    const { status, stdout } = run()
    expect(status, stdout).toBe(0)
    expect(read('node_modules/electron/package.json')).toContain('2.0.0')
    expect(read('out/main/index.js')).toBe('new build\n')
    expect(existsSync(join(root, 'node_modules/.harbor-update'))).toBe(false)
  })

  it.each(['install', 'build', 'test'])('puts everything back when the %s step fails', (step) => {
    const { root, run, read } = project('2.0.0', step)
    expect(run().status).toBe(1)
    expect(read('package.json')).toBe('{"name":"old"}')
    expect(read('package-lock.json')).toBe('{"lock":"old"}')
    expect(read('out/main/index.js')).toBe('old build')
    expect(read('node_modules/electron/dist/electron')).toBe('old engine')
    expect(existsSync(join(root, 'node_modules/.harbor-update'))).toBe(false)
  })

  it('finishes going back after an update that was cut off', () => {
    const { run, read, write } = project('1.0.0')
    for (const [file, text] of [['package.json', '{"name":"kept"}'], ['package-lock.json', '{}'], ['complete', ''],
      ['out/main/index.js', 'kept build'], ['electron/package.json', '{"version":"1.0.0"}']] as const) {
      write(`node_modules/.harbor-update/${file}`, text)
    }
    write('node_modules/electron/package.json', '{"version":"1.5.0"}')
    expect(run().status).toBe(0)
    expect(read('package.json')).toBe('{"name":"kept"}')
    expect(read('out/main/index.js')).toBe('kept build')
    expect(read('node_modules/electron/package.json')).toContain('1.0.0')
  })

  it('changes nothing when it only checks, or when there is nothing newer', () => {
    const newer = project('2.0.0')
    expect(newer.run('--check').stdout).toContain('2.0.0 is available')
    expect(newer.read('package.json')).toBe('{"name":"old"}')
    const same = project('1.0.0')
    expect(same.run().stdout).toContain('up to date')
    expect(same.read('package.json')).toBe('{"name":"old"}')
  })
})
