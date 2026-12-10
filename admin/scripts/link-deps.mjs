/**
 * The admin console builds with the main frontend's packages: link admin/node_modules to
 * ../frontend/node_modules, so both apps use one copy of React, the router and the rest.
 * (Two copies would break React hooks and shared state.) Safe to run again.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const adminDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.resolve(adminDir, '../frontend/node_modules')
const link = path.join(adminDir, 'node_modules')

if (!fs.existsSync(target)) {
  process.stderr.write('frontend/node_modules is missing: run "npm ci" in ../frontend first.\n')
  process.exit(1)
}

const existing = fs.lstatSync(link, { throwIfNoEntry: false })
if (existing?.isSymbolicLink()) fs.unlinkSync(link)
else if (existing) {
  process.stderr.write('admin/node_modules is a real folder; delete it and run this again.\n')
  process.exit(1)
}

// "junction" lets Windows link folders without admin rights; other systems ignore it.
fs.symlinkSync(target, link, 'junction')
process.stdout.write('admin/node_modules -> ../frontend/node_modules\n')
