import { basename } from 'path';
import { runSuper, parseNDJSON } from '../lib/super.js';
import { resolveSuperPath } from '../lib/asdf.js';
import { resolveFormatArgs, type OutputFormat } from '../lib/formats.js';
import { stripLiterals } from '../lib/query-text.js';

export interface QueryParams {
  query: string;
  files?: string[];
  data?: string;
  format?: OutputFormat;
  inputFormat?: string;
  /** Statically type-check all inputs (`super -static`). Needed for some SQL on JSON input. */
  static?: boolean;
  dynamic?: boolean;
  version?: string;
}

export interface QueryResult {
  success: boolean;
  data: unknown[] | null;
  rowCount: number;
  raw?: string;
  debug?: string;
  error: string | null;
  suggestions?: string[];
}

export interface ShapeInfo {
  type: string;
  count: number;
  example: unknown;
}

export interface SchemaResult {
  success: boolean;
  shapes: ShapeInfo[];
  totalRecords: number;
  error: string | null;
}

/**
 * Errors that name resolution or signatures can answer — the cases where
 * super_docs is worth reaching for. Anything else (bad paths, encoding errors,
 * syntax) it cannot help with.
 */
const LOOKUP_ERRORS = /no such function|no such user operator|too many arguments|too few arguments/;

/**
 * Extract the source text a super error underlines.
 *
 * Errors that point into the query carry the offending token on the line below
 * it, underlined with tildes:
 *
 *   file does not exist at line 1, column 15:
 *   select * from "test-data.json"
 *                 ~~~~~~~~~~~~~~~~
 */
function underlinedToken(error: string): string | null {
  const lines = error.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const marks = lines[i].match(/^(\s*)(~+)$/);
    if (!marks) continue;
    const token = lines[i - 1].slice(marks[1].length, marks[1].length + marks[2].length);
    return token.replace(/^["']|["']$/g, '') || null;
  }
  return null;
}

/**
 * Functions and operators removed or renamed in SuperDB v0.4.0, keyed by the
 * old name. Matched against the name super underlines in a
 * "no such function" / "no such user operator" error.
 */
const REMOVED_IN_V040: Record<string, string> = {
  has: hasHint(),
  quiet: 'quiet(x) was removed in SuperDB v0.4.0; use ok(x), which turns errors into none (e.g. ok(x) ?? default)',
  fields: 'fields(x) was replaced by paths(x) in SuperDB v0.4.0 (paths also descends into arrays and maps); for top-level keys use keys(x)',
  max: 'The two-argument max(a, b) was renamed greatest(a, b) in SuperDB v0.4.0 (the max() aggregate is unchanged)',
  min: 'The two-argument min(a, b) was renamed least(a, b) in SuperDB v0.4.0 (the min() aggregate is unchanged)',
  unblend: 'unblend() was renamed defuse() in SuperDB v0.4.0 (and the old defuse() is now superdefuse())',
  blend: 'The blend operator was renamed fuse in SuperDB v0.4.0 (and the old fuse is now superfuse)',
};

/** The old has(x) is "no such function" on v0.4.0 and "too few arguments" on v0.5.0. */
function hasHint(arg?: string): string {
  const example = arg ? `has(this, "${arg}")` : 'has(this, "field")';
  return `has(x) was replaced by is_ok(x) in SuperDB v0.4.0. Since v0.5.0, has() takes a record and a field name and tests whether the record has that field: ${example}.`;
}

/**
 * super reports every error at once, each as a message line, the query line,
 * and tildes under the offending text:
 *
 *   no such function at line 1, column 8:
 *   values has(a)
 *          ~~~~~~
 */
function underlinedTokens(error: string, prefix: string): string[] {
  const tokens: string[] = [];
  const lines = error.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith(prefix)) continue;
    const marks = lines[i + 2]?.match(/^(\s*)(~+)$/);
    if (!marks) continue;
    tokens.push(lines[i + 1].slice(marks[1].length, marks[1].length + marks[2].length));
  }
  return tokens;
}

/**
 * Names super reports as unknown: each "no such function" block underlines
 * the call (`has(a)`), and "no such user operator" quotes the name
 * (`no such user operator: "blend"`).
 */
function unknownNames(error: string): string[] {
  const names: string[] = [];
  for (const token of underlinedTokens(error, 'no such function')) {
    const name = token.match(/^(\w+)\s*\(/)?.[1];
    if (name) names.push(name);
  }
  for (const m of error.matchAll(/no such user operator: "(\w+)"/g)) {
    names.push(m[1]);
  }
  return names;
}

/** The ::time hint, for a query that casts to time and got the not-implemented error. */
function timeCastSuggestions(query: string, output: string): string[] {
  const casts = /::\s*time\b|<time>/.test(stripLiterals(query));
  return casts && output.includes('cannot cast to time: type not yet implemented')
    ? ['The time type was renamed timestamp in SuperDB v0.4.0; ::time now means the (unimplemented) SQL time-of-day type. Use ::timestamp.']
    : [];
}

/** Suggestions for errors caused by SuperDB v0.4.0 breaking changes. */
function v040Suggestions(query: string, error: string): string[] {
  const suggestions: string[] = [];
  // Old syntax is only evidence when it is in the query itself, not inside a
  // string or regex literal.
  const code = stripLiterals(query);

  for (const name of new Set(unknownNames(error))) {
    // hasOwn: a plain lookup finds toString, constructor, ... on the prototype.
    if (Object.hasOwn(REMOVED_IN_V040, name)) {
      suggestions.push(REMOVED_IN_V040[name]);
    }
  }

  if (error.includes('parse error')) {
    // `missing` is now a type name, so missing(x) is a parse error.
    if (/\bmissing\s*\(/.test(code)) {
      suggestions.push('missing(x) was removed in SuperDB v0.4.0; use not is_ok(x)');
    }
    if (/\|\[[^\]]*\]\|/.test(code)) {
      suggestions.push('Set literals are written set[1,2] as of SuperDB v0.4.0 (was |[1,2]|)');
    }
    if (/\|\{[^}]*\}\|/.test(code)) {
      suggestions.push('Map literals are written map{"a":1} as of SuperDB v0.4.0 (was |{"a":1}|)');
    }
  }

  // `<file>: file format required` for the files parameter, and
  // `file format required at line L, column C:` for a path in FROM.
  if (/file format required($| at line)/m.test(error)) {
    suggestions.push('As of SuperDB v0.4.0, a local file\'s format comes from its extension. For a file with no recognized extension, set the inputFormat parameter (e.g. "json", "sup", "csv", or "auto"), or name the format in the query: from "file" (format json).');
  }

  if (error.includes('cannot be used for dynamic inputs') || error.includes('requires table-qualified reference')) {
    suggestions.push('This SQL needs statically typed input. JSON and CSV inputs are dynamic as of SuperDB v0.4.0; set the static parameter to true (super -static).');
  }

  suggestions.push(...timeCastSuggestions(query, error));

  return suggestions;
}

function v050Suggestions(query: string, error: string): string[] {
  const suggestions: string[] = [];
  const code = stripLiterals(query);

  for (const token of underlinedTokens(error, 'too few arguments')) {
    const arg = token.match(/^has\s*\(\s*([^,()]*?)\s*\)$/);
    if (arg) suggestions.push(hasHint(arg[1] || undefined));
  }

  if (/type mismatch: \S+ (==|!=|<=?|>=?) \S+/.test(error) || error.includes('left-hand side of in operator not compatible')) {
    suggestions.push('As of SuperDB v0.5.0, comparing values of different types is an error (it used to be quietly false). Cast one side so the types match (e.g. x::string == "1"), or use compare(a, b), which still orders values of any type.');
  }

  if (/type mismatch: (\S*\|\S* [-+*/%] \S+|\S+ [-+*/%] \S*\|\S*)/.test(error)) {
    suggestions.push('As of SuperDB v0.5.0, arithmetic on a union with a non-numeric member is a compile error. Narrow it first with a type assertion, e.g. x.(int64) ?? 0, or a filter: where is(x, <int64>) | values x + 1.');
  }

  if (error.includes('expected type string') && /\blike\b/i.test(code)) {
    suggestions.push('As of SuperDB v0.5.0, LIKE needs a string operand (it used to be false for other types). Cast it: x::string LIKE "a%".');
  }

  if (error.includes('unnest value must be an array or set')) {
    const form = code.match(/\bunnest\s*\{\s*(\w+)\s*,\s*(\w+)\s*\}/);
    suggestions.push(form
      ? `The unnest {${form[1]}, ${form[2]}} form was removed in SuperDB v0.5.0. Write unnest ${form[2]} with ${form[1]} (each element comes first, then ${form[1]}), or name the element: unnest item:=${form[2]} with ${form[1]}.`
      : 'The unnest {x, arr} form was removed in SuperDB v0.5.0. Write unnest arr with x.');
  }

  const missingFields = new Set([...error.matchAll(/no such field "(\w+)"/g)].map(m => m[1]));
  for (const field of missingFields) {
    suggestions.push(`No input record has the field "${field}". As of SuperDB v0.5.0 that is a compile error on statically typed input (SUP, BSUP, Parquet, Arrow), even inside ok() or ?. — to default it whether or not the field exists: has(this, "${field}") ? ok(${field}) ?? default : default.`);
  }
  if (missingFields.size > 0) {
    suggestions.push('Or set the dynamic parameter to true (super -dynamic) to turn off static type checking, which brings back the lenient pre-v0.5.0 behavior.');
  }

  if (/version mismatch: expected [\d.]+, found [\d.]+/.test(error)) {
    suggestions.push('This BSUP file was written by an older SuperDB; the BSUP format changed in v0.5.0 and again in v0.6.0. Read it with the older super (the version parameter selects one), or convert it there: super -s old.bsup > data.sup, then super -o new.bsup data.sup. SUP reads the same in both versions.');
  }

  return suggestions;
}

function v060Suggestions(query: string, error: string): string[] {
  const suggestions: string[] = [];
  const code = stripLiterals(query);

  if (unknownNames(error).includes('fusion_type')) {
    suggestions.push('fusion_type() was renamed super_type(t) in SuperDB v0.6.0');
  }
  if (error.includes('parse error') && /\bfusion\s*\(/.test(code)) {
    suggestions.push('Fusion types were renamed super types in SuperDB v0.6.0: write super(T) instead of fusion(T)');
  }

  for (const token of new Set(underlinedTokens(error, 'field may be missing'))) {
    const example = /^\w+$/.test(token)
      ? `ok(${token}) ?? default, or filter first: where has(this, "${token}")`
      : `ok(${token}) ?? default`;
    suggestions.push(`Some input records don't have ${token}. Supply a default: ${example}. As of SuperDB v0.6.0 this is a compile error for function arguments too.`);
  }

  for (const token of new Set(underlinedTokens(error, 'option(bool): option value not handled'))) {
    suggestions.push(`As of SuperDB v0.6.0, an optional value can't be a condition (v0.5.0 silently treated it as false). Supply a default, e.g. where ${token} ?? false.`);
  }

  if (error.includes('boolean type required') && /\bswitch\s+case\b/i.test(code)) {
    suggestions.push('As of SuperDB v0.6.0, a switch without an expression needs Boolean cases. To match values, give it an expression: switch this case 1 ( ... ).');
  }

  if (/call to aggregate function in non-aggregate context|quantile: requires 2 arguments/.test(error)) {
    const name = code.match(/\bfn\s+(median|quantile)\s*\(/)?.[1];
    if (name) {
      suggestions.push(`${name}() is a built-in aggregate function as of SuperDB v0.6.0, and it takes precedence over your fn ${name}. Rename your function.`);
    }
  }

  return suggestions;
}

/** Math on a duration or timestamp, which yields error values in successful output. */
function mathSuggestions(query: string, output: string): string[] {
  const name = output.match(/\b(abs|ceil|floor|log|pow|round|sqrt): not a number/)?.[1];
  return name && new RegExp(`\\b${name}\\s*\\(`).test(stripLiterals(query))
    ? [`As of SuperDB v0.6.0, ${name}() gives an error for durations and timestamps. Round a duration with bucket(d, 1s), or cast to nanoseconds first: ${name}(d::int64).`]
    : [];
}

/**
 * Execute a SuperSQL query
 */
export async function superQuery(params: QueryParams): Promise<QueryResult> {
  const { query, files, data, format = 'json', inputFormat, static: isStatic, dynamic: isDynamic, version } = params;
  const superPath = resolveSuperPath(version);

  // Output format
  const outputFormat = resolveFormatArgs(format);
  if (outputFormat.args === null) {
    return {
      success: false,
      data: null,
      rowCount: 0,
      error: outputFormat.error,
    };
  }

  // Build arguments
  const args: string[] = [...outputFormat.args];

  // Input format override
  if (inputFormat) {
    args.push('-i', inputFormat);
  }

  if (isStatic) {
    args.push('-static');
  }
  if (isDynamic) {
    args.push('-dynamic');
  }

  // Query
  args.push('-c', query);

  // Files or stdin
  if (files && files.length > 0) {
    args.push(...files);
  } else if (data !== undefined) {
    args.push('-');  // Read from stdin
  }

  // Execute
  const result = await runSuper(args, data, superPath);

  if (result.exitCode !== 0) {
    const error = result.stderr.trim() || 'Query failed with no error message';
    const suggestions: string[] = [];

    // Word-bounded: a bare `includes` matched these inside longer identifiers
    // (e.g. "func" in "nosuchfunc").
    if (/\byield\b/.test(error)) {
      suggestions.push('Did you mean "values"? (yield was renamed to values in SuperDB)');
    }
    if (/\bover\b/.test(error)) {
      suggestions.push('Did you mean "unnest"? (over was renamed to unnest in SuperDB)');
    }
    // Match the literal in the query, not the error: /.*/ against the error
    // text tripped on any absolute path super echoed back.
    if (error.includes('parse error') && /(^|[\s(=~,|])\/[^/\s]+\/([\s)|,]|$)/.test(query)) {
      suggestions.push('Inline regex /pattern/ is not supported. Use string patterns: \'pattern\'');
    }
    if (/\bfunc\b/.test(error)) {
      suggestions.push('Did you mean "fn"? (func was renamed to fn in SuperDB)');
    }
    if (error.includes('type mismatch') && error.includes('string + string')) {
      suggestions.push('The + operator no longer concatenates strings. Use f-string interpolation (preferred): f\'{a}{b}\', or || operator, or concat()');
    }
    if (query.match(/\bop\s+\w+\s*\(/)) {
      suggestions.push('Remove parentheses from operator definition: "op name(a, b):" should be "op name a, b:"');
    }
    // A FROM clause and the files parameter are mutually exclusive: files
    // become super's stdin, and `from` refuses to run with a parent.
    if (error.includes('from operator cannot have parent')) {
      suggestions.push('Do not combine the files parameter with a FROM clause. Either drop files and put the absolute path in the query (FROM "/abs/path"), or drop FROM and let files feed the pipeline.');
    }

    // `<path>: file does not exist` — a path in the files parameter is missing.
    // Unrelated to FROM resolution, so it gets no FROM advice.
    const missingInput = error.match(/^(.+): file does not exist$/m);
    if (missingInput) {
      suggestions.push(`The file "${missingInput[1]}" does not exist. Check the path in the files parameter.`);
    } else if (error.includes('file does not exist')) {
      // `file does not exist at line L, column C:` — a path inside the query.
      // The name is not in the message; it is underlined on the line below.
      const token = underlinedToken(error);
      suggestions.push(
        token
          ? `The path "${token}" in your FROM clause was not found. FROM resolves relative paths against the server's working directory, not yours — use an absolute path.`
          : 'FROM clauses resolve relative paths against the server\'s working directory. Use absolute paths in FROM clauses.'
      );
    }

    // Bare paths with hyphens or dots do not parse as identifiers.
    if (error.includes('parse error') && /\bfrom\s+[^\s'"]*[-.][^\s'"]*/i.test(query)) {
      suggestions.push('Quote the path in your FROM clause: FROM "some-file.json". Unquoted paths containing "-" or "." are not valid identifiers.');
    }

    suggestions.push(...v040Suggestions(query, error));
    suggestions.push(...v050Suggestions(query, error));
    suggestions.push(...v060Suggestions(query, error));

    // Nudge toward LSP tools when available and error suggests a function/keyword issue
    if (process.env.SUPERDB_LSP_PATH && LOOKUP_ERRORS.test(error)) {
      suggestions.push('Tip: use super_docs to look up function signatures and keyword documentation before retrying.');
    }

    return {
      success: false,
      data: null,
      rowCount: 0,
      error,
      ...(suggestions.length > 0 && { suggestions }),
    };
  }

  // Capture debug operator output from stderr (emitted in SUP format)
  const debugOutput = result.stderr.trim() || undefined;

  // A ::time cast and math on a duration yield error values in otherwise
  // successful output rather than a failed query. Only those hints apply here:
  // the others match error text, which in successful output is just data.
  const outputSuggestions = [
    ...timeCastSuggestions(query, result.stdout),
    ...mathSuggestions(query, result.stdout),
  ];
  const suggestionsField = outputSuggestions.length > 0 ? { suggestions: outputSuggestions } : {};

  // Parse output based on format
  if (format === 'json') {
    try {
      const parsed = parseNDJSON(result.stdout);
      return {
        success: true,
        data: parsed,
        rowCount: parsed.length,
        ...(debugOutput && { debug: debugOutput }),
        ...suggestionsField,
        error: null,
      };
    } catch (e) {
      return {
        success: true,
        data: null,
        rowCount: 0,
        raw: result.stdout,
        ...(debugOutput && { debug: debugOutput }),
        ...suggestionsField,
        error: null,
      };
    }
  } else {
    // For non-JSON formats, return raw output
    return {
      success: true,
      data: null,
      rowCount: 0,
      raw: result.stdout,
      ...(debugOutput && { debug: debugOutput }),
      ...suggestionsField,
      error: null,
    };
  }
}

/**
 * Inspect schema/types of a file by finding unique shapes
 */
export async function superSchema(file: string, version?: string, inputFormat?: string): Promise<SchemaResult> {
  const superPath = resolveSuperPath(version);
  // Use aggregation to find unique shapes with counts and examples
  const query = 'count(), any(this) by typeof(this) | sort -r count';
  const formatArgs = inputFormat ? ['-i', inputFormat] : [];
  const result = await runSuper(['-j', ...formatArgs, '-c', query, file], undefined, superPath);

  if (result.exitCode !== 0) {
    return {
      success: false,
      shapes: [],
      totalRecords: 0,
      error: result.stderr.trim() || 'Failed to read file',
    };
  }

  try {
    const parsed = parseNDJSON(result.stdout) as Array<{
      typeof: string;
      count: number;
      any: unknown;
    }>;

    const shapes: ShapeInfo[] = parsed.map(row => ({
      type: row.typeof,
      count: row.count,
      example: row.any,
    }));

    const totalRecords = shapes.reduce((sum, s) => sum + s.count, 0);

    return {
      success: true,
      shapes,
      totalRecords,
      error: null,
    };
  } catch (e) {
    return {
      success: false,
      shapes: [],
      totalRecords: 0,
      error: `Failed to parse output: ${e}`,
    };
  }
}
