export function parse(input: string): Token[] {
  const tokens: Token[] = [];
  for (const part of input.split(' ')) {
    if (part.length === 0) {
      continue;
    }
    if (part.startsWith('#')) {
      break;
    }
    tokens.push(toToken(part));
  }
  return tokens;
}

export function toToken(text: string): Token {
  if (/^\d+$/.test(text)) {
    return { kind: 'number', text };
  }
  if (/^[+\-*/]$/.test(text)) {
    return { kind: 'operator', text };
  }
  return { kind: 'word', text };
}
