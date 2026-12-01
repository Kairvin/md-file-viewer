/**
 * Formula & Math Formatting Engine
 * Converts ASCII/English math notation (e.g. rho_H, sqrt[...], r_H^2, italicized formulas)
 * and LaTeX delimiters (\(...\), \[...\]) into crisp, readable mathematical typography
 * across both Markdown documents (via KaTeX) and Mermaid diagrams.
 */

const GREEK_MAP = {
  alpha: { latex: '\\alpha', unicode: 'α' },
  beta: { latex: '\\beta', unicode: 'β' },
  gamma: { latex: '\\gamma', unicode: 'γ' },
  delta: { latex: '\\delta', unicode: 'δ' },
  epsilon: { latex: '\\epsilon', unicode: 'ε' },
  varepsilon: { latex: '\\varepsilon', unicode: 'ε' },
  zeta: { latex: '\\zeta', unicode: 'ζ' },
  eta: { latex: '\\eta', unicode: 'η' },
  theta: { latex: '\\theta', unicode: 'θ' },
  vartheta: { latex: '\\vartheta', unicode: 'ϑ' },
  iota: { latex: '\\iota', unicode: 'ι' },
  kappa: { latex: '\\kappa', unicode: 'κ' },
  lambda: { latex: '\\lambda', unicode: 'λ' },
  mu: { latex: '\\mu', unicode: 'μ' },
  nu: { latex: '\\nu', unicode: 'ν' },
  xi: { latex: '\\xi', unicode: 'ξ' },
  pi: { latex: '\\pi', unicode: 'π' },
  rho: { latex: '\\rho', unicode: 'ρ' },
  sigma: { latex: '\\sigma', unicode: 'σ' },
  varsigma: { latex: '\\varsigma', unicode: 'ς' },
  tau: { latex: '\\tau', unicode: 'τ' },
  upsilon: { latex: '\\upsilon', unicode: 'υ' },
  phi: { latex: '\\phi', unicode: 'φ' },
  varphi: { latex: '\\varphi', unicode: 'φ' },
  chi: { latex: '\\chi', unicode: 'χ' },
  psi: { latex: '\\psi', unicode: 'ψ' },
  omega: { latex: '\\omega', unicode: 'ω' },
  Gamma: { latex: '\\Gamma', unicode: 'Γ' },
  Delta: { latex: '\\Delta', unicode: 'Δ' },
  Theta: { latex: '\\Theta', unicode: 'Θ' },
  Lambda: { latex: '\\Lambda', unicode: 'Λ' },
  Xi: { latex: '\\Xi', unicode: 'Ξ' },
  Pi: { latex: '\\Pi', unicode: 'Π' },
  Sigma: { latex: '\\Sigma', unicode: 'Σ' },
  Upsilon: { latex: '\\Upsilon', unicode: 'Υ' },
  Phi: { latex: '\\Phi', unicode: 'Φ' },
  Psi: { latex: '\\Psi', unicode: 'Ψ' },
  Omega: { latex: '\\Omega', unicode: 'Ω' },
};

const UNICODE_SUBSCRIPTS = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ',
  l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ',
  s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
};

const UNICODE_SUPERSCRIPTS = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  n: 'ⁿ', i: 'ⁱ', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
};

const MATH_FUNCTIONS = new Set(['sin', 'cos', 'tan', 'csc', 'sec', 'cot', 'log', 'ln', 'exp', 'max', 'min', 'lim']);

const PROSE_STOP_WORDS = new Set([
  'is', 'in', 'at', 'by', 'to', 'of', 'as', 'or', 'if', 'we', 'on', 'an', 'be', 'do', 'no', 'so', 'up',
  'the', 'and', 'for', 'are', 'was', 'were', 'has', 'have', 'had', 'can', 'may', 'will', 'must', 'should',
  'with', 'from', 'that', 'this', 'these', 'those', 'which', 'where', 'when', 'while', 'then', 'than',
  'determines', 'gives', 'yields', 'equals', 'shows', 'means', 'flows', 'reaches', 'represents', 'defines',
  'holds', 'becomes', 'remains', 'indicates', 'describes', 'approximates'
]);

/**
 * Finds the exclusive end index of an equation's RHS starting right after '='.
 * Stops cleanly before trailing English prose words, delimiters, or punctuation at bracket depth 0.
 */
function findEquationRhsEnd(str, startIdx) {
  let i = startIdx;
  let depth = 0;
  let lastValidEnd = startIdx;
  let seenToken = false;

  while (i < str.length) {
    const ch = str[i];

    if (depth === 0) {
      if (ch === '\n' || ch === '\r' || ch === '"' || ch === '|' || ch === '<' || ch === '>') break;
      if (ch === ',' || ch === ';' || ch === '!' || ch === '?') break;
      if (ch === ')' || ch === ']' || ch === '}') break;

      if (ch === '.') {
        const prevIsDigit = i > startIdx && /\d/.test(str[i - 1]);
        const nextIsDigit = /\d/.test(str[i + 1] || '');
        if (!(prevIsDigit && nextIsDigit)) break;
      }

      if (ch === ' ' || ch === '\t') {
        if (str[i] === ' ' && str[i + 1] === ' ') break;
        let look = i + 1;
        while (look < str.length && (str[look] === ' ' || str[look] === '\t')) look++;
        const wordMatch = str.slice(look).match(/^([A-Za-z]+)/);
        if (wordMatch && seenToken) {
          const word = wordMatch[1];
          const afterWord = str[look + word.length] || '';
          const continuesMath = afterWord === '_' || afterWord === '^' || afterWord === '(' || afterWord === '[';
          const isStop = PROSE_STOP_WORDS.has(word.toLowerCase()) ||
            (word.length >= 3 && !GREEK_MAP[word] && !MATH_FUNCTIONS.has(word) && word !== 'sqrt');
          if (isStop && !continuesMath) {
            break;
          }
        }
        i++;
        continue;
      }
    }

    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth > 0) depth--;
    }

    if (!/\s/.test(ch)) {
      seenToken = true;
      lastValidEnd = i + 1;
    }
    i++;
  }

  return lastValidEnd;
}

/**
 * Finds the matching closing bracket/paren starting at openIdx.
 */
function findMatchingBracket(str, openIdx, openChar, closeChar) {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === openChar) depth++;
    else if (str[i] === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Replaces calls like sqrt[...] or sqrt(...) with balanced content transformation.
 */
function replaceBalancedCalls(str, funcNames, transformInner) {
  let result = str;
  for (const name of funcNames) {
    let searchFrom = 0;
    while (searchFrom < result.length) {
      const idx = result.indexOf(name, searchFrom);
      if (idx === -1) break;

      // Ensure word boundary before name (unless preceded by '\')
      const prevChar = idx > 0 ? result[idx - 1] : '';
      if (prevChar && /[A-Za-z0-9_]/.test(prevChar)) {
        searchFrom = idx + name.length;
        continue;
      }

      let bracketIdx = idx + name.length;
      while (bracketIdx < result.length && result[bracketIdx] === ' ') bracketIdx++;
      const openChar = result[bracketIdx];
      const closeChar = openChar === '[' ? ']' : openChar === '(' ? ')' : openChar === '{' ? '}' : null;
      if (!closeChar) {
        searchFrom = idx + name.length;
        continue;
      }

      const closeIdx = findMatchingBracket(result, bracketIdx, openChar, closeChar);
      if (closeIdx === -1) {
        searchFrom = idx + name.length;
        continue;
      }

      const inner = result.slice(bracketIdx + 1, closeIdx);
      const replaced = transformInner(inner);
      const before = prevChar === '\\' ? result.slice(0, idx - 1) : result.slice(0, idx);
      result = before + replaced + result.slice(closeIdx + 1);
      searchFrom = before.length + replaced.length;
    }
  }
  return result;
}

/**
 * Splits a string on top-level '/' operators or finds balanced (A)/(B) groups to build fractions.
 */
function convertBalancedDivisions(str, makeFrac) {
  // Handle explicit (A)/(B), (A)/term, term/(B) patterns first
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (str[i] === '/') {
      // Find numerator immediately to the left in `out`
      let numEnd = out.length;
      let j = numEnd - 1;
      while (j >= 0 && out[j] === ' ') j--;

      let numStart = -1;
      let stripNumParens = false;
      if (j >= 0 && out[j] === ')') {
        let depth = 0;
        for (let k = j; k >= 0; k--) {
          if (out[k] === ')') depth++;
          else if (out[k] === '(') {
            depth--;
            if (depth === 0) {
              numStart = k;
              break;
            }
          }
        }
        stripNumParens = true;
      } else if (j >= 0) {
        // Simple token numerator (e.g. r_H^2, 1, d^2)
        let k = j;
        while (k >= 0 && /[A-Za-z0-9_^{}.·*]/.test(out[k])) k--;
        if (k < j) numStart = k + 1;
      }

      // Find denominator immediately to the right in `str`
      let r = i + 1;
      while (r < str.length && str[r] === ' ') r++;
      let denEnd = -1;
      let stripDenParens = false;
      if (r < str.length && str[r] === '(') {
        denEnd = findMatchingBracket(str, r, '(', ')');
        stripDenParens = true;
      } else if (r < str.length) {
        let k = r;
        while (k < str.length && /[A-Za-z0-9_^{}.]/.test(str[k])) k++;
        if (k > r) denEnd = k - 1;
      }

      if (numStart !== -1 && denEnd !== -1) {
        const rawNum = out.slice(numStart, j + 1);
        const rawDen = str.slice(r, denEnd + 1);
        const num = stripNumParens ? rawNum.slice(1, -1) : rawNum;
        const den = stripDenParens ? rawDen.slice(1, -1) : rawDen;

        // Only convert if at least one side is parenthesized or contains math symbols/variables
        if (stripNumParens || stripDenParens || /[_^\\]/.test(num + den) || GREEK_MAP[num] || GREEK_MAP[den]) {
          out = out.slice(0, numStart) + makeFrac(num.trim(), den.trim());
          i = denEnd + 1;
          continue;
        }
      }
    }
    out += str[i];
    i++;
  }
  return out;
}

/**
 * Converts an ASCII/English math expression into clean LaTeX for KaTeX rendering.
 */
export function asciiMathToLatex(rawExpr) {
  if (!rawExpr || typeof rawExpr !== 'string') return '';

  // Clean escaped or stray markdown backslashes around common symbols
  let expr = rawExpr.trim();

  // Recursively handle sqrt[...] and sqrt(...)
  expr = replaceBalancedCalls(expr, ['sqrt'], (inner) => {
    return `\\sqrt{${asciiMathToLatex(inner)}}`;
  });

  // Handle \frac{a}{b} already present, or balanced divisions (A)/(B)
  expr = convertBalancedDivisions(expr, (num, den) => {
    return `\\frac{${asciiMathToLatex(num)}}{${asciiMathToLatex(den)}}`;
  });

  // Replace Greek names and math functions (avoid touching existing \commands)
  expr = expr.replace(/(\\[A-Za-z]+)|([A-Za-z]+)/g, (full, cmd, word) => {
    if (cmd) {
      const bare = cmd.slice(1);
      if (GREEK_MAP[bare]) return GREEK_MAP[bare].latex + ' ';
      return cmd;
    }
    if (GREEK_MAP[word]) {
      return GREEK_MAP[word].latex;
    }
    if (MATH_FUNCTIONS.has(word)) {
      return `\\${word}`;
    }
    return word;
  });

  // Normalize subscripts: _H -> _H, _12 -> _{12}, _max -> _{\mathrm{max}}, _(a+b) -> _{a+b}
  expr = expr.replace(/_\(([^()]+)\)/g, '_{$1}');
  expr = expr.replace(/_([A-Za-z0-9]+)/g, (_, sub) => {
    if (sub.length === 1) return `_${sub}`;
    if (/^\d+$/.test(sub)) return `_{${sub}}`;
    return `_{\\mathrm{${sub}}}`;
  });

  // Normalize superscripts: ^(2n) -> ^{2n}, ^2 -> ^2, ^-1 -> ^{-1}
  expr = expr.replace(/\^\(([^()]+)\)/g, '^{$1}');
  expr = expr.replace(/\^(-?[A-Za-z0-9]+)/g, (_, sup) => {
    return sup.length === 1 ? `^${sup}` : `^{${sup}}`;
  });

  // Ensure Greek commands followed directly by letter/brace get proper spacing
  expr = expr.replace(/(\\(?:alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega))(?=[A-Za-z0-9])/g, '$1 ');

  // Normalize operators
  expr = expr
    .replace(/\s*\*\s*/g, ' \\cdot ')
    .replace(/<=/g, ' \\le ')
    .replace(/>=/g, ' \\ge ')
    .replace(/!=/g, ' \\ne ')
    .replace(/\+-/g, ' \\pm ')
    .replace(/~=/g, ' \\approx ')
    .replace(/->/g, ' \\to ');

  return expr.trim();
}

/**
 * Checks whether a candidate string is an unambiguous mathematical equation or expression
 * (prevents false positives on regular English prose, filenames, or snake_case identifiers).
 */
function isPlausibleMathExpression(text, requireOperator = true) {
  if (!text || text.length > 180) return false;
  if (/https?:\/\/|www\.|@@[A-Z_]+_\d+@@/.test(text)) return false;

  // Reject prose sentences (4+ consecutive multi-letter alphabetic words that aren't Greek/math funcs)
  const words = text.match(/[A-Za-z]{3,}/g) || [];
  const nonMathWords = words.filter(w => !GREEK_MAP[w] && !MATH_FUNCTIONS.has(w) && w !== 'sqrt');
  if (nonMathWords.length > 2) return false;

  const hasMathSignal =
    /[=^]/.test(text) ||
    /\bsqrt\s*[\[(]/.test(text) ||
    /\\(?:frac|sqrt|rho|alpha|beta|gamma|delta|theta|lambda|mu|sigma|omega|Delta|Sigma|Omega|pi|times|cdot)/.test(text) ||
    /(?:^|[^A-Za-z0-9_])(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|rho|sigma|tau|phi|psi|omega|Delta|Sigma|Omega)_[A-Za-z0-9]+/.test(text) ||
    /(?:^|[^A-Za-z0-9_])[A-Za-z]_[A-Za-z0-9]{1,3}(?:$|[^A-Za-z0-9_])/.test(text);

  if (!hasMathSignal) return false;
  if (requireOperator && !/[=+\-*/^]|\bsqrt\s*[\[(]|\\frac|\\sqrt/.test(text)) return false;

  return true;
}

/**
 * Enhances plain-text and italicized formulas in Markdown before marked.parse().
 * Assumes fenced code blocks, inline code, HTML tags, URLs, and explicit KaTeX blocks
 * are already masked via @@PLACEHOLDER_N@@ tokens.
 */
export function enhanceMarkdownFormulas(markdown, renderKatex) {
  if (!markdown || typeof markdown !== 'string') return markdown;

  const lines = markdown.split('\n');
  const processedLines = lines.map((line) => {
    // Skip lines that look like markdown ATX headings purely of prose or horizontal rules or table separator lines
    if (/^\s*\|?[\s:-]+\|[\s|:-]*$/.test(line) || /^\s*(?:---+|===+|\*\*\*+)\s*$/.test(line)) {
      return line;
    }

    let out = line;

    // 1. Italic-wrapped formulas (including ones with inner '*' multiplication like *r_n = sqrt[(rho_H*r_H^2)]*)
    out = out.replace(/(^|[\s(>\[|:;,])\*([^\n]+?)\*(?=$|[\s)<\].,;:!?])/g, (full, prefix, inner) => {
      // Ignore bold (**...**)
      if (inner.startsWith('*') || inner.endsWith('*')) return full;
      if (isPlausibleMathExpression(inner, true)) {
        return prefix + renderKatex(asciiMathToLatex(inner), false, `*${inner}*`);
      }
      return full;
    });

    // 2. Underscore-wrapped italic formulas: _r_n = ..._
    out = out.replace(/(^|[\s(>\[|:;,])_([^\n]+?)_(?=$|[\s)<\].,;:!?])/g, (full, prefix, inner) => {
      if (inner.startsWith('_') || inner.endsWith('_')) return full;
      if (isPlausibleMathExpression(inner, true) && /[=]/.test(inner)) {
        return prefix + renderKatex(asciiMathToLatex(inner), false, `_${inner}_`);
      }
      return full;
    });

    // 3. Unwrapped full equations: LHS = RHS (e.g. r_n = sqrt[(rho_H*r_H^2 - rho_L*r_L^2)/(rho_H - rho_L)])
    // Uses balanced RHS scanning so prose words after the equation aren't swallowed into the formula
    {
      const eqLhsRe = /(^|[\s"(>\[|:;])((?:\\?[A-Za-z]+(?:_[A-Za-z0-9]+|\^[A-Za-z0-9]+)?(?:\s+[A-Za-z]{1,2})?))\s*=\s*/g;
      let eqOut = '';
      let cursor = 0;
      let match;
      while ((match = eqLhsRe.exec(out)) !== null) {
        const matchStart = match.index;
        if (matchStart < cursor) continue;
        const prefix = match[1];
        const lhs = match[2];
        const rhsStart = matchStart + match[0].length;
        const rhsEnd = findEquationRhsEnd(out, rhsStart);
        if (rhsEnd <= rhsStart) continue;

        const cleanRhs = out.slice(rhsStart, rhsEnd).trim();
        const lhsBase = lhs.trim().replace(/[_^].*$/, '').replace(/^\\/, '');
        const validLhs = lhsBase.length <= 2 || Boolean(GREEK_MAP[lhsBase]) || /[_^]/.test(lhs);
        const candidate = `${lhs.trim()} = ${cleanRhs}`;

        if (
          validLhs &&
          isPlausibleMathExpression(candidate, true) &&
          /[+\-*/^_]|\bsqrt\s*[\[(]|\\/.test(cleanRhs)
        ) {
          eqOut += out.slice(cursor, matchStart) + prefix + renderKatex(asciiMathToLatex(candidate), false, candidate);
          cursor = rhsEnd;
          eqLhsRe.lastIndex = rhsEnd;
        }
      }
      out = eqOut + out.slice(cursor);
    }

    // 4. Parenthesized math expressions without '=' like (rho_H + rho_L) or (r_H - r_L)
    out = out.replace(/\(([^()\n]{2,80})\)/g, (full, inner) => {
      if (isPlausibleMathExpression(inner, true) && !/[A-Za-z]{4,}/.test(inner.replace(/\b(?:alpha|beta|gamma|delta|epsilon|theta|lambda|mu|rho|sigma|tau|phi|psi|omega|Delta|Sigma|Omega|sqrt|sin|cos|tan|log|exp|max|min)\b/g, ''))) {
        return '(' + renderKatex(asciiMathToLatex(inner), false, inner) + ')';
      }
      return full;
    });

    // 5. Standalone math tokens with subscripts/superscripts (e.g. rho_H, rho_L, r_H, r_L, r_n, r_H^2, 10^4)
    out = out.replace(
      /(^|[^A-Za-z0-9_@\\])((?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Sigma|Phi|Psi|Omega|[A-Za-z])_[A-Za-z0-9]{1,4}(?:\^-?[A-Za-z0-9]+)?|(?:[A-Za-z]{1,2}|[0-9]+(?:\.[0-9]+)?)\^-?[0-9A-Za-z]+)(?=$|[^A-Za-z0-9_@])/g,
      (full, prefix, token) => {
        if (/^@@/.test(token)) return full;
        return prefix + renderKatex(asciiMathToLatex(token), false, token);
      }
    );

    return out;
  });

  return processedLines.join('\n');
}

/**
 * Formats an individual math expression for Mermaid diagram labels.
 * Uses clean HTML (stacked fractions, radical bar, <sub>/<sup>, Greek Unicode) when htmlLabels is supported,
 * or pure Unicode symbols for SVG <text>-based diagrams like sequenceDiagram.
 */
function formatMermaidMathExpr(rawExpr, useHtml = true, useRichFraction = true) {
  let expr = rawExpr.trim();

  // Strip surrounding LaTeX delimiters if present
  if ((expr.startsWith('$$') && expr.endsWith('$$')) || (expr.startsWith('\\[') && expr.endsWith('\\]'))) {
    expr = expr.slice(2, -2).trim();
  } else if ((expr.startsWith('$') && expr.endsWith('$')) || (expr.startsWith('\\(') && expr.endsWith('\\)'))) {
    expr = expr.slice(1, -1).trim();
  }

  // Normalize double-escaped LaTeX commands (e.g. \\frac -> \frac inside Mermaid quoted labels)
  expr = expr.replace(/\\\\(?=[A-Za-z])/g, '\\');

  // Convert \frac{a}{b} if LaTeX syntax was used inside Mermaid
  if (expr.includes('\\frac')) {
    let safety = 0;
    while (expr.includes('\\frac') && safety++ < 10) {
      const idx = expr.indexOf('\\frac');
      let p1 = idx + 5;
      while (p1 < expr.length && expr[p1] === ' ') p1++;
      if (expr[p1] !== '{') break;
      const e1 = findMatchingBracket(expr, p1, '{', '}');
      if (e1 === -1) break;
      let p2 = e1 + 1;
      while (p2 < expr.length && expr[p2] === ' ') p2++;
      if (expr[p2] !== '{') break;
      const e2 = findMatchingBracket(expr, p2, '{', '}');
      if (e2 === -1) break;
      const num = expr.slice(p1 + 1, e1);
      const den = expr.slice(p2 + 1, e2);
      const formattedNum = formatMermaidInlineTokens(num, useHtml);
      const formattedDen = formatMermaidInlineTokens(den, useHtml);
      const wrapInline = (s) => (/[+\-−]/.test(s) ? `(${s})` : s);
      const repl = useHtml && useRichFraction
        ? `<span class='mm-frac'><span class='mm-num'>${formattedNum}</span><span class='mm-den'>${formattedDen}</span></span>`
        : `${wrapInline(formattedNum)} / ${wrapInline(formattedDen)}`;
      expr = expr.slice(0, idx) + repl + expr.slice(e2 + 1);
    }
  }

  // Convert sqrt[...] / sqrt(...) / \sqrt{...}
  expr = replaceBalancedCalls(expr, ['sqrt'], (inner) => {
    const formattedInner = formatMermaidMathExpr(inner, useHtml, useRichFraction);
    if (useHtml && useRichFraction) {
      return `<span class='mm-sqrt'><span class='mm-rad'>√</span><span class='mm-radicand'>${formattedInner}</span></span>`;
    }
    return `√(${formattedInner})`;
  });

  // Convert balanced (A)/(B) divisions into clean stacked fractions when useHtml && useRichFraction
  if (useHtml && useRichFraction) {
    expr = convertBalancedDivisions(expr, (num, den) => {
      return `<span class='mm-frac'><span class='mm-num'>${formatMermaidInlineTokens(num, true)}</span><span class='mm-den'>${formatMermaidInlineTokens(den, true)}</span></span>`;
    });
  }

  return formatMermaidInlineTokens(expr, useHtml);
}

/**
 * Formats Greek names, subscripts, superscripts, and math operators inside a Mermaid text chunk
 * without corrupting HTML tags already inserted (like <span class='mm-frac'>).
 */
function formatMermaidInlineTokens(text, useHtml = true) {
  // Split around existing HTML tags so we never touch tag names or classes
  const parts = text.split(/(<[^>]+>)/g);
  return parts.map((part) => {
    if (!part || (part.startsWith('<') && part.endsWith('>'))) return part;

    let chunk = part;

    // Replace \cdot, \times, \pm, \le, \ge, \ne, \approx, \to
    chunk = chunk
      .replace(/\\cdot/g, '·')
      .replace(/\\times/g, '×')
      .replace(/\\pm/g, '±')
      .replace(/\\le/g, '≤')
      .replace(/\\ge/g, '≥')
      .replace(/\\ne/g, '≠')
      .replace(/\\approx/g, '≈')
      .replace(/\\to/g, '→');

    // Replace Greek letter names (including subscripted forms like rho_H where '_' borders the name)
    chunk = chunk.replace(/(\\[A-Za-z]+)|([A-Za-z]+)/g, (full, cmd, word) => {
      if (cmd) {
        const bare = cmd.slice(1);
        return GREEK_MAP[bare] ? GREEK_MAP[bare].unicode : cmd;
      }
      if (GREEK_MAP[word]) {
        return GREEK_MAP[word].unicode;
      }
      return word;
    });

    // Format subscripts & superscripts
    if (useHtml) {
      chunk = chunk
        .replace(/_\(([^()]+)\)/g, '<sub>$1</sub>')
        .replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>')
        .replace(/_([A-Za-z0-9]+)/g, '<sub>$1</sub>')
        .replace(/\^\(([^()]+)\)/g, '<sup>$1</sup>')
        .replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>')
        .replace(/\^(-?[A-Za-z0-9]+)/g, '<sup>$1</sup>');
    } else {
      const toSub = (s) => s.split('').map(c => UNICODE_SUBSCRIPTS[c.toLowerCase()] || c).join('');
      const toSup = (s) => s.split('').map(c => UNICODE_SUPERSCRIPTS[c.toLowerCase()] || c).join('');
      chunk = chunk
        .replace(/_\{([^{}]+)\}/g, (_, s) => toSub(s))
        .replace(/_([A-Za-z0-9]+)/g, (_, s) => toSub(s))
        .replace(/\^\{([^{}]+)\}/g, (_, s) => toSup(s))
        .replace(/\^(-?[A-Za-z0-9]+)/g, (_, s) => toSup(s));
    }

    // Format math operators cleanly
    chunk = chunk
      .replace(/\s*\*\s*/g, '·')
      .replace(/<=/g, '≤')
      .replace(/>=/g, '≥')
      .replace(/!=/g, '≠')
      .replace(/\+-/g, '±');

    // Use proper minus sign in math expressions (avoid touching hyphenated number ranges like 15,000-50,000)
    chunk = chunk.replace(/(\s)-(\s)/g, '$1−$2');

    return chunk;
  }).join('');
}

/**
 * Formats formulas inside a single Mermaid label string without breaking Mermaid syntax.
 */
function formatMermaidLabelText(labelText, useHtml, useRichFraction) {
  if (!labelText || typeof labelText !== 'string') return labelText;

  let out = labelText;

  // 1. Explicit math delimiters inside label: $$...$$, $...$, \[...\], \(...\)
  out = out.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^\$\n]+?)\$|\\\(([^\n]+?)\\\)/g, (_, d1, d2, i1, i2) => {
    const inner = d1 ?? d2 ?? i1 ?? i2;
    const formatted = formatMermaidMathExpr(inner, useHtml, useRichFraction);
    return useHtml && useRichFraction ? `<span class='mm-math'>${formatted}</span>` : formatted;
  });

  // 2. Equations inside label outside HTML tags and already-formatted <span class='mm-math'> blocks
  {
    const segs = out.split(/(<[^>]+>)/g);
    let mathDepth = 0;
    out = segs.map((seg) => {
      if (seg.startsWith('<') && seg.endsWith('>')) {
        if (seg.startsWith('<span')) mathDepth++;
        else if (seg.startsWith('</span') && mathDepth > 0) mathDepth--;
        return seg;
      }
      if (mathDepth > 0 || !seg) return seg;

      const eqRe = /(^|[\s(>\[|:;])((?:\\?[A-Za-z]+(?:_[A-Za-z0-9]+|\^[A-Za-z0-9]+)?))\s*=\s*/g;
      let eqOut = '';
      let cursor = 0;
      let match;
      while ((match = eqRe.exec(seg)) !== null) {
        const matchStart = match.index;
        if (matchStart < cursor) continue;

        const prefix = match[1];
        const lhs = match[2];
        const rhsStart = matchStart + match[0].length;
        const rhsEnd = findEquationRhsEnd(seg, rhsStart);
        if (rhsEnd <= rhsStart) continue;

        const eq = `${lhs.trim()} = ${seg.slice(rhsStart, rhsEnd).trim()}`;
        if (isPlausibleMathExpression(eq, true)) {
          const formatted = formatMermaidMathExpr(eq, useHtml, useRichFraction);
          const wrapped = useHtml && useRichFraction ? `<span class='mm-math'>${formatted}</span>` : formatted;
          eqOut += seg.slice(cursor, matchStart) + prefix + wrapped;
          cursor = rhsEnd;
          eqRe.lastIndex = rhsEnd;
        }
      }
      return eqOut + seg.slice(cursor);
    }).join('');
  }

  // 3. Remaining parenthesized/inline math tokens like (rho_H + rho_L), r_H, r_L, r_H^2
  const parts = out.split(/(<[^>]+>)/g);
  let insideMathSpan = 0;
  out = parts.map((part) => {
    if (part.startsWith('<') && part.endsWith('>')) {
      if (part.startsWith('<span')) insideMathSpan++;
      else if (part.startsWith('</span') && insideMathSpan > 0) insideMathSpan--;
      return part;
    }
    if (insideMathSpan > 0) return part;

    return part.replace(
      /(^|[^A-Za-z0-9_\\])((?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Sigma|Phi|Psi|Omega|[A-Za-z])_[A-Za-z0-9]{1,4}(?:\^-?[A-Za-z0-9]+)?|(?:alpha|beta|gamma|delta|epsilon|theta|lambda|mu|rho|sigma|tau|phi|psi|omega|Delta|Sigma|Omega)\b(?:\s*[+\-*/^=]\s*|\s*$|\s*\))|[A-Za-z0-9]+\^-?[0-9A-Za-z]+)/g,
      (full, prefix, token) => {
        // Avoid converting standalone English words like "Delta" unless part of formula/subscript
        if (/^[A-Za-z]+$/.test(token) && !GREEK_MAP[token]) return full;
        return prefix + formatMermaidInlineTokens(token, useHtml);
      }
    );
  }).join('');

  // Replace any double quotes with single quotes if inside quoted Mermaid strings
  return out.replace(/"/g, "'");
}

/**
 * Formats formulas inside Mermaid diagram source code while preserving Mermaid structural syntax.
 */
export function formatMermaidFormulas(rawCode) {
  if (!rawCode || typeof rawCode !== 'string') return rawCode;

  const firstNonComment = rawCode
    .split('\n')
    .map(l => l.trim())
    .find(l => l && !l.startsWith('%%'));

  const useHtml = Boolean(
    firstNonComment && /^(flowchart|graph|mindmap|classDiagram|stateDiagram)/i.test(firstNonComment)
  );
  // Mindmap node labels handle <sub>/<sup>/Unicode cleanly without custom CSS flex classes
  const useRichFraction = Boolean(
    firstNonComment && /^(flowchart|graph|classDiagram|stateDiagram)/i.test(firstNonComment)
  );
  const isSequence = Boolean(firstNonComment && /^sequenceDiagram/i.test(firstNonComment));
  const isMindmap = Boolean(firstNonComment && /^mindmap\b/i.test(firstNonComment));

  const lines = rawCode.split('\n');
  const formattedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith('%%') ||
      /^(flowchart|graph|mindmap|sequenceDiagram|classDef|style|linkStyle|click|direction|end)\b/i.test(trimmed)
    ) {
      return line;
    }

    if (isSequence) {
      // Format message text after ':' on sequence arrows
      return line.replace(/^(\s*[^:\n]+?:)(.+)$/, (_, prefix, msg) => {
        return prefix + formatMermaidLabelText(msg, false, false);
      });
    }

    if (isMindmap && !/^::/.test(trimmed)) {
      const indentMatch = line.match(/^(\s*)(.*)$/);
      const indent = indentMatch ? indentMatch[1] : '';
      const formattedBody = formatMermaidLabelText(trimmed, useHtml, false);
      return indent + formattedBody;
    }

    let updated = line;

    // 1. Format quoted pipe edge labels |"..."| compactly so tall stacked fractions never clip inside arrow boxes
    const quotedEdgeTokens = [];
    updated = updated.replace(/\|"([^"]*)"\|/g, (_, inner) => {
      const formatted = formatMermaidLabelText(inner, useHtml, false);
      const token = `@@MM_EDGE_${quotedEdgeTokens.length}@@`;
      quotedEdgeTokens.push(`|"${formatted}"|`);
      return token;
    });

    // 2. Format remaining quoted labels "..." (node labels, subgraph titles)
    updated = updated.replace(/"([^"]*)"/g, (_, inner) => {
      return `"${formatMermaidLabelText(inner, useHtml, useRichFraction)}"`;
    });

    // 3. Format unquoted pipe edge labels |...|
    updated = updated.replace(/\|([^|"\n]+)\|/g, (_, inner) => {
      const formatted = formatMermaidLabelText(inner, useHtml, false);
      return `|"${formatted}"|`;
    });

    // Restore quoted edge labels after unquoted/node quote passes
    for (let k = quotedEdgeTokens.length - 1; k >= 0; k--) {
      updated = updated.split(`@@MM_EDGE_${k}@@`).join(quotedEdgeTokens[k]);
    }

    // 3. Format unquoted node labels like A[Neutral Zone: r_n = ...] or B(Wall Layer r_H)
    // Carefully scan for node brackets/parens outside already-quoted segments
    let result = '';
    let idx = 0;
    let inQuotes = false;
    while (idx < updated.length) {
      const ch = updated[idx];
      if (ch === '"') {
        inQuotes = !inQuotes;
        result += ch;
        idx++;
        continue;
      }
      if (!inQuotes && (ch === '[' || ch === '(' || ch === '{')) {
        // Check if preceding char is a Mermaid node ID character (not whitespace or arrow operator)
        const prev = idx > 0 ? updated[idx - 1] : '';
        const isArrowBracket = prev === '-' || prev === '=' || prev === '.' || prev === '>';
        const nextChar = updated[idx + 1];

        // Skip multi-char shape delimiters like [[, [(, ((, ([ or already quoted ["
        if (!isArrowBracket && /[A-Za-z0-9_]/.test(prev) && nextChar !== '"' && nextChar !== '[' && nextChar !== '(' && nextChar !== '{') {
          const closeChar = ch === '[' ? ']' : ch === '(' ? ')' : '}';
          const closeIdx = findMatchingBracket(updated, idx, ch, closeChar);
          if (closeIdx !== -1) {
            const inner = updated.slice(idx + 1, closeIdx);
            const formatted = formatMermaidLabelText(inner, useHtml, useRichFraction);
            if (formatted !== inner) {
              // Wrap in quotes so HTML tags / math operators never collide with Mermaid lexer
              result += `${ch}"${formatted}"${closeChar}`;
            } else {
              result += `${ch}${inner}${closeChar}`;
            }
            idx = closeIdx + 1;
            continue;
          }
        }
      }
      result += ch;
      idx++;
    }

    return result;
  });

  return formattedLines.join('\n');
}
