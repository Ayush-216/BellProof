// Start both processes directly so stopping the launcher stops both services.
const { spawn } = require('node:child_process')
const { join, dirname } = require('node:path')
const { createRequire } = require('node:module')

if (process.versions.node.split('.')[0] !== '24') {
  throw new Error('Select Node 24 and run npm ci in the project root.')
}

const root = join(__dirname, '..')
const web = join(root, 'web')
const webRequire = createRequire(join(web, 'package.json'))
const vite = join(dirname(webRequire.resolve('vite/package.json')), 'bin', 'vite.js')
const children = new Set()
let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill()
}

function launch(name, cwd, args, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' })
  children.add(child)
  child.once('error', error => {
    console.error(name, error.message)
    stop(1)
  })
  child.once('exit', code => {
    children.delete(child)
    if (!stopping) {
      console.error(name + ' stopped. Shutting down the other service.')
      stop(code || 1)
    }
  })
}

process.once('SIGINT', () => stop(0))
process.once('SIGTERM', () => stop(0))
console.log('BellProof on Node ' + process.versions.node)
const frontend = { ...process.env }
for (const key of Object.keys(frontend)) {
  if (/^(AWS_|GEMINI_|BEDROCK_|AI_MODE$|DATABASE_PATH$)/i.test(key)) delete frontend[key]
}
launch('API', join(root, 'api'), ['server.js'], process.env)
launch('Web', web, [vite, '--host', '127.0.0.1', '--strictPort'], frontend)
