export function canonical(value: unknown): string;
export const GENESIS: string;
export function sha256Hex(text: string, subtle: SubtleCrypto): Promise<string>;
export function verifyChain(
  index: { id: string; file: string; hash: string }[],
  load: (file: string) => Promise<unknown>,
  subtle: SubtleCrypto,
): Promise<{ id: string; problem: string }[]>;
