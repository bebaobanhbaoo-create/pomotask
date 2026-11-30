/**
 * `cap sync ios` run on Windows writes the local plugin paths into
 * CapApp-SPM/Package.swift with backslashes. SwiftPM on macOS reads those as a
 * single path component containing literal backslashes, so Xcode cannot
 * resolve the plugins and the whole iOS target fails to build. The CLI has no
 * option for this, so the file is normalised right after every sync.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'ios', 'App', 'CapApp-SPM', 'Package.swift');
if (!existsSync(file)) {
  console.log('fix-ios-spm: no Package.swift yet, nothing to do');
  process.exit(0);
}

const before = readFileSync(file, 'utf8');
// Only inside a path: "…" literal, so nothing else in the manifest is touched.
const after = before.replace(/path:\s*"([^"]*)"/g, (m, p) => m.replace(p, p.replace(/\\/g, '/')));

if (after === before) {
  console.log('fix-ios-spm: paths already use /');
} else {
  writeFileSync(file, after);
  console.log('fix-ios-spm: rewrote Windows path separators in Package.swift');
}
