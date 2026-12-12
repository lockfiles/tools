export type Expression = string | { operator: 'AND' | 'OR'; operands: Expression[] };

const KEYWORDS = new Set(['AND', 'OR', 'WITH']);

const isKeyword = (token: string | undefined): boolean =>
  token !== undefined && KEYWORDS.has(token.toUpperCase());

const is = (token: string | undefined, keyword: string): boolean =>
  token?.toUpperCase() === keyword;

export function parseExpression(text: string): Expression | undefined {
  const tokens = text.match(/[()]|[^\s()]+/g) ?? [];
  let position = 0;

  const operands = (
    operator: 'AND' | 'OR',
    next: () => Expression | undefined,
  ): Expression | undefined => {
    const first = next();
    if (first === undefined) return undefined;
    const list = [first];
    while (is(tokens[position], operator)) {
      position++;
      const operand = next();
      if (operand === undefined) return undefined;
      list.push(operand);
    }
    return list.length === 1 ? first : { operator, operands: list };
  };

  const atom = (): Expression | undefined => {
    const token = tokens[position++];
    if (token === '(') {
      const inner = operands('OR', and);
      return inner !== undefined && tokens[position++] === ')' ? inner : undefined;
    }
    if (token === undefined || token === ')' || isKeyword(token)) return undefined;
    if (!is(tokens[position], 'WITH')) return token;
    const exception = tokens[position + 1];
    if (exception === undefined || exception === '(' || exception === ')' || isKeyword(exception)) {
      return undefined;
    }
    position += 2;
    return `${token} WITH ${exception}`;
  };

  const and = (): Expression | undefined => operands('AND', atom);

  const expression = operands('OR', and);
  return position === tokens.length ? expression : undefined;
}

function evaluate(expression: Expression, isUsable: (license: string) => boolean): boolean {
  if (typeof expression === 'string') return isUsable(expression);
  const check = (operand: Expression): boolean => evaluate(operand, isUsable);
  return expression.operator === 'OR'
    ? expression.operands.some(check)
    : expression.operands.every(check);
}

export function satisfies(license: string, isUsable: (license: string) => boolean): boolean {
  return evaluate(parseExpression(license) ?? license, isUsable);
}

const escape = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

export function matcher(patterns: readonly string[]): (license: string) => boolean {
  const regexes = patterns.map(
    (pattern) => new RegExp(`^${pattern.split('*').map(escape).join('.*')}$`, 'i'),
  );
  return (license) => regexes.some((regex) => regex.test(license));
}
