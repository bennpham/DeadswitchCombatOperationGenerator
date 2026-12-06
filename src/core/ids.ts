import type { Rng } from "./rng";

const BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz";
const HEX = "0123456789abcdef";

/** Hands out ids that don't collide with each other or with ids already in the map. */
export class IdGen {
  private readonly used: Set<string>;

  constructor(
    private readonly rng: Rng,
    existing: Iterable<string> = [],
  ) {
    this.used = new Set(existing);
  }

  /** 4-char base-36 id, like the editor's object ids ("0rg4"). */
  object(): string {
    return this.fresh(() => this.random(BASE36, 4));
  }

  /** 8-char hex id, like the editor's operation ids ("527da6b5"). */
  operation(): string {
    return this.fresh(() => this.random(HEX, 8));
  }

  private random(alphabet: string, length: number): string {
    let s = "";
    for (let i = 0; i < length; i++) s += alphabet[this.rng.int(0, alphabet.length - 1)];
    return s;
  }

  private fresh(make: () => string): string {
    for (let attempt = 0; attempt < 10_000; attempt++) {
      const id = make();
      if (!this.used.has(id)) {
        this.used.add(id);
        return id;
      }
    }
    throw new Error("IdGen: ran out of ids");
  }
}
