export function getRouterOsChapBytes(parameterName: 'chap-id' | 'chap-challenge') {
  const query = window.location.search.slice(1);

  for (const parameter of query.split('&')) {
    const separator = parameter.indexOf('=');
    if (separator < 0) continue;

    let name: string;
    try {
      name = decodeURIComponent(parameter.slice(0, separator).replace(/\+/g, ' '));
    } catch {
      continue;
    }
    if (name !== parameterName) continue;

    const encodedValue = parameter.slice(separator + 1);
    const bytes: number[] = [];
    for (let index = 0; index < encodedValue.length;) {
      if (encodedValue[index] === '%' && /^[0-9a-f]{2}$/i.test(encodedValue.slice(index + 1, index + 3))) {
        bytes.push(Number.parseInt(encodedValue.slice(index + 1, index + 3), 16));
        index += 3;
        continue;
      }

      const codePoint = encodedValue.codePointAt(index);
      if (codePoint === undefined) break;
      const character = String.fromCodePoint(codePoint);
      const characterBytes = new TextEncoder().encode(character === '+' ? ' ' : character);
      bytes.push(...characterBytes);
      index += character.length;
    }

    return decodeRouterOsOctalEscapes(new Uint8Array(bytes));
  }

  return null;
}

export function createRouterOsChapResponse(password: string, chapId: Uint8Array, challenge: Uint8Array) {
  const passwordBytes = new TextEncoder().encode(password);
  const message = new Uint8Array(chapId.length + passwordBytes.length + challenge.length);
  message.set(chapId, 0);
  message.set(passwordBytes, chapId.length);
  message.set(challenge, chapId.length + passwordBytes.length);
  return md5Bytes(message);
}

function decodeRouterOsOctalEscapes(value: Uint8Array) {
  const decoded: number[] = [];
  for (let index = 0; index < value.length;) {
    if (
      value[index] === 0x5c
      && index + 3 < value.length
      && value[index + 1] >= 0x30 && value[index + 1] <= 0x37
      && value[index + 2] >= 0x30 && value[index + 2] <= 0x37
      && value[index + 3] >= 0x30 && value[index + 3] <= 0x37
    ) {
      decoded.push(
        ((value[index + 1] - 0x30) << 6)
        | ((value[index + 2] - 0x30) << 3)
        | (value[index + 3] - 0x30),
      );
      index += 4;
      continue;
    }
    decoded.push(value[index]);
    index += 1;
  }
  return new Uint8Array(decoded);
}

function md5Bytes(message: Uint8Array) {
  const shifts = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const constants = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000));
  const paddedLength = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(message);
  padded[message.length] = 0x80;
  const bitLength = message.length * 8;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < padded.length; offset += 64) {
    const words = new Uint32Array(16);
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4, true);
    }

    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let index = 0; index < 64; index += 1) {
      let functionValue: number;
      let wordIndex: number;
      if (index < 16) {
        functionValue = (b & c) | (~b & d);
        wordIndex = index;
      } else if (index < 32) {
        functionValue = (d & b) | (~d & c);
        wordIndex = (5 * index + 1) % 16;
      } else if (index < 48) {
        functionValue = b ^ c ^ d;
        wordIndex = (3 * index + 5) % 16;
      } else {
        functionValue = c ^ (b | ~d);
        wordIndex = (7 * index) % 16;
      }

      const sum = (a + functionValue + constants[index] + words[wordIndex]) >>> 0;
      const rotated = (sum << shifts[index]) | (sum >>> (32 - shifts[index]));
      const nextB = (b + rotated) >>> 0;
      a = d;
      d = c;
      c = b;
      b = nextB;
    }

    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  return [a0, b0, c0, d0]
    .map((word) => [0, 8, 16, 24].map((shift) => ((word >>> shift) & 0xff).toString(16).padStart(2, '0')).join(''))
    .join('');
}
