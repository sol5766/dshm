import { defineTool } from '@deepseek-ai/dsh-tools';
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline';
import { scopeOf } from '@deepseek-ai/dsh-scope';

export const inject = ['tools'];

// Strings are standalone return values; the arithmetic grammar has no name lookup.
function calculate(code) {
  if (typeof code !== 'string' || code.length > 1024) throw new Error('Expected up to 1024 characters');
  const literal = /^\s*return\s*("(?:[^"\\\x00-\x1f]|\\.)*")\s*;?\s*$/.exec(code);
  if (literal) return JSON.parse(literal[1]);
  const tokens = code.match(/\d+(?:\.\d+)?|[A-Za-z_]+|[^\s]/g) ?? [];
  let i = 0;
  function take(token) {
    if (tokens[i] !== token) return false;
    i++;
    return true;
  }
  function expect(token) {
    if (!take(token)) throw new Error(`Expected ${token}`);
  }
  function finite(value) {
    if (!Number.isFinite(value)) throw new Error('Expected a finite number');
    return value;
  }
  function atom(depth) {
    if (depth > 32) throw new Error('Expression nested too deeply');
    if (take('-')) return -atom(depth + 1);
    if (take('(')) {
      const value = sum(depth + 1);
      expect(')');
      return value;
    }
    const token = tokens[i++];
    if (!/^\d+(?:\.\d+)?$/.test(token)) throw new Error('Expected a decimal number');
    return finite(Number(token));
  }
  function product(depth) {
    let value = atom(depth);
    while (true) {
      if (take('*')) value = finite(value * atom(depth));
      else if (take('/')) value = finite(value / atom(depth));
      else return value;
    }
  }
  function sum(depth) {
    let value = product(depth);
    while (true) {
      if (take('+')) value = finite(value + product(depth));
      else if (take('-')) value = finite(value - product(depth));
      else return value;
    }
  }
  const inspect = take('inspect');
  if (inspect) expect('(');
  else take('return');
  const value = sum(0);
  if (inspect) expect(')');
  take(';');
  if (i !== tokens.length) throw new Error('Unexpected token after arithmetic expression');
  return value;
}

const entry = defineTool({
  name: 'run_code',
  description: 'Return one JSON string literal or evaluate a finite decimal arithmetic expression using + - * / and parentheses. Arithmetic accepts inspect(expression), return expression, or the expression alone. Maximum 1024 characters and 32 nesting levels. Use direct tools for all workspace operations.',
  parameters: { code: { type: 'string', required: true }, description: { type: 'string' } },
  output: { schema: { oneOf: [{ type: 'number' }, { type: 'string' }] }, render: (_, value) => [{ type: 'text', text: String(value) }] },
  execute: ({ code }) => calculate(code)
});

class StandardRegistry extends NativeToolRegistry {
  get(name, scope) {
    return name === entry.name ? entry : super.get(name, scope);
  }
  getAll(scope) {
    return [...super.getAll(scope), entry];
  }
}

export function apply(ctx) {
  const scope = scopeOf(ctx);
  if (!scope) throw new Error('standard-run-code requires a preset scope');
  const selected = ctx.tools.selectRoot(scope);
  if (selected.constructor === NativeToolRegistry && selected === ctx.tools.selectRoot()) {
    ctx.tools.setRoot(new StandardRegistry());
  }
}
