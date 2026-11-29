import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';

const ROOT = process.cwd();
const MAX_LINES = 300;
const MAX_APP_LINES = 250;
const MAX_TEST_LINES = 750;
const LINE_CAPS = { '.css': 1300, '.html': 650 };
const MAX_REPO_BYTES = 2 * 1024 * 1024;
const SKIP_DIRS = new Set(['.git', 'node_modules', '.vercel', 'dist', 'coverage']);
const SOURCE_EXTS = new Set(['.js', '.html', '.css']);

/**
 * Recursively collects tracked workspace files and total byte size.
 * @param {string} dir Directory path.
 * @returns {{files: string[], totalBytes: number}} Collected paths and byte sum.
 */
function walkWorkspace(dir) {
  const files = [];
  let totalBytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = walkWorkspace(full);
      for (const f of sub.files) {
        files.push(f);
      }
      totalBytes += sub.totalBytes;
    } else {
      totalBytes += statSync(full).size;
      files.push(full);
    }
  }
  return { files, totalBytes };
}

/**
 * Checks classical control-flow cyclomatic complexity (< 8) for named functions.
 * @param {string} content Source file content.
 * @param {string} rel Relative file path.
 * @returns {string[]} Complexity violation messages.
 */
function checkComplexity(content, rel) {
  const issues = [];
  const fnRegex = /(?:async\s+)?function\s+(\w+)\s*\([^)]*\)\s*\{/g;
  let match;
  while ((match = fnRegex.exec(content)) !== null) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (; end < content.length; end += 1) {
      if (content[end] === '{') {
        depth += 1;
      } else if (content[end] === '}' && --depth === 0) {
        break;
      }
    }
    const body = content.slice(match.index + match[0].length - 1, end + 1);
    const controlBranches = (body.match(/\b(if|for|while|case|catch)\b/g) || []).length;
    const cc = 1 + controlBranches;
    if (cc >= 8) {
      issues.push(`${rel}:${match[1]}(): cyclomatic complexity ${cc} (must be < 8).`);
    }
  }
  return issues;
}

/**
 * Verifies that all relative ES module imports resolve to existing files on disk.
 * @param {string} content Source file content.
 * @param {string} fullPath Absolute path to the source file.
 * @param {string} rel Relative path from repo root.
 * @returns {string[]} Missing import violation messages.
 */
function checkRelativeImports(content, fullPath, rel) {
  const issues = [];
  const baseDir = dirname(fullPath);
  const importRegex = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g;
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    const spec = match[1];
    if (!existsSync(resolve(baseDir, spec))) {
      issues.push(`${rel}: Unresolvable relative module import "${spec}".`);
    }
  }
  return issues;
}

/**
 * Validates security, storage, and code-quality patterns on JS files.
 * @param {string} content File text.
 * @param {string} fullPath Absolute file path.
 * @param {string} rel Relative file path.
 * @returns {string[]} Violation messages.
 */
function checkJsRules(content, fullPath, rel) {
  const errors = [];
  if (/\.(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write\s*\(/.test(content)) {
    errors.push(`${rel}: Forbidden HTML injection sink detected.`);
  }
  if (
    /setAttribute\s*\(\s*['"]on[a-z]+['"]|<[^>\n]*\bon[a-z]+\s*=|['"][^\n'"]*\bon[a-z]+\s*=\s*['"]/i.test(
      content,
    )
  ) {
    errors.push(`${rel}: Forbidden inline event handler attribute detected.`);
  }
  if (/\beval\s*\(|new\s+Function\s*\(/.test(content)) {
    errors.push(`${rel}: Forbidden dynamic code execution detected.`);
  }
  if (/AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}/.test(content)) {
    errors.push(`${rel}: Hardcoded API key pattern detected.`);
  }
  if (/gemini-(?:1\.0|1\.5|2\.0|2\.5)/i.test(content)) {
    errors.push(`${rel}: Deprecated/shut-down Gemini model reference detected.`);
  }
  if (
    (rel.startsWith('src/') || rel === 'app.js') &&
    /\b(localStorage|sessionStorage|document\.cookie)\b/.test(content)
  ) {
    errors.push(`${rel}: Forbidden browser persistent storage reference detected.`);
  }
  if (
    (rel.startsWith('src/') || rel === 'app.js') &&
    /\.filter\([^)]*\)\s*\.\s*map\(|\.map\([^)]*\)\s*\.\s*reduce\(/.test(content)
  ) {
    errors.push(`${rel}: Chained array HOF (.filter().map() / .map().reduce()) detected.`);
  }
  if (
    (rel.startsWith('src/') || rel === 'app.js') &&
    /(?:for|while)\s*\([^)]*\)\s*\{[^}]*addEventListener\s*\(/s.test(content)
  ) {
    errors.push(`${rel}: addEventListener() inside a loop detected.`);
  }
  return errors.concat(checkRelativeImports(content, fullPath, rel), checkComplexity(content, rel));
}

/**
 * Runs static security, code-quality, and constraint lint checks.
 * @returns {string[]} Array of violation messages (empty if clean).
 */
function runLintChecks() {
  const errors = [];
  const { files, totalBytes } = walkWorkspace(ROOT);
  if (totalBytes >= MAX_REPO_BYTES) {
    errors.push(`Repository size ${totalBytes} bytes exceeds 2 MB limit.`);
  }
  let hasLicense = false;
  for (const fullPath of files) {
    const rel = relative(ROOT, fullPath).replace(/\\/g, '/');
    if (rel === 'LICENSE') {
      hasLicense = true;
      continue;
    }
    const ext = extname(fullPath);
    if (!SOURCE_EXTS.has(ext) || rel === 'scripts/lint.js') {
      continue;
    }
    const content = readFileSync(fullPath, 'utf8');
    const lineCount = content.split(/\r?\n/).length;
    const lineCap =
      rel === 'app.js'
        ? MAX_APP_LINES
        : rel === 'test.js'
          ? MAX_TEST_LINES
          : LINE_CAPS[ext] || MAX_LINES;
    if (lineCount >= lineCap) {
      errors.push(`${rel}: ${lineCount} lines (must be < ${lineCap}).`);
    }
    if (ext === '.js') {
      errors.push(...checkJsRules(content, fullPath, rel));
    }
    if (rel === 'index.html') {
      if (/frame-ancestors/i.test(content) || /unsafe-inline|unsafe-eval/i.test(content)) {
        errors.push('index.html: Invalid or unsafe CSP directive in <meta>.');
      }
      if (/\bon[a-z]+\s*=/i.test(content)) {
        errors.push(
          'index.html: Forbidden inline event handler attribute (on*=) violates strict CSP.',
        );
      }
    }
  }
  if (!hasLicense) {
    errors.push('Missing LICENSE file.');
  }
  const vercelText = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
  for (const reqHeader of [
    'Content-Security-Policy',
    "frame-ancestors 'none'",
    'X-Frame-Options',
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Cross-Origin-Opener-Policy',
    'Strict-Transport-Security',
  ]) {
    if (!vercelText.includes(reqHeader)) {
      errors.push(`vercel.json: Missing required header directive "${reqHeader}".`);
    }
  }
  return errors;
}

const violations = runLintChecks();
if (violations.length > 0) {
  console.error('LINT FAILED:');
  for (const v of violations) {
    console.error(` - ${v}`);
  }
  process.exit(1);
}
console.log('Static lint passed: 0 security, size, CSP, complexity, or quality violations.');
