// The contract a proving spec's mock answers must keep — AIERP
// issue #1960.
//
// The specs in app/tests mock the whole API with page.route, and an
// answer the API would never send proves nothing about the screen.
// This module checks each answer against the API's own description,
// backend/openapi.json, read and parsed once, the first time it is
// needed; it requires only Node's fs and path and talks to no
// server.
//
// A spec uses it in its **/api/** route handler, with
//
//     fulfill(route, answer)
//
// in place of route.fulfill(answer): the answer is checked for the
// route's request, its method and the pathname of its URL, and an
// answer that does not fit throws before the route is answered, so
// the page never sees it and the spec fails where the answer was
// built. problemsWith(method, pathname, answer) is the check
// itself, one line per way the answer does not fit, [] when it
// fits; operationFor(method, pathname) is the { template,
// operation } behind it, or null.
//
// A spec that means to send an answer the API would never send, to
// prove the screen survives it, calls route.fulfill itself.

const fs = require('fs');
const path = require('path');

// OPENAPI_PATH: the API's description the answers are checked
// against.
const OPENAPI_PATH = path.join(__dirname, '..', '..', 'backend', 'openapi.json');

let description = null;

// readDescription: the description, read and parsed once, the first
// time it is needed.
function readDescription() {
  if (!description) {
    description = JSON.parse(fs.readFileSync(OPENAPI_PATH, 'utf8'));
  }
  return description;
}

// templateMatches: the template and the pathname have as many
// '/'-separated segments as each other and each segment is the
// same; a segment in braces, such as {signoff_id}, matches any
// non-empty segment.
function templateMatches(template, pathname) {
  const wanted = template.split('/');
  const given = pathname.split('/');
  if (wanted.length !== given.length) return false;
  for (let i = 0; i < wanted.length; i += 1) {
    const segment = wanted[i];
    if (
      segment.length > 2 &&
      segment.charAt(0) === '{' &&
      segment.charAt(segment.length - 1) === '}'
    ) {
      if (given[i] === '') return false;
    } else if (segment !== given[i]) {
      return false;
    }
  }
  return true;
}

// operationFor: the { template, operation } of the first path of
// the description, in the file's order, that has an operation for
// the method (in any case) and whose template matches the
// pathname; null when no path does.
function operationFor(method, pathname) {
  const wanted = String(method).toUpperCase();
  const paths = readDescription().paths || {};
  for (const template of Object.keys(paths)) {
    const item = paths[template] || {};
    for (const key of Object.keys(item)) {
      if (String(key).toUpperCase() !== wanted) continue;
      if (!templateMatches(template, pathname)) continue;
      return { template: template, operation: item[key] };
    }
  }
  return null;
}

// shown: a value as JSON.stringify writes it; past 60 characters,
// its first 57 characters and '...'.
function shown(value) {
  const text = JSON.stringify(value);
  if (text.length > 60) return text.slice(0, 57) + '...';
  return text;
}

// sameAs: the two values are the same JSON value.
function sameAs(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!sameAs(a[i], b[i])) return false;
    }
    return true;
  }
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!sameAs(a[key], b[key])) return false;
  }
  return true;
}

// jsonType: the value's JSON type, null its own.
function jsonType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

const TYPE_WORDS = {
  null: 'null',
  boolean: 'true or false',
  string: 'a string',
  integer: 'a whole number',
  number: 'a number',
  array: 'a list',
  object: 'an object',
};

// typeWords: the word of each type, a list's joined by ' or '.
function typeWords(type) {
  if (Array.isArray(type)) {
    return type.map((one) => TYPE_WORDS[one] || one).join(' or ');
  }
  return TYPE_WORDS[type] || type;
}

// typeHolds: the schema's type, or one of its list of types, holds
// for the value — an integer is a number with no fraction, a
// number a finite one.
function typeHolds(value, type) {
  const types = Array.isArray(type) ? type : [type];
  for (const one of types) {
    if (one === 'null' && value === null) return true;
    if (one === 'boolean' && typeof value === 'boolean') return true;
    if (one === 'string' && typeof value === 'string') return true;
    if (
      one === 'integer' &&
      typeof value === 'number' &&
      Number.isFinite(value) &&
      Math.floor(value) === value
    ) {
      return true;
    }
    if (one === 'number' && typeof value === 'number' && Number.isFinite(value)) {
      return true;
    }
    if (one === 'array' && Array.isArray(value)) return true;
    if (
      one === 'object' &&
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value)
    ) {
      return true;
    }
  }
  return false;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// realDay: the YYYY-MM-DD text names a real calendar day, leap
// years included.
function realDay(text) {
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

// A date is YYYY-MM-DD; a date-time is YYYY-MM-DDTHH:MM:SS with
// optional fractional seconds and an optional Z, +HH:MM or -HH:MM.
// Each must name a real day, a date-time an hour up to 23 and
// minutes and seconds up to 59.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;

function isDate(value) {
  return DATE_RE.test(value) && realDay(value);
}

function isDateTime(value) {
  if (!DATE_TIME_RE.test(value) || !realDay(value.slice(0, 10))) return false;
  return (
    Number(value.slice(11, 13)) <= 23 &&
    Number(value.slice(14, 16)) <= 59 &&
    Number(value.slice(17, 19)) <= 59
  );
}

// resolveRef: the <Name> of the #/components/schemas/<Name>
// reference; an Error when it is not one of the description's
// schemas.
function resolveRef(ref) {
  const match = /^#\/components\/schemas\/([^/]+)$/.exec(String(ref));
  const schemas = (readDescription().components || {}).schemas || {};
  if (!match || !Object.prototype.hasOwnProperty.call(schemas, match[1])) {
    throw new Error('contract.js: ' + ref + ' is not a schema of backend/openapi.json');
  }
  return match[1];
}

// topName: the <Name> before any reference is followed — the top
// schema's title, or 'the documented answer' when it has none.
function topName(schema) {
  if (schema && typeof schema === 'object' && !Array.isArray(schema)) {
    if (schema.$ref !== undefined) return resolveRef(schema.$ref);
    if (typeof schema.title === 'string') return schema.title;
  }
  return 'the documented answer';
}

// isEmptySchema: a schema with no key but title or description, as
// the CSV exports' {} — any answer fits.
function isEmptySchema(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return false;
  return Object.keys(schema).every((key) => key === 'title' || key === 'description');
}

// propPlace and elementPlace: where the value sits — 'the answer'
// for the whole json, the property names below it joined by '.',
// and [<i>] for a list's element.
function propPlace(place, key) {
  return place === 'the answer' ? key : place + '.' + key;
}

function elementPlace(place, index) {
  return place === 'the answer' ? '[' + index + ']' : place + '[' + index + ']';
}

// pushLines: append the lines to the lines, one at a time —
// push.apply would put them all on the stack at once.
function pushLines(lines, more) {
  for (let i = 0; i < more.length; i += 1) lines.push(more[i]);
}

// describeBranch: a branch of an anyOf, for the "is not <...>"
// line — a $ref reads as its <Name>, an anyOf as its branches
// joined by ' or ', a const as its shown value, an enum as 'one
// of' its shown values, a date or date-time format as its phrase,
// a type as its words, and anything else as 'anything'.
function describeBranch(branch) {
  if (branch === true || branch === false || typeof branch !== 'object') {
    return 'anything';
  }
  if (branch.$ref !== undefined) return resolveRef(branch.$ref);
  if (Array.isArray(branch.anyOf)) return branch.anyOf.map(describeBranch).join(' or ');
  if (branch.const !== undefined) return shown(branch.const);
  if (Array.isArray(branch.enum)) return 'one of ' + branch.enum.map(shown).join(', ');
  if (branch.format === 'date') return 'a date (YYYY-MM-DD)';
  if (branch.format === 'date-time') return 'a date-time (YYYY-MM-DDTHH:MM:SS)';
  if (branch.type !== undefined) return typeWords(branch.type);
  return 'anything';
}

// couldTake: the branch could take the value — a $ref, or an anyOf
// that leads to a branch that could; a const of the value's JSON
// type, null its own; a type that holds for the value; properties
// with no type and an object value. Any other branch could take
// any value.
function couldTake(branch, value) {
  if (branch === true) return true;
  if (branch === false) return false;
  if (typeof branch !== 'object') return true;
  if (branch.$ref !== undefined) return true;
  if (Array.isArray(branch.anyOf)) return branch.anyOf.some((one) => couldTake(one, value));
  if (branch.const !== undefined) return jsonType(branch.const) === jsonType(value);
  if (branch.type !== undefined) return typeHolds(value, branch.type);
  if (branch.properties !== undefined) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
  return true;
}

// objectLines: the lines of the object against the schema's
// required, its listed properties in the schema's order, and its
// unlisted properties against additionalProperties.
function objectLines(value, schema, place, name) {
  const lines = [];
  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      lines.push(propPlace(place, key) + ': missing (' + name + ' requires it)');
    }
  }
  const properties =
    schema.properties && typeof schema.properties === 'object' ? schema.properties : null;
  if (properties) {
    for (const key of Object.keys(properties)) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      pushLines(lines, problemsFor(value[key], properties[key], propPlace(place, key), name));
    }
  }
  for (const key of Object.keys(value)) {
    if (properties && Object.prototype.hasOwnProperty.call(properties, key)) continue;
    if (
      typeof schema.additionalProperties === 'object' &&
      schema.additionalProperties !== null
    ) {
      pushLines(lines, problemsFor(value[key], schema.additionalProperties, propPlace(place, key), name));
    } else if (
      schema.additionalProperties === false ||
      (schema.additionalProperties === undefined && properties !== null)
    ) {
      lines.push(propPlace(place, key) + ': not in ' + name);
    }
    // otherwise it is allowed: additionalProperties is true, or the
    // schema lists neither properties nor additionalProperties
  }
  return lines;
}

// keywordLines: the first of const, enum, type, format, items and
// the object's keys that fails gives its lines, and ends the
// value's checks.
function keywordLines(value, schema, place, name) {
  if (schema.const !== undefined && !sameAs(value, schema.const)) {
    return [place + ': ' + shown(value) + ' is not ' + shown(schema.const)];
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((one) => sameAs(value, one))) {
    return [place + ': ' + shown(value) + ' is not one of ' + schema.enum.map(shown).join(', ')];
  }
  if (schema.type !== undefined && !typeHolds(value, schema.type)) {
    return [place + ': ' + shown(value) + ' is not ' + typeWords(schema.type)];
  }
  if (typeof value === 'string' && schema.format !== undefined) {
    if (schema.format === 'date' && !isDate(value)) {
      return [place + ': ' + shown(value) + ' is not a date (YYYY-MM-DD)'];
    }
    if (schema.format === 'date-time' && !isDateTime(value)) {
      return [place + ': ' + shown(value) + ' is not a date-time (YYYY-MM-DDTHH:MM:SS)'];
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    const lines = [];
    for (let i = 0; i < value.length; i += 1) {
      pushLines(lines, problemsFor(value[i], schema.items, elementPlace(place, i), name));
    }
    return lines;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return objectLines(value, schema, place, name);
  }
  return [];
}

// problemsFor: the lines for the value against the schema, at
// place, <Name> the name for the object's lines — the name in the
// last #/components/schemas/<Name> reference followed, the top
// schema's title before any, 'the documented answer' when it has
// none. A schema of true, or none, takes any value; a schema of
// false gives '<place>: not allowed here'.
function problemsFor(value, schema, place, name) {
  while (
    schema &&
    typeof schema === 'object' &&
    !Array.isArray(schema) &&
    schema.$ref !== undefined
  ) {
    name = resolveRef(schema.$ref);
    schema = readDescription().components.schemas[name];
  }
  if (schema === undefined || schema === true) return [];
  if (schema === false) return [place + ': not allowed here'];
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return [];
  if (Array.isArray(schema.anyOf)) {
    const branchLines = schema.anyOf.map((branch) => problemsFor(value, branch, place, name));
    if (branchLines.some((lines) => lines.length === 0)) {
      // the value fits a branch: the schema's other keywords are
      // then checked.
      return keywordLines(value, schema, place, name);
    }
    const taking = [];
    for (let i = 0; i < schema.anyOf.length; i += 1) {
      if (couldTake(schema.anyOf[i], value)) taking.push(branchLines[i]);
    }
    if (taking.length === 1) return taking[0];
    return [
      place + ': ' + shown(value) + ' is not ' + schema.anyOf.map(describeBranch).join(' or '),
    ];
  }
  return keywordLines(value, schema, place, name);
}

// problemsWith: one line per way the answer does not fit the
// operation of method and pathname, [] when it fits. answer is
// what route.fulfill takes: status (200 when it is left out) and
// json, or body or path for a body that is not JSON. The answer
// has a body when it has json, a non-empty body or a path; the
// json is checked as the page receives it, after
// JSON.parse(JSON.stringify(json)); the error body is an object
// whose only key is detail.
function problemsWith(method, pathname, answer) {
  const given = answer || {};
  const status = given.status !== undefined ? given.status : 200;
  const verb = String(method).toUpperCase();
  const json = given.json !== undefined ? JSON.parse(JSON.stringify(given.json)) : undefined;
  const hasJson = given.json !== undefined;
  const body = given.body;
  const hasBody =
    hasJson ||
    (body !== undefined && body !== null && body !== '') ||
    given.path !== undefined;
  const errorBody =
    json !== undefined &&
    typeof json === 'object' &&
    json !== null &&
    !Array.isArray(json) &&
    Object.keys(json).length === 1 &&
    Object.prototype.hasOwnProperty.call(json, 'detail');

  const found = operationFor(method, pathname);
  if (!found) {
    // No operation for the method and pathname: an answer with a
    // status of 400 or more and the error body fits; anything else
    // does not.
    if (status >= 400 && errorBody) return [];
    return [
      verb +
        ' ' +
        pathname +
        ' is not in the API: only an error answer, {"detail": ...}, fits it',
    ];
  }

  const template = found.template;
  const responses = found.operation.responses || {};
  const listed = Object.keys(responses);
  const listedStatus = listed.indexOf(String(status)) !== -1;
  if (status < 400 && !listedStatus) {
    return [
      verb + ' ' + template + ' answers ' + listed.join(', ') + ' in the API, not ' + status,
    ];
  }

  const content = listedStatus ? (responses[String(status)].content || null) : null;
  const jsonSchema =
    content && content['application/json'] ? content['application/json'].schema : undefined;

  if (status >= 400) {
    // The error body always fits; otherwise an answer the API
    // would not send is the error answer, or, for a listed status
    // with an application/json schema, json that fits the listed
    // schema.
    if (errorBody) return [];
    if (!hasJson) return ['an error answer of the API is {"detail": ...}; the mock has no json'];
    if (jsonSchema === undefined) {
      return ['an error answer of the API is {"detail": ...}, not ' + shown(json)];
    }
    const name = topName(jsonSchema);
    const lines = problemsFor(json, jsonSchema, 'the answer', name);
    if (lines.length === 0) return [];
    return ['a ' + status + ' answer is {"detail": ...} or fits ' + name].concat(lines);
  }

  // A listed 204, or a listed status without an application/json
  // schema: an answer without a body fits, one with a body does
  // not.
  if (status === 204 || jsonSchema === undefined) {
    if (!hasBody) return [];
    return ['a ' + status + ' answer of ' + verb + ' ' + template + ' has no body'];
  }
  // A schema with no key but title or description, as the CSV
  // exports' {}: any answer fits.
  if (isEmptySchema(jsonSchema)) return [];
  // Any other listed status: the answer is JSON, checked against
  // the listed schema.
  if (!hasJson) {
    return [
      'a ' + status + ' answer of ' + verb + ' ' + template + ' is JSON: give the mock its json',
    ];
  }
  const name = topName(jsonSchema);
  return problemsFor(json, jsonSchema, 'the answer', name);
}

// fulfill: for a page.route handler, in place of route.fulfill(
// answer) — checks answer, or an empty object when it is left out,
// for the route's request, its method and the pathname of its URL.
// When the answer fits, it answers with the very object it was
// given; when it does not, it throws an Error before it answers,
// so the page never sees the answer — the first 20 problems, then
// how many are left.
function fulfill(route, answer) {
  const request = route.request();
  const verb = String(request.method()).toUpperCase();
  const pathname = new URL(request.url()).pathname;
  const problems = problemsWith(verb, pathname, answer || {});
  if (problems.length === 0) return route.fulfill(answer);
  const lines = problems.slice(0, 20).map((line) => ' - ' + line);
  if (problems.length > 20) lines.push(' - and ' + (problems.length - 20) + ' more');
  throw new Error(
    'The mock of ' + verb + ' ' + pathname + ' does not fit backend/openapi.json:\n' +
      lines.join('\n'),
  );
}

module.exports = { OPENAPI_PATH, operationFor, problemsWith, fulfill };
